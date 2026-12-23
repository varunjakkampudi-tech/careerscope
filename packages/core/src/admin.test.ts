import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountRoles,
  auditRedacted,
  buildAuditEntry,
  can,
  canModerateCase,
  isAccountRole,
  investigationText,
  investigationTransition,
  isInvestigationActive,
  isPrivacyRequestOverdue,
  isPrivilegedRole,
  moderationActions,
  moderationQualitySummary,
  privilegedAuditOperations,
  moderationStatuses,
  moderationTransition,
  permissions,
  permissionsFor,
  privacyRequestActions,
  privacyRequestDueAt,
  privacyRequestStatuses,
  privacyTransition,
  privacyExportMaxStringLength,
  privacyExportTruncated,
  redactAuditMetadata,
  sanitisePrivacyExport,
  type AccountRole,
  type Permission,
} from './admin.js';

test('the permission matrix is a strict hierarchy with least privilege per role', () => {
  const expected: Record<AccountRole, Permission[]> = {
    candidate: ['moderation:report', 'privacy:request', 'verification:request'],
    moderator: [
      'moderation:report',
      'privacy:request',
      'verification:request',
      'moderation:read',
      'moderation:decide',
    ],
    admin: [
      'moderation:report',
      'privacy:request',
      'verification:request',
      'moderation:read',
      'moderation:decide',
      'audit:read',
      'privacy:read',
      'privacy:decide',
      'users:read',
      'users:manage',
      'analytics:read',
      'employers:read',
      'employers:decide',
      'referrers:read',
      'referrers:decide',
      'candidates:read',
      'candidates:decide',
      'content:read',
      'content:write',
    ],
    super_admin: [...permissions],
  };
  for (const role of accountRoles) {
    assert.deepEqual(permissionsFor(role), expected[role], role);
    for (const permission of permissions)
      assert.equal(
        can(role, permission),
        expected[role].includes(permission),
        `${role} ${permission}`,
      );
  }
  // The gates the API relies on, stated plainly.
  assert.equal(can('candidate', 'moderation:read'), false);
  assert.equal(can('moderator', 'audit:read'), false);
  assert.equal(can('moderator', 'privacy:read'), false);
  assert.equal(can('moderator', 'content:write'), false);
  assert.equal(can('admin', 'content:write'), true);
  assert.equal(can('admin', 'roles:assign'), false);
  assert.equal(can('super_admin', 'roles:assign'), true);
});

test('only candidate is unprivileged and unknown roles fail closed', () => {
  assert.equal(isPrivilegedRole('candidate'), false);
  for (const role of ['moderator', 'admin', 'super_admin'] as const)
    assert.equal(isPrivilegedRole(role), true, role);
  assert.equal(isAccountRole('super_admin'), true);
  for (const value of ['recruiter', 'Admin', '', null, undefined, 42, {}])
    assert.equal(isAccountRole(value), false, String(value));
});

test('moderation cases follow open -> in_review -> actioned/dismissed with an appeal loop', () => {
  assert.equal(moderationTransition('open', 'start_review'), 'in_review');
  assert.equal(moderationTransition('in_review', 'action'), 'actioned');
  assert.equal(moderationTransition('in_review', 'dismiss'), 'dismissed');
  assert.equal(moderationTransition('actioned', 'appeal'), 'appealed');
  assert.equal(moderationTransition('dismissed', 'appeal'), 'appealed');
  assert.equal(moderationTransition('appealed', 'reopen'), 'in_review');
  // A case cannot be decided before review, appealed before a decision, or decided twice.
  const legal = new Set([
    'open:start_review',
    'in_review:action',
    'in_review:dismiss',
    'actioned:appeal',
    'dismissed:appeal',
    'appealed:reopen',
  ]);
  for (const status of moderationStatuses)
    for (const action of moderationActions)
      assert.equal(
        moderationTransition(status, action) !== null,
        legal.has(`${status}:${action}`),
        `${status} + ${action}`,
      );
});

