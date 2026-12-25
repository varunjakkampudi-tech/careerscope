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
  // A NUL (from %00) cannot be a Postgres text parameter at all.
  assert.equal(leadListSchema.safeParse({ q: 'react\u0000notes' }).success, false);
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
  // Runner-up statuses keep their own signals for per-status callers
  // (the email classifier's detected events), even though the proposal
  // itself only names the winner.
  assert.deepEqual(rejected.signalsByStatus.interviewing, ['interview:technical-round']);
  assert.deepEqual(rejected.signalsByStatus.rejected, rejected.signals);
  assert.deepEqual(rejected.signalsByStatus.applied, []);
  assert.deepEqual(rejected.signalsByStatus.offer, []);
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

test('pasted-text classifier never proposes a positive status from negated wording', () => {
  // Terminal negations are rejections, and score nothing for interviewing.
  for (const text of [
    'You have not been shortlisted for this role.',
    'Unfortunately you were not shortlisted this time.',
    'We are not inviting you for an interview.',
    'We will not schedule an interview at this point.',
    'We are unable to offer you the position.',
    'We cannot offer you the position.',
  ]) {
    const result = classifyPastedStatusText(text);
    assert.equal(result.proposedStatus, 'rejected', text);
    assert.equal(result.scores.interviewing, 0, text);
    assert.equal(result.scores.offer, 0, text);
    assert.ok(
      result.signals.every((signal) => signal.startsWith('rejection:')),
      text,
    );
  }
  assert.ok(
    classifyPastedStatusText('You have not been shortlisted.').signals.includes(
      'rejection:not-shortlisted',
    ),
  );

  // Suppressed negations state no outcome on their own: no positive
  // proposal, and no guessed rejection either.
  for (const text of [
    'There is no offer for this role at the moment.',
    'No offer letter will be issued for this application.',
    'We are not pleased to offer you the role.',
    'We are not extending an offer at this time.',
    'We have not received your application yet.',
    'This is not an interview invitation.',
  ]) {
    const result = classifyPastedStatusText(text);
    assert.equal(result.proposedStatus, null, text);
    assert.deepEqual(result.scores, { applied: 0, interviewing: 0, offer: 0, rejected: 0 }, text);
  }

  // Intensifiers and a contrast clause are not negations.
  assert.equal(
    classifyPastedStatusText('You were not only shortlisted, you stood out.').proposedStatus,
    'interviewing',
  );
  assert.equal(
    classifyPastedStatusText('We are not a large company, but you have been shortlisted.')
      .proposedStatus,
    'interviewing',
  );
  assert.equal(
    classifyPastedStatusText('We are pleased to offer you the role.').proposedStatus,
    'offer',
  );
});

test('pasted-text classifier survives email line wrapping and curly apostrophes (12.16)', () => {
  // Pasted mail wraps lines mid-phrase and mid-negation; a wrap is not a
  // clause boundary, so wrapped wording classifies like the unwrapped text
  // instead of proposing the opposite status or nothing at all.
  for (const [text, expected] of [
    ['You have not been\nshortlisted for this role.', 'rejected'],
    ['We are not\ninviting you for an interview at this time.', 'rejected'],
    ['No\noffer letter will be issued for this application.', null],
    ['We are pleased to\noffer you the role. Congratulations!', 'offer'],
    ['Please find your offer\u00a0letter attached for review.', 'offer'],
    ['Thank you for\u00a0applying to the role with us.', 'applied'],
    ['We won’t be proceeding with your application at this time.', 'rejected'],
    ['We can’t offer you the role at this time, sorry.', 'rejected'],
  ] as const) {
    assert.equal(classifyPastedStatusText(text).proposedStatus, expected, text);
  }
  // A blank line is still a paragraph boundary: a negation in the previous
  // paragraph does not negate the next one.
  assert.equal(
    classifyPastedStatusText('We are not a large company.\n\nYou have been shortlisted.')
      .proposedStatus,
    'interviewing',
  );
});

