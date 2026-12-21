import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountRoles,
  auditRedacted,
  buildAuditEntry,
  can,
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
  redactAuditMetadata,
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