test('separation of duties: a reporter can never moderate their own case', () => {
  assert.equal(canModerateCase({ actorId: 'user-1', reporterId: 'user-1' }), false);
  assert.equal(canModerateCase({ actorId: 'user-2', reporterId: 'user-1' }), true);
});

test('separation of duties: the subject of a case can never moderate it', () => {
  // A case about the moderator's own account/profile is a conflict even
  // when someone else reported it: they must not dismiss it themselves.
  for (const subjectType of ['account', 'profile'] as const)
    assert.equal(
      canModerateCase({
        actorId: 'user-1',
        reporterId: 'user-2',
        subjectType,
        subjectId: 'user-1',
      }),
      false,
      subjectType,
    );
  // Other subject kinds name things, not the actor, and a case about
  // someone else is workable.
  assert.equal(
    canModerateCase({
      actorId: 'user-1',
      reporterId: 'user-2',
      subjectType: 'job',
      subjectId: 'user-1',
    }),
    true,
  );
  assert.equal(
    canModerateCase({
      actorId: 'user-1',
      reporterId: 'user-2',
      subjectType: 'account',
      subjectId: 'user-3',
    }),
    true,
  );
});

test('privacy requests follow received -> in_progress -> completed/rejected or withdrawn', () => {
  assert.equal(privacyTransition('received', 'start'), 'in_progress');
  assert.equal(privacyTransition('received', 'withdraw'), 'withdrawn');
  assert.equal(privacyTransition('in_progress', 'complete'), 'completed');
  assert.equal(privacyTransition('in_progress', 'reject'), 'rejected');
  assert.equal(privacyTransition('in_progress', 'withdraw'), 'withdrawn');
  const legal = new Set([
    'received:start',
    'received:withdraw',
    'in_progress:complete',
    'in_progress:reject',
    'in_progress:withdraw',
  ]);
  for (const status of privacyRequestStatuses)
    for (const action of privacyRequestActions)
      assert.equal(
        privacyTransition(status, action) !== null,
        legal.has(`${status}:${action}`),
        `${status} + ${action}`,
      );
});

test('a privacy request is due exactly 30 days after receipt and overdue only while open', () => {
  const received = new Date('2026-12-19T00:00:00.000Z');
  const due = privacyRequestDueAt(received);
  assert.equal(due.toISOString(), '2027-01-18T00:00:00.000Z');
  assert.equal(isPrivacyRequestOverdue('received', due, due), false);
  assert.equal(isPrivacyRequestOverdue('in_progress', due, new Date(due.getTime() + 1)), true);
  for (const status of ['completed', 'rejected', 'withdrawn'] as const)
    assert.equal(isPrivacyRequestOverdue(status, due, new Date(due.getTime() + 1)), false, status);
});

test('audit metadata redacts secret keys and secret-shaped values at any depth', () => {
  const metadata = {
    from: 'in_review',
    to: 'actioned',
    password: 'hunter2',
    nested: { totpCode: '123456', api_key: 'sk-abcdefgh12345678', note: 'kept' },
    headers: { authorization: 'Bearer abc.def.ghi', cookie: 'session=abc' },
    message: 'used Bearer abc.def.ghi and key sk-abcdefgh12345678',
    jwt: ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxIn0', 'signature'].join('.'),
    list: [{ sessionToken: 'abc' }, 'plain'],
  };
  const redacted = redactAuditMetadata(metadata);
  assert.deepEqual(redacted, {
    from: 'in_review',
    to: 'actioned',
    password: auditRedacted,
    nested: { totpCode: auditRedacted, api_key: auditRedacted, note: 'kept' },
    headers: { authorization: auditRedacted, cookie: auditRedacted },
    message: `used ${auditRedacted} and key ${auditRedacted}`,
    jwt: auditRedacted,
    list: [{ sessionToken: auditRedacted }, 'plain'],
  });
  // The caller's object is never mutated.
  assert.equal(metadata.password, 'hunter2');
  assert.equal(metadata.nested.note, 'kept');
});

