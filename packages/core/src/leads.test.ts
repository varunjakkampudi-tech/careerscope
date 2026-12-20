import assert from 'node:assert/strict';
import test from 'node:test';
import {
  employerApplicationAcknowledgementSchema,
  findPossibleDuplicateApplications,
  leadTagsSchema,
  recordEmployerAcknowledgementSchema,
  updateLeadSchema,
  type LeadRecord,
} from './leads.js';
import { collectedJobSchema } from './jobs.js';

test('collected job schema keeps legacy missing match values normalized to null', () => {
  const job = collectedJobSchema.parse({
    fingerprint: 'synthetic-job',
    title: 'Synthetic engineer',
    company: 'Synthetic company',
    location: 'Remote',
    description: 'Synthetic description',
    source: 'remoteok',
    sourceUrl: 'https://jobs.example.test/source',
    applyUrl: 'https://jobs.example.test/apply',
    postedAt: null,
  });

  assert.equal(job.match, null);
});

test('lead tags are trimmed, bounded and case-insensitively unique', () => {
  assert.deepEqual(leadTagsSchema.parse(['  Frontend  ', 'Remote']), ['Frontend', 'Remote']);
  assert.equal(leadTagsSchema.safeParse(['Frontend', ' frontend ']).success, false);
  assert.equal(leadTagsSchema.safeParse(['']).success, false);
  assert.equal(leadTagsSchema.safeParse(['Remote, hybrid']).success, false);
  assert.equal(leadTagsSchema.safeParse(['x'.repeat(33)]).success, false);
  assert.equal(leadTagsSchema.safeParse(['🙂'.repeat(32)]).success, true);
  assert.equal(leadTagsSchema.safeParse(['🙂'.repeat(33)]).success, false);
  assert.deepEqual(leadTagsSchema.parse(['\u00a0Remote\u00a0']), ['Remote']);
  assert.equal(
    leadTagsSchema.safeParse(Array.from({ length: 13 }, (_, index) => `tag-${index}`)).success,
    false,
  );
  assert.equal(leadTagsSchema.safeParse(['has\nnewline']).success, false);
});

test('lead update accepts tags only within the existing optimistic-revision contract', () => {
  const base = { revision: 1, notes: '', status: 'saved' as const };
  assert.deepEqual(updateLeadSchema.parse({ ...base, tags: ['Remote'] }).tags, ['Remote']);
  assert.equal(updateLeadSchema.safeParse({ ...base, tags: ['x'.repeat(33)] }).success, false);
  assert.equal(
    updateLeadSchema.safeParse({ ...base, ownerId: 'not-client-controlled' }).success,
    false,
  );
});

test('possible duplicate applications match canonical title/company only (9.12)', () => {
  const lead = (id: string, status: LeadRecord['status'], company: string, location: string) =>
    ({
      id,
      status,
      statusChangedAt: new Date('2026-12-01T00:00:00Z'),
      data: {
        title: 'Frontend Engineer (Remote)',
        company,
        location,
        isRemote: false,
      },
    }) as LeadRecord;
  const target = lead('target', 'saved', 'Acme Technologies Pvt Ltd', 'Bengaluru');
  const duplicates = findPossibleDuplicateApplications(target, [
    lead('applied', 'applied', 'Acme', 'Bangalore, KA'),
    lead('saved-only', 'saved', 'Acme', 'Bangalore'),
    lead('elsewhere', 'applied', 'Acme', 'Hyderabad'),
    lead('other-company', 'applied', 'Globex', 'Bangalore'),
  ]);
  assert.deepEqual(
    duplicates.map((entry) => entry.id),
    ['applied'],
  );
  assert.equal(duplicates[0]?.reason, 'same-canonical-title-company');
});

test('acknowledgement write schema trims source and refuses future receipt (9.09)', () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  assert.deepEqual(
    recordEmployerAcknowledgementSchema.parse({
      receivedAt: past,
      source: '  Employer confirmation email  ',
      reference: null,
    }),
    { receivedAt: past, source: 'Employer confirmation email', reference: null },
  );
  const future = new Date(Date.now() + 3_600_000).toISOString();
  assert.equal(
    recordEmployerAcknowledgementSchema.safeParse({
      receivedAt: future,
      source: 'Employer confirmation email',
      reference: null,
    }).success,
    false,
  );
  // The read schema stays permissive so a stored row can never make a lead unreadable.
  assert.equal(
    employerApplicationAcknowledgementSchema.safeParse({
      receivedAt: future,
      source: 'Employer confirmation email',
      reference: null,
    }).success,
    true,
  );
  assert.equal(
    recordEmployerAcknowledgementSchema.safeParse({
      receivedAt: past,
      source: '   ',
      reference: null,
    }).success,
    false,
  );
  assert.equal(
    recordEmployerAcknowledgementSchema.safeParse({
      receivedAt: past,
      source: 'Email',
      reference: 'x'.repeat(241),
    }).success,
    false,
  );
  assert.equal(
    recordEmployerAcknowledgementSchema.safeParse({
      receivedAt: past,
      source: 'Email',
      reference: null,
      ownerId: 'not-client-controlled',
    }).success,
    false,
  );
});
