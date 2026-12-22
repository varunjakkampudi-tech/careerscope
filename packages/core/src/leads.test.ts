import assert from 'node:assert/strict';
import test from 'node:test';
import {
  bulkArchiveLeadsSchema,
  classifyPastedStatusText,
  pasteStatusProposalSchema,
  pastedStatusTextHash,
  employerApplicationAcknowledgementSchema,
  leadListSchema,
  findPossibleDuplicateApplications,
  LeadRepository,
  leadTagsSchema,
  manualLeadFingerprint,
  manualLeadJob,
  manualLeadSchema,
  recordEmployerAcknowledgementSchema,
  updateLeadSchema,
  withdrawalSchema,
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

test('lead list q is trimmed, bounded and strict (9.02)', () => {
  assert.deepEqual(leadListSchema.parse({}), { status: 'saved', limit: 25 });
  assert.equal(leadListSchema.parse({ q: '  react notes  ' }).q, 'react notes');
  assert.equal(leadListSchema.parse({ q: '   ' }).q, '');
  assert.equal(leadListSchema.safeParse({ q: 'x'.repeat(121) }).success, false);
  assert.equal(leadListSchema.safeParse({ q: 42 }).success, false);
  assert.equal(leadListSchema.safeParse({ ownerId: 'not-client-controlled' }).success, false);
});

test('bulk archive body is 1-50 unique uuids and strict (9.02)', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const other = '22222222-2222-4222-8222-222222222222';
  assert.deepEqual(bulkArchiveLeadsSchema.parse({ ids: [id, other] }), { ids: [id, other] });
  assert.equal(bulkArchiveLeadsSchema.safeParse({ ids: [] }).success, false);
  assert.equal(bulkArchiveLeadsSchema.safeParse({ ids: [id, id] }).success, false);
  assert.equal(bulkArchiveLeadsSchema.safeParse({ ids: ['not-a-uuid'] }).success, false);
  assert.equal(
    bulkArchiveLeadsSchema.safeParse({
      ids: Array.from(
        { length: 51 },
        (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      ),
    }).success,
    false,
  );
  assert.equal(
    bulkArchiveLeadsSchema.safeParse({ ids: [id], ownerId: 'not-client-controlled' }).success,
    false,
  );
});

test('withdrawal reason is a bounded candidate-reported record (9.07)', () => {
  assert.deepEqual(withdrawalSchema.parse({ reason: 'compensation', note: '  Below range  ' }), {
    reason: 'compensation',
    note: 'Below range',
  });
  assert.equal(withdrawalSchema.safeParse({ reason: 'ghosted', note: '' }).success, false);
  assert.equal(
    withdrawalSchema.safeParse({ reason: 'other', note: 'x'.repeat(501) }).success,
    false,
  );
  assert.equal(
    withdrawalSchema.safeParse({ reason: 'other', note: '', notifiedEmployer: true }).success,
    false,
  );
  const base = { revision: 1, notes: '', status: 'withdrawn' as const };
  assert.deepEqual(
    updateLeadSchema.parse({ ...base, withdrawal: { reason: 'role_not_fit', note: '' } })
      .withdrawal,
    { reason: 'role_not_fit', note: '' },
  );
  assert.equal(updateLeadSchema.parse({ ...base, withdrawal: null }).withdrawal, null);
});

test('pasted-text classifier proposes each status from clear phrases (12.16)', () => {
  const applied = classifyPastedStatusText(
    'Thank you for applying. We received your application and will review it.',
  );
  assert.equal(applied.proposedStatus, 'applied');
  assert.equal(applied.confidence, 'high');
  assert.ok(applied.signals.includes('applied:thank-you-for-applying'));

  const interview = classifyPastedStatusText(
    'We would like to schedule an interview for the next round next week.',
  );
  assert.equal(interview.proposedStatus, 'interviewing');
  assert.equal(interview.confidence, 'high');

  const offer = classifyPastedStatusText(
    'We are pleased to offer you the role. Your offer letter follows.',
  );
  assert.equal(offer.proposedStatus, 'offer');
  assert.equal(offer.confidence, 'high');

  // A rejection that mentions the interview round is still a rejection.
  const rejected = classifyPastedStatusText(
    'After the technical round, we regret to inform you that we will not be moving forward.',
  );
  assert.equal(rejected.proposedStatus, 'rejected');
  assert.equal(rejected.confidence, 'high');
  assert.ok(rejected.signals.every((signal) => signal.startsWith('rejection:')));
});

test('pasted-text classifier proposes nothing when unclear or tied (12.16)', () => {
  const unclear = classifyPastedStatusText('Hello, thanks for your time yesterday. Regards, Team');
  assert.equal(unclear.proposedStatus, null);
  assert.equal(unclear.confidence, null);

  // Equal top scores: no guessing between an offer and a rejection.
  const tied = classifyPastedStatusText(
    'We are pleased to offer an explanation: you were not selected.',
  );
  assert.equal(tied.proposedStatus, null);

  // A single weak signal is a low-confidence proposal the candidate decides on.
  const weak = classifyPastedStatusText('Please confirm your joining date preference.');
  assert.equal(weak.proposedStatus, 'offer');
  assert.equal(weak.confidence, 'low');
});

test('pasted text is bounded and only its hash is kept (12.16)', () => {
  assert.equal(pasteStatusProposalSchema.safeParse({ text: 'short' }).success, false);
  assert.equal(pasteStatusProposalSchema.safeParse({ text: 'x'.repeat(8001) }).success, false);
  assert.equal(
    pasteStatusProposalSchema.safeParse({ text: 'Thank you for applying to us.', extra: 1 })
      .success,
    false,
  );
  const hash = pastedStatusTextHash('  Thank   you for applying. ');
  assert.match(hash, /^[0-9a-f]{64}$/);
  // Normalisation: whitespace and case differences hash the same paste.
  assert.equal(hash, pastedStatusTextHash('thank you for applying.'));
  assert.notEqual(hash, pastedStatusTextHash('thank you for applying!'));
});

test('manual clipper accepts only candidate-entered https postings, unscored', () => {
  const input = manualLeadSchema.parse({
    title: '  Frontend Engineer ',
    company: 'Example Labs',
    url: 'https://jobs.example.test/roles/1#apply',
  });
  assert.equal(input.title, 'Frontend Engineer');
  assert.equal(input.location, '');
  const job = manualLeadJob(input);
  assert.equal(job.source, 'manual');
  assert.equal(job.match, null);
  assert.equal(job.postedAt, null);
  assert.equal(job.applyUrl, input.url);
  // Same role/company/link (hash ignored) is one idempotent save.
  assert.equal(
    manualLeadFingerprint(input),
    manualLeadFingerprint({ ...input, url: 'https://jobs.example.test/roles/1' }),
  );
  assert.equal(
    manualLeadSchema.safeParse({ title: 'x', company: 'y', url: 'http://jobs.example.test/1' })
      .success,
    false,
  );
  assert.equal(
    manualLeadSchema.safeParse({
      title: 'x',
      company: 'y',
      url: 'https://user:secret@jobs.example.test/1',
    }).success,
    false,
  );
  assert.equal(
    manualLeadSchema.safeParse({ title: '', company: 'y', url: 'https://jobs.example.test/1' })
      .success,
    false,
  );
});

test('possible-duplicate scan is uncapped and limited to application statuses', async () => {
  const statements: string[] = [];
  const targetRow = {
    id: 'target',
    data: {
      fingerprint: 'target-job',
      title: 'Frontend Engineer',
      company: 'Acme Technologies Pvt Ltd',
      location: 'Bengaluru',
      description: 'Synthetic description',
      source: 'remoteok',
      sourceUrl: 'https://jobs.example.test/source',
      applyUrl: 'https://jobs.example.test/apply',
      postedAt: null,
      isRemote: false,
    },
    notes: '',
    tags: [],
    status: 'saved',
    customStageId: null,
    customStageName: null,
    applicationEvidence: null,
    withdrawal: null,
    employerAcknowledgement: null,
    livenessStatus: 'unknown',
    livenessCheckedAt: null,
    revision: 1,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    statusChangedAt: new Date('2026-12-01T00:00:00Z'),
  };
  const database = {
    pool: {
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes('custom_stage_id')) return { rows: [targetRow], rowCount: 1 };
        return {
          rows: [
            {
              id: 'older-duplicate',
              status: 'applied',
              statusChangedAt: new Date('2026-11-01T00:00:00Z'),
              title: 'Frontend Engineer',
              company: 'Acme',
              location: 'Bangalore, KA',
              isRemote: false,
            },
          ],
          rowCount: 1,
        };
      },
    },
  };
  const repository = new LeadRepository(database as never);
  const duplicates = await repository.possibleDuplicateApplications('owner-1', 'target');
  assert.deepEqual(
    duplicates?.map((entry) => entry.id),
    ['older-duplicate'],
  );
  const scan = statements.find((sql) => sql.includes("status IN ('applied'"));
  assert.ok(scan, 'scan must filter to application statuses in SQL');
  assert.doesNotMatch(scan, /LIMIT/i, 'a capped scan silently misses older duplicates');
});