test('audit metadata is bounded so a built entry always fits the database check', () => {
  const wide = Object.fromEntries(
    Array.from({ length: 200 }, (_, index) => [`key${index}`, 'x'.repeat(400)]),
  );
  assert.deepEqual(redactAuditMetadata(wide), { truncated: true });
  const long = redactAuditMetadata({ note: 'y'.repeat(5000) });
  assert.ok((long.note as string).length <= 501);
  let deep: Record<string, unknown> = { leaf: 'value' };
  for (let level = 0; level < 12; level += 1) deep = { child: deep };
  assert.ok(JSON.stringify(redactAuditMetadata(deep)).includes(auditRedacted));
  assert.deepEqual(redactAuditMetadata(undefined), {});
});

test('buildAuditEntry validates the action and target and redacts metadata', () => {
  const entry = buildAuditEntry({
    actorId: '11111111-1111-4111-8111-111111111111',
    actorRole: 'moderator',
    action: 'moderation.decision',
    targetType: 'moderation_case',
    targetId: '22222222-2222-4222-8222-222222222222',
    metadata: { from: 'in_review', to: 'dismissed', otp: '123456' },
    requestId: 'request-1',
  });
  assert.deepEqual(entry, {
    actorId: '11111111-1111-4111-8111-111111111111',
    actorRole: 'moderator',
    action: 'moderation.decision',
    targetType: 'moderation_case',
    targetId: '22222222-2222-4222-8222-222222222222',
    metadata: { from: 'in_review', to: 'dismissed', otp: auditRedacted },
    requestId: 'request-1',
  });
  const base = { actorId: 'a', actorRole: 'admin' as const, targetType: 'account' };
  assert.throws(() => buildAuditEntry({ ...base, action: 'Bad Action!' }), TypeError);
  assert.throws(() => buildAuditEntry({ ...base, action: '' }), TypeError);
  assert.throws(
    () => buildAuditEntry({ ...base, action: 'ok.action', targetType: 'Bad Type' }),
    TypeError,
  );
  assert.throws(
    () => buildAuditEntry({ ...base, action: 'ok.action', targetId: 'x'.repeat(257) }),
    TypeError,
  );
  // Optional fields default to null and empty metadata.
  const minimal = buildAuditEntry({ ...base, action: 'privacy.request_created' });
  assert.equal(minimal.targetId, null);
  assert.equal(minimal.requestId, null);
  assert.deepEqual(minimal.metadata, {});
});

test('false-positive monitoring reports recorded outcomes only, null when unknown (6.12)', () => {
  const empty = moderationQualitySummary([]);
  assert.equal(empty.total, 0);
  assert.equal(empty.dismissalRate, null);
  assert.equal(empty.overturnRate, null);
  assert.equal(empty.needsAttention, false);
  const summary = moderationQualitySummary([
    { status: 'actioned', reason: 'scam', subjectType: 'job', appealed: false, count: 30 },
    { status: 'dismissed', reason: 'spam', subjectType: 'job', appealed: false, count: 10 },
    { status: 'dismissed', reason: 'scam', subjectType: 'job', appealed: true, count: 10 },
    { status: 'actioned', reason: 'scam', subjectType: 'profile', appealed: true, count: 10 },
    { status: 'open', reason: 'other', subjectType: 'other', appealed: false, count: 5 },
  ]);
  assert.equal(summary.total, 65);
  assert.equal(summary.decided, 60);
  assert.equal(summary.dismissalRate, 20 / 60);
  assert.equal(summary.appealed, 20);
  assert.equal(summary.overturnRate, 0.5);
  assert.equal(summary.needsAttention, true);
  assert.equal(summary.byReason.scam, 50);
  // Small samples never raise the flag, however bad the rate looks.
  const small = moderationQualitySummary([
    { status: 'dismissed', reason: 'spam', subjectType: 'job', appealed: true, count: 3 },
  ]);
  assert.equal(small.dismissalRate, 1);
  assert.equal(small.needsAttention, false);
  assert.throws(
    () =>
      moderationQualitySummary([
        { status: 'open', reason: 'spam', subjectType: 'job', appealed: false, count: -1 },
      ]),
    TypeError,
  );
});