test('lead write schemas refuse control characters Postgres cannot store', () => {
  const url = 'https://jobs.example.test/roles/1';
  assert.equal(
    manualLeadSchema.safeParse({ title: 'Eng\u0000ineer', company: 'Acme', url }).success,
    false,
  );
  assert.equal(
    manualLeadSchema.safeParse({ title: 'Engineer\nFake', company: 'Acme', url }).success,
    false,
  );
  assert.equal(
    manualLeadSchema.safeParse({
      title: 'Engineer',
      company: 'Acme',
      url,
      description: 'Line one\nLine two\tindented',
    }).success,
    true,
  );
  assert.equal(
    manualLeadSchema.safeParse({ title: 'Engineer', company: 'Acme', url, description: 'a\u0000b' })
      .success,
    false,
  );
  const base = { revision: 1, notes: '', status: 'applied' as const };
  assert.equal(updateLeadSchema.safeParse({ ...base, notes: 'a\u0000b' }).success, false);
  assert.equal(updateLeadSchema.safeParse({ ...base, notes: 'a\nb\tc' }).success, true);
  assert.equal(
    updateLeadSchema.safeParse({
      ...base,
      applicationEvidence: {
        method: 'Portal\u0000',
        appliedAt: new Date(Date.now() - 60_000).toISOString(),
        confirmation: 'unknown',
        source: '',
        confidence: 'unknown',
      },
    }).success,
    false,
  );
  assert.equal(
    updateLeadSchema.safeParse({
      revision: 1,
      notes: '',
      status: 'withdrawn',
      withdrawal: { reason: 'other', note: 'a\u0000b' },
    }).success,
    false,
  );
});