test('every privileged operation names a real permission and audit action (16.16)', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../../../apps/api/src/app.ts', import.meta.url), 'utf8');
  assert.ok(privilegedAuditOperations.length >= 4);
  for (const entry of privilegedAuditOperations) {
    assert.ok(permissions.includes(entry.permission), entry.operation);
    assert.ok(
      app.includes(`action: '${entry.auditAction}'`),
      `${entry.operation} must write ${entry.auditAction} in the API`,
    );
    assert.ok(
      app.includes(`requirePermission(request, '${entry.permission}')`),
      `${entry.operation} must require ${entry.permission}`,
    );
  }
});

test('fraud investigations follow open -> in_progress -> decided -> closed with reopen (16.08)', () => {
  assert.equal(investigationTransition('open', 'start'), 'in_progress');
  assert.equal(investigationTransition('open', 'decide'), 'decided');
  assert.equal(investigationTransition('in_progress', 'decide'), 'decided');
  assert.equal(investigationTransition('decided', 'close'), 'closed');
  assert.equal(investigationTransition('decided', 'reopen'), 'in_progress');
  assert.equal(investigationTransition('closed', 'reopen'), 'in_progress');
  // No skipping the decision, no deciding twice, no closing an active case.
  assert.equal(investigationTransition('open', 'close'), null);
  assert.equal(investigationTransition('in_progress', 'close'), null);
  assert.equal(investigationTransition('decided', 'decide'), null);
  assert.equal(investigationTransition('closed', 'decide'), null);
  assert.equal(investigationTransition('open', 'reopen'), null);
  assert.equal(isInvestigationActive('open'), true);
  assert.equal(isInvestigationActive('in_progress'), true);
  assert.equal(isInvestigationActive('decided'), false);
  assert.equal(isInvestigationActive('closed'), false);
});

test('investigation text is bounded and refuses secret-shaped values (16.08)', () => {
  assert.equal(
    investigationText('  Posting asks for a deposit.  ', 2000, true),
    'Posting asks for a deposit.',
  );
  assert.equal(investigationText('', 2000, true), null);
  assert.equal(investigationText('   ', 2000, true), null);
  assert.equal(investigationText(undefined, 2000, true), null);
  assert.equal(investigationText(undefined, 2000, false), '');
  assert.equal(investigationText('x'.repeat(2001), 2000, true), null);
  assert.equal(investigationText('x'.repeat(2000), 2000, true)?.length, 2000);
  // Credentials are refused outright, never stored or echoed.
  assert.equal(investigationText('token: abc123secret', 2000, true), null);
  assert.equal(investigationText('password=hunter2', 2000, true), null);
  assert.equal(investigationText('Bearer abc.def.ghi', 2000, true), null);
  assert.equal(investigationText('key sk-1234567890abcdef', 2000, true), null);
  assert.equal(investigationText(42, 2000, true), null);
});

test('DSAR export sanitisation redacts secrets in free text and JSON, keeps owner text', () => {
  const input = {
    account: { email: 'owner@example.com', totpEnabledAt: '2026-12-20T10:00:00.000Z' },
    profile: {
      data: {
        headline: 'React developer in Hyderabad',
        passwordHash: 'hash-value',
        nested: { apiKey: 'sk-1234567890abcdef', totpSecret: 'JBSWY3DPEHPK3PXP' },
        photoBytes: 'aGVsbG8=',
        resumeContent: 'raw resume words',
        avatar: 'data:image/png;base64,iVBORw0KGgo=',
      },
    },
    notes: 'Recruiter asked; my password: hunter2 and Bearer abc.def-123',
    message: 'Ordinary free text stays verbatim.',
    blob: 'A'.repeat(2100),
    binary: new Uint8Array([1, 2, 3]),
    long: 'x '.repeat(privacyExportMaxStringLength),
  };
  const { value, redactedCount, truncatedCount } = sanitisePrivacyExport(input) as {
    value: typeof input & { profile: { data: Record<string, unknown> }; binary: unknown };
    redactedCount: number;
    truncatedCount: number;
  };
  const serialised = JSON.stringify(value);
  for (const secret of [
    'hash-value',
    'sk-1234567890abcdef',
    'JBSWY3DPEHPK3PXP',
    'aGVsbG8=',
    'raw resume words',
    'iVBORw0KGgo',
    'hunter2',
    'abc.def-123',
  ])
    assert.equal(serialised.includes(secret), false, secret);
  assert.equal(value.account.email, 'owner@example.com');
  // A timestamp fact is not authenticator material and survives.
  assert.equal(value.account.totpEnabledAt, '2026-12-20T10:00:00.000Z');
  assert.equal(value.profile.data.headline, 'React developer in Hyderabad');
  assert.equal(value.message, 'Ordinary free text stays verbatim.');
  assert.equal(value.binary, auditRedacted);
  assert.ok(value.long.endsWith(privacyExportTruncated));
  assert.ok(redactedCount >= 8, String(redactedCount));
  assert.equal(truncatedCount, 1);
  // Input is never mutated.
  assert.equal(input.profile.data.passwordHash, 'hash-value');
});

test('DSAR export sanitisation bounds depth and width with explicit markers', () => {
  let deep: Record<string, unknown> = { leaf: 'value' };
  for (let i = 0; i < 20; i += 1) deep = { child: deep };
  const wide = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`k${i}`, i]));
  const { value, truncatedCount } = sanitisePrivacyExport({ deep, wide });
  assert.ok(JSON.stringify(value).includes(privacyExportTruncated));
  assert.ok(truncatedCount >= 2, String(truncatedCount));
});

test('audit/DSAR hardening: invalid dates, secret-shaped keys, proto keys, identifier validation', () => {
  // An invalid Date must redact, never throw and break the audited action.
  assert.deepEqual(redactAuditMetadata({ at: new Date(Number.NaN) }), { at: auditRedacted });
  const exported = sanitisePrivacyExport({ at: new Date(Number.NaN) }) as {
    value: Record<string, unknown>;
    redactedCount: number;
  };
  assert.equal(exported.value.at, auditRedacted);
  assert.ok(exported.redactedCount >= 1);
  // A secret hiding in a key name is redacted as a key.
  const keyed = redactAuditMetadata({ 'sk-1234567890abcdef': 'x', note: 'kept' });
  assert.equal(JSON.stringify(keyed).includes('sk-1234567890abcdef'), false);
  assert.equal(keyed.note, 'kept');
  // __proto__ is stored as data and survives serialisation.
  const proto = redactAuditMetadata(JSON.parse('{"__proto__":{"polluted":true},"a":1}'));
  assert.equal(JSON.stringify(proto).includes('__proto__'), true);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  const protoExport = sanitisePrivacyExport(JSON.parse('{"__proto__":{"polluted":true}}')) as {
    value: Record<string, unknown>;
  };
  assert.equal(JSON.stringify(protoExport.value).includes('__proto__'), true);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  // New credential shapes redact in values and refuse in investigation text.
  for (const secret of [
    'ghp_1234567890abcdefghij',
    'AKIAIOSFODNN7EXAMPLE',
    'postgres://user:hunter2@db.example.test/test_00000000-0000-4000-8000-000000000000',
  ]) {
    assert.equal(
      JSON.stringify(redactAuditMetadata({ note: `saw ${secret}` })).includes(secret),
      false,
      secret,
    );
    assert.equal(investigationText(`saw ${secret}`, 2000, true), null, secret);
  }
  assert.equal(investigationText('-----BEGIN PRIVATE KEY----- abc', 2000, true), null);
  assert.equal(investigationText('note with\u0000nul', 2000, true), null);
  // Identifiers stored verbatim are validated.
  const base = {
    actorId: 'a',
    actorRole: 'admin' as const,
    action: 'ok.action',
    targetType: 'account',
  };
  assert.throws(() => buildAuditEntry({ ...base, actorId: '' }), TypeError);
  assert.throws(() => buildAuditEntry({ ...base, actorId: 'a b' }), TypeError);
  assert.throws(() => buildAuditEntry({ ...base, actorRole: 'root' as never }), TypeError);
  assert.throws(() => buildAuditEntry({ ...base, targetId: 'sk-1234567890abcdef' }), TypeError);
  assert.throws(() => buildAuditEntry({ ...base, requestId: 'req 1' }), TypeError);
  // Count/flag metadata about secret-named things survives typed, only typed.
  assert.deepEqual(
    redactAuditMetadata({ sessionsRevoked: 2, otpChallengesInvalidated: 1, sessionToken: 'x' }),
    { sessionsRevoked: 2, otpChallengesInvalidated: 1, sessionToken: auditRedacted },
  );
  // Whitespace variants are the same person for separation of duties.
  assert.equal(canModerateCase({ actorId: ' user-1 ', reporterId: 'user-1' }), false);
  assert.equal(canModerateCase({ actorId: '', reporterId: 'user-1' }), false);
  // Unknown enum rows throw instead of producing NaN buckets.
  assert.throws(
    () =>
      moderationQualitySummary([
        { status: 'bogus' as never, reason: 'spam', subjectType: 'job', appealed: false, count: 1 },
      ]),
    TypeError,
  );
  // Unknown stored statuses fail closed on transitions.
  assert.equal(moderationTransition('bogus' as never, 'action'), null);
  assert.equal(privacyTransition('bogus' as never, 'start'), null);
  assert.equal(investigationTransition('bogus' as never, 'start'), null);
});