test('acknowledgement reference is trimmed and a blank one means none (9.09)', () => {
  const past = new Date(Date.now() - 60_000).toISOString();
  // The idempotent-repeat check compares the stored reference exactly, so
  // surrounding whitespace must not make the same acknowledgement a new row.
  assert.equal(
    recordEmployerAcknowledgementSchema.parse({
      receivedAt: past,
      source: 'Email',
      reference: '  REF-1  ',
    }).reference,
    'REF-1',
  );
  assert.equal(
    recordEmployerAcknowledgementSchema.parse({
      receivedAt: past,
      source: 'Email',
      reference: '   ',
    }).reference,
    null,
  );
  assert.equal(
    recordEmployerAcknowledgementSchema.safeParse({
      receivedAt: past,
      source: 'Email',
      reference: 'A\u0000B',
    }).success,
    false,
  );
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
  // Host case is normalised by URL parsing, so it still saves once...
  assert.equal(
    manualLeadFingerprint(input),
    manualLeadFingerprint({ ...input, url: 'https://JOBS.EXAMPLE.TEST/roles/1' }),
  );
  // ...but path/query case can identify a different posting (short links,
  // requisition ids), so it must not collapse into the first save.
  assert.notEqual(
    manualLeadFingerprint({ ...input, url: 'https://jobs.example.test/Roles/AbC?ref=XyZ' }),
    manualLeadFingerprint({ ...input, url: 'https://jobs.example.test/roles/abc?ref=xyz' }),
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

test('acknowledgement recording is idempotent and an older ack never displaces the newest', async () => {
  const newer = {
    receivedAt: '2026-12-10T10:00:00.000Z',
    source: 'Employer confirmation email',
    reference: 'ACK-2',
  };
  const row = {
    id: 'lead-1',
    data: {
      fingerprint: 'synthetic-job',
      title: 'Synthetic engineer',
      company: 'Synthetic company',
      location: 'Remote',
      description: 'Synthetic description',
      source: 'remoteok',
      sourceUrl: 'https://jobs.example.test/source',
      applyUrl: 'https://jobs.example.test/apply',
      postedAt: null,
      isRemote: false,
    },
    notes: '',
    tags: [],
    status: 'applied',
    customStageId: null,
    customStageName: null,
    applicationEvidence: null,
    withdrawal: null,
    // Reads expose the newest receivedAt; the fake returns that row even
    // when an older acknowledgement is recorded after it.
    employerAcknowledgement: newer,
    livenessStatus: 'unknown',
    livenessCheckedAt: null,
    revision: 1,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    statusChangedAt: new Date('2026-12-01T00:00:00Z'),
  };
  const statements: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    query: async (sql: string, params: unknown[] = []) => {
      statements.push({ sql, params });
      if (sql.includes('FROM saved_leads')) return { rows: [row], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };
  const database = { pool: { connect: async () => client } };
  const repository = new LeadRepository(database as never);

  // An older acknowledgement recorded late: kept as history by the
  // insert, but the returned lead still exposes the newer one.
  const older = await repository.recordAcknowledgement('owner-1', 'lead-1', {
    receivedAt: '2026-12-05T10:00:00.000Z',
    source: 'Employer confirmation email',
    reference: 'ACK-1',
  });
  assert.deepEqual(older?.employerAcknowledgement, newer);

  // An exact repeat of the newer acknowledgement inserts nothing: the
  // statement itself carries the existence check, scoped to the owner
  // and lead, comparing the received instant and reference null-safely.
  const repeat = await repository.recordAcknowledgement('owner-1', 'lead-1', newer);
  assert.deepEqual(repeat?.employerAcknowledgement, newer);
  const inserts = statements.filter((entry) =>
    entry.sql.includes('INSERT INTO employer_application_acknowledgements'),
  );
  assert.equal(inserts.length, 2);
  for (const insert of inserts) {
    assert.match(insert.sql, /WHERE NOT EXISTS/);
    assert.match(insert.sql, /ack\.owner_id = \$2 AND ack\.lead_id = \$3/);
    assert.match(insert.sql, /ack\.received_at = \$4::timestamptz/);
    assert.match(insert.sql, /ack\.reference IS NOT DISTINCT FROM \$6::text/);
  }
  assert.deepEqual(inserts[1]?.params.slice(1), [
    'owner-1',
    'lead-1',
    newer.receivedAt,
    newer.source,
    newer.reference,
  ]);
});

test('pasted-text classifier does not call a deferred outcome a rejection', () => {
  for (const text of [
    'We are not inviting you to interview yet; your application is still under review.',
    'We cannot schedule an interview this week. Please choose another slot.',
    'You have not been shortlisted yet.',
  ]) {
    assert.equal(classifyPastedStatusText(text).proposedStatus, null, text);
  }
  // The same negations without a deferral stay terminal.
  assert.equal(
    classifyPastedStatusText('We are not inviting you to interview.').proposedStatus,
    'rejected',
  );
  // "Invited to interview" without "you" is the same invitation.
  assert.equal(
    classifyPastedStatusText('You are invited to interview next Tuesday.').proposedStatus,
    'interviewing',
  );
});

test('manual clipper refuses a scheme-less or malformed link as validation, never a throw', () => {
  // The common paste has no scheme. The URL refinement also runs for values
  // the base URL check refused, so it must answer a validation failure
  // instead of throwing a TypeError the API would surface as a 500.
  for (const url of [
    'jobs.example.test/roles/1',
    'not a url',
    'https://jobs.example.test/a b',
    'https://jobs.example.test\\roles\\1',
  ]) {
    assert.equal(manualLeadSchema.safeParse({ title: 'x', company: 'y', url }).success, false, url);
  }
  // Same guard on the collected-job link: a malformed provider link is a
  // per-job validation failure the collector can skip, not a throw.
  assert.equal(
    collectedJobSchema.safeParse({
      fingerprint: 'synthetic-job',
      title: 'Synthetic engineer',
      company: 'Synthetic company',
      location: 'Remote',
      description: 'Synthetic description',
      source: 'remoteok',
      sourceUrl: 'jobs.example.test/source',
      applyUrl: 'https://jobs.example.test/apply',
      postedAt: null,
    }).success,
    false,
  );
});

test('status-proposal list discloses when older proposals fall off the page', async () => {
  const leadRow = {
    id: 'lead-1',
    data: {
      fingerprint: 'synthetic-job',
      title: 'Synthetic engineer',
      company: 'Synthetic company',
      location: 'Remote',
      description: 'Synthetic description',
      source: 'remoteok',
      sourceUrl: 'https://jobs.example.test/source',
      applyUrl: 'https://jobs.example.test/apply',
      postedAt: null,
      isRemote: false,
    },
    notes: '',
    tags: [],
    status: 'applied',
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
  const proposals = Array.from({ length: 21 }, (_, index) => ({ id: `proposal-${index}` }));
  const database = {
    pool: {
      query: async (sql: string) => {
        if (sql.includes('lead_status_proposals'))
          return { rows: proposals, rowCount: proposals.length };
        return { rows: [leadRow], rowCount: 1 };
      },
    },
  };
  const repository = new LeadRepository(database as never);
  const page = await repository.listStatusProposals('owner-1', 'lead-1');
  assert.equal(page?.items.length, 20);
  assert.equal(page?.truncated, true);
});