test('unknown roles hold no permissions and separation of duties needs known parties', () => {
  // Regression: walking the hierarchy for an unknown role used to grant
  // the full permission set, including roles:assign.
  assert.deepEqual(permissionsFor('root' as never), []);
  assert.equal(can('root' as never, 'roles:assign'), false);
  assert.equal(can('candidate', 'bogus' as never), false);
  // A missing reporter or account subject cannot clear separation of duties.
  assert.equal(canModerateCase({ actorId: 'user-1', reporterId: '' }), false);
  assert.equal(
    canModerateCase({ actorId: 'user-1', reporterId: 'user-2', subjectType: 'account' }),
    false,
  );
  assert.equal(
    canModerateCase({
      actorId: 'user-1',
      reporterId: 'user-2',
      subjectType: 'account',
      subjectId: 'user-3',
    }),
    true,
  );
  // Prototype keys never resolve as transitions.
  assert.equal(moderationTransition('__proto__' as never, 'constructor' as never), null);
  assert.equal(privacyTransition('__proto__' as never, 'constructor' as never), null);
  assert.equal(investigationTransition('__proto__' as never, 'constructor' as never), null);
  // An unreadable due date on an open request reads as overdue, not safe.
  assert.equal(isPrivacyRequestOverdue('received', new Date(Number.NaN), new Date()), true);
  assert.equal(isPrivacyRequestOverdue('completed', new Date(Number.NaN), new Date()), false);
  // A malformed text bound refuses instead of unbounding the field.
  assert.equal(investigationText('note', Number.NaN, true), null);
  assert.equal(investigationText('note', 0, true), null);
  assert.equal(investigationText('note', 2.5, true), null);
});

test('audit redaction covers labelled credentials and underscore key shapes', () => {
  const redacted = redactAuditMetadata({
    note: 'the password: hunter2 was shared',
    stripe: 'sk_live_1234567890abcdef',
    slack: 'xoxb-' + '1234567890abcdef',
    passphrase: 'correct horse battery staple',
    recoveryCode: 'abcd-1234',
    pin: '1234',
    shipping: 'kept',
    count: Number.NaN,
  });
  const serialised = JSON.stringify(redacted);
  for (const secret of [
    'hunter2',
    'sk_live_1234567890abcdef',
    'xoxb-' + '1234567890abcdef',
    'correct horse',
    'abcd-1234',
  ])
    assert.equal(serialised.includes(secret), false, secret);
  assert.equal(redacted.pin, auditRedacted);
  assert.equal(redacted.shipping, 'kept');
  assert.equal(redacted.count, auditRedacted);
  assert.equal(investigationText('saw sk_live_1234567890abcdef', 2000, true), null);
});

test('an erased (null) reporter does not block or crash moderation', () => {
  assert.equal(
    canModerateCase({ actorId: 'mod-1', reporterId: null, subjectType: 'job', subjectId: 'j1' }),
    true,
  );
  assert.equal(
    canModerateCase({
      actorId: 'mod-1',
      reporterId: null,
      subjectType: 'account',
      subjectId: 'mod-1',
    }),
    false,
  );
  assert.equal(canModerateCase({ actorId: 'mod-1', reporterId: '' }), false);
});

test('DSAR sanitisation redacts every credential key shape and non-finite numbers', () => {
  const { value } = sanitisePrivacyExport({
    passphrase: 'correct horse battery staple',
    recoveryCode: 'abcd-1234',
    backupCode: 'wxyz-9876',
    accessKey: 'AKIAIOSFODNN7EXAMPLE',
    signingKey: 'signing-material',
    encryptionKey: 'encryption-material',
    pin: '1234',
    score: Number.NaN,
    ratio: Number.POSITIVE_INFINITY,
    shipping: 'kept',
  }) as { value: Record<string, unknown> };
  const serialised = JSON.stringify(value);
  for (const secret of [
    'correct horse',
    'abcd-1234',
    'wxyz-9876',
    'signing-material',
    'encryption-material',
  ])
    assert.equal(serialised.includes(secret), false, secret);
  assert.equal(value.pin, auditRedacted);
  assert.equal(value.score, auditRedacted);
  assert.equal(value.ratio, auditRedacted);
  assert.equal(value.shipping, 'kept');
});

test('truncation never splits a surrogate pair into a lone escape', () => {
  // An astral character straddling the bound would otherwise leave a
  // lone high surrogate, which serialises as an unpaired \udXXX escape
  // that a jsonb audit column rejects — failing the audited action.
  const note = redactAuditMetadata({ note: `${'a'.repeat(499)}\u{1f600}${'b'.repeat(10)}` })
    .note as string;
  assert.equal(note, `${'a'.repeat(499)}…`);
  const exported = sanitisePrivacyExport(`${'a'.repeat(19_999)}\u{1f600}${'b'.repeat(5)}`)
    .value as string;
  assert.equal(exported, `${'a'.repeat(19_999)}…${privacyExportTruncated}`);
});

test('separation of duties fails closed on an unknown or omitted subject kind', () => {
  // An unrecognised stored subject type cannot prove the case names a
  // thing rather than the actor, so it must not skip the subject check.
  assert.equal(
    canModerateCase({
      actorId: 'user-1',
      reporterId: 'user-2',
      subjectType: 'Account' as never,
      subjectId: 'user-1',
    }),
    false,
  );
  // Omitting the kind while naming the actor as the subject is the
  // same unverifiable conflict; naming someone else stays workable.
  assert.equal(
    canModerateCase({ actorId: 'user-1', reporterId: 'user-2', subjectId: ' user-1 ' }),
    false,
  );
  assert.equal(
    canModerateCase({ actorId: 'user-1', reporterId: 'user-2', subjectId: 'user-3' }),
    true,
  );
});

test('key-material and PIN keys redact in audit metadata and DSAR export', () => {
  const metadata = redactAuditMetadata({
    encryptionKey: 'abc123',
    signingKey: 'xyz',
    masterKey: 'm',
    userPin: '1234',
    shipping: 'kept',
    note: 'encryptionKey=abc123 userPin=1234',
  });
  assert.equal(metadata.encryptionKey, auditRedacted);
  assert.equal(metadata.signingKey, auditRedacted);
  assert.equal(metadata.masterKey, auditRedacted);
  assert.equal(metadata.userPin, auditRedacted);
  assert.equal(metadata.shipping, 'kept');
  assert.equal(String(metadata.note).includes('abc123'), false);
  assert.equal(String(metadata.note).includes('1234'), false);
});

test('DSAR sanitisation redacts parameterised data URIs, base64url and Buffer JSON', () => {
  const sanitised = sanitisePrivacyExport({
    photo: 'data:image/png;charset=utf-8;base64,iVBORw0KGgo=',
    blob: 'ab-_'.repeat(600),
    wrapped: `${'QUJD'.repeat(300)}\n${'QUJD'.repeat(300)}`,
    buffer: { type: 'Buffer', data: [137, 80, 78, 71] },
    ordinary: { type: 'Buffer', data: ['not', 'bytes'] },
  });
  const value = sanitised.value as Record<string, unknown>;
  assert.equal(value.photo, auditRedacted);
  assert.equal(value.blob, auditRedacted);
  assert.equal(value.wrapped, auditRedacted);
  assert.equal(value.buffer, auditRedacted);
  assert.deepEqual(value.ordinary, { type: 'Buffer', data: ['not', 'bytes'] });
  assert.ok(sanitised.redactedCount >= 4);
});

test('every audit insert in the API goes through buildAuditEntry', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../../../apps/api/src/app.ts', import.meta.url), 'utf8');
  const inserts = [...app.matchAll(/insertAuditEntry\(\s*(?:client|writer),\s*([A-Za-z{]+)/g)];
  assert.ok(inserts.length >= 10);
  for (const insert of inserts) assert.equal(insert[1], 'buildAuditEntry');
});

test('every admin/recruiter/referral/moderation/privacy route is rate limited', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../../../apps/api/src/app.ts', import.meta.url), 'utf8');
  const starts = [...app.matchAll(/app\.(?:get|post|put|patch|delete)\(\s*'([^']+)'/g)];
  assert.ok(starts.length > 100);
  for (const [index, start] of starts.entries()) {
    const path = start[1]!;
    if (!/(admin|recruiter|referral|moderation|privacy)/.test(path)) continue;
    const block = app.slice(start.index, starts[index + 1]?.index ?? app.length);
    assert.ok(block.includes('consumeRateLimit'), `${path} must consume a rate limit`);
  }
});

test('prose credential assignments and bare auth/jwt/salt/hash keys never survive', () => {
  // "password is …" discloses the same credential as "password: …" in audit
  // metadata, the DSAR bundle and investigation evidence alike.
  const note = 'user said password is hunter2secret and otp was 123456';
  assert.equal(JSON.stringify(redactAuditMetadata({ note })).includes('hunter2secret'), false);
  assert.equal(JSON.stringify(redactAuditMetadata({ note })).includes('123456'), false);
  assert.equal(
    JSON.stringify(sanitisePrivacyExport({ note }).value).includes('hunter2secret'),
    false,
  );
  assert.equal(investigationText(note, 2000, true), null);
  // Ordinary predicates are not values and stay readable.
  assert.equal(
    redactAuditMetadata({ note: 'password is required, otp is expired' }).note,
    'password is required, otp is expired',
  );
  assert.notEqual(investigationText('posting says password is required', 2000, true), null);
  // Bare credential-material keys redact; author/authority/hashtag do not.
  assert.deepEqual(
    redactAuditMetadata({
      auth: 'a',
      authCode: 'b',
      jwt: 'c',
      salt: 'd',
      hash: 'e',
      contentHash: 'f',
      authorId: 'u1',
      authority: 'team',
      hashtag: 'hi',
      authEnabled: true,
    }),
    {
      auth: auditRedacted,
      authCode: auditRedacted,
      jwt: auditRedacted,
      salt: auditRedacted,
      hash: auditRedacted,
      contentHash: auditRedacted,
      authorId: 'u1',
      authority: 'team',
      hashtag: 'hi',
      authEnabled: true,
    },
  );
  const exported = sanitisePrivacyExport({ auth: 'a', jwt: 'b', salt: 'c', hash: 'd', author: 'x' })
    .value as Record<string, unknown>;
  assert.deepEqual(exported, {
    auth: auditRedacted,
    jwt: auditRedacted,
    salt: auditRedacted,
    hash: auditRedacted,
    author: 'x',
  });
});
