import assert from 'node:assert/strict';
import test from 'node:test';
import { hashOtpEmail, type Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Stage 16 RBAC/moderation/audit/DSAR routes, proven against a fake pool that records every
 * write. The role lives in the fake `users` row and is mutated between requests, which also
 * proves the routes re-read it from the database instead of trusting the session.
 */

const origin = 'http://localhost:5280';
const cookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const caseId = '33333333-3333-4333-8333-333333333333';
const moderatorId = '44444444-4444-4444-8444-444444444444';

type CaseRow = {
  id: string;
  reporterId: string;
  status: string;
  appealCount: number;
  [key: string]: unknown;
};
type PrivacyRow = {
  id: string;
  ownerId: string;
  type: string;
  status: string;
  details: string;
  dueAt: Date;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  handledBy: string | null;
  resolutionNote: string | null;
};

function fakeDatabase() {
  const state = {
    role: 'candidate',
    actorId: ownerId,
    cases: new Map<string, CaseRow>(),
    privacy: [] as PrivacyRow[],
    audit: [] as Array<Record<string, unknown>>,
    targetRole: 'candidate',
    targetTotp: false,
    targetSuspended: false,
    deletedTables: [] as string[],
    profilePatch: null as unknown,
    outbox: [] as Array<Record<string, unknown>>,
    hidden: new Map<string, string>(),
    investigations: new Map<string, Record<string, unknown>>(),
    queries: [] as Array<{ sql: string; params: unknown[] }>,
    uploads: [] as Array<Record<string, unknown>>,
    uploadsNow: null as Array<Record<string, unknown>> | null,
    targetRoleTx: null as string | null,
    targetEmail: 'target@example.com',
    targetRecoveryEmail: null as string | null,
  };
  const query = async (sql: string, params: unknown[] = []) => {
    state.queries.push({ sql, params });
    if (sql.includes('GROUP BY')) {
      const rows = sql.includes('FROM users')
        ? [{ key: 'candidate', count: 3 }]
        : sql.includes('FROM saved_leads')
          ? [{ key: 'saved', count: 5 }]
          : sql.includes('FROM moderation_cases')
            ? [{ key: 'open', count: 1 }]
            : [{ key: 'received', count: 2 }];
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: state.actorId }], rowCount: 1 };
    if (sql.includes('SELECT email, email_verified_at FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (sql.includes('suspended_at IS NOT NULL AS suspended'))
      return {
        rows: [{ role: state.targetRole, suspended: state.targetSuspended }],
        rowCount: 1,
      };
    if (sql.includes('UPDATE users SET suspended_at')) {
      state.targetSuspended = params[1] as boolean;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('password_hash = NULL')) {
      state.targetRole = 'candidate';
      state.targetTotp = false;
      if (sql.includes('recovery_email = NULL')) state.targetRecoveryEmail = null;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE sessions SET revoked_at')) return { rows: [], rowCount: 2 };
    if (sql.includes('recovery_email AS "recoveryEmail"') && sql.includes('FOR UPDATE'))
      return {
        rows: [
          {
            role: state.targetRoleTx ?? state.targetRole,
            email: state.targetEmail,
            recoveryEmail: state.targetRecoveryEmail,
          },
        ],
        rowCount: 1,
      };
    if (sql.includes('FROM resume_uploads') && sql.includes('FOR UPDATE')) {
      const rows = state.uploadsNow ?? state.uploads;
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('SELECT 1 FROM search_runs'))
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    if (sql.includes('INSERT INTO outbox_events')) {
      state.outbox.push(JSON.parse(params[1] as string) as Record<string, unknown>);
      return { rows: [], rowCount: 1 };
    }
    if (
      sql.trimStart().startsWith('SELECT') &&
      sql.includes('FROM email_change_requests WHERE owner_id = $1') &&
      !sql.includes('current_verified_at')
    )
      return { rows: [], rowCount: 0 };
    if (sql.includes('SELECT role FROM users WHERE id = $1 FOR UPDATE'))
      return { rows: [{ role: state.targetRole }], rowCount: 1 };
    if (sql.includes('SELECT role FROM users WHERE id'))
      return {
        rows: [{ role: params[0] === state.actorId ? state.role : state.targetRole }],
        rowCount: 1,
      };
    if (sql.includes('totp_enabled_at IS NOT NULL'))
      return {
        rows: [{ role: state.targetRole, totpConfirmed: state.targetTotp }],
        rowCount: 1,
      };
    if (sql.includes('UPDATE users SET role')) {
      state.targetRole = params[1] as string;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'withdrawn'")) {
      const row = state.privacy.find(
        (entry) =>
          entry.id === params[0] &&
          entry.ownerId === params[1] &&
          ['received', 'in_progress'].includes(entry.status),
      );
      if (!row) return { rows: [], rowCount: 0 };
      row.status = 'withdrawn';
      row.resolvedAt = new Date();
      return { rows: [row], rowCount: 1 };
    }
    if (sql.includes('FROM users WHERE id = $1') && sql.includes('email_verified_at'))
      return {
        rows: [
          {
            id: ownerId,
            email: 'candidate@example.com',
            role: state.role,
            recoveryEmail: 'recovery@example.com',
          },
        ],
        rowCount: 1,
      };
    if (sql.includes('FROM resume_uploads WHERE owner_id = $1') && sql.includes('sha256')) {
      return { rows: state.uploads, rowCount: state.uploads.length };
    }
    if (
      sql.trimStart().startsWith('SELECT') &&
      (sql.includes('FROM candidate_profiles') ||
        sql.includes('FROM account_acceptances') ||
        sql.includes('FROM sessions') ||
        sql.includes('FROM email_change_requests') ||
        sql.includes('FROM profile_photos') ||
        sql.includes('FROM application_stages') ||
        sql.includes('FROM lead_history') ||
        sql.includes('FROM employer_application_acknowledgements') ||
        sql.includes('FROM job_feedback') ||
        sql.includes('FROM search_jobs') ||
        sql.includes('FROM run_events') ||
        sql.includes('FROM interview_round_documents') ||
        sql.includes('FROM resume_results') ||
        sql.includes('FROM resume_field_corrections') ||
        sql.includes('FROM resume_skill_corrections') ||
        sql.includes('FROM resume_version_groups') ||
        sql.includes('FROM job_sightings') ||
        sql.includes('FROM notification_events') ||
        sql.includes('FROM notification_deliveries') ||
        sql.includes('FROM support_cases') ||
        sql.includes('FROM candidate_consents') ||
        sql.includes('FROM referrer_profiles') ||
        sql.includes('FROM referral_requests') ||
        sql.includes('FROM recruiter_invitations') ||
        sql.includes('FROM employer_members') ||
        sql.includes('FROM employer_member_invitations') ||
        sql.includes('FROM ai_user_usage') ||
        sql.includes('FROM moderated_subjects') ||
        sql.includes('FROM content_entries') ||
        sql.includes('FROM employer_postings') ||
        sql.includes('FROM saved_leads') ||
        sql.includes('FROM search_runs') ||
        sql.includes('FROM resume_uploads') ||
        sql.includes('FROM resume_builder_documents') ||
        sql.includes('FROM notification_preferences') ||
        sql.includes('FROM saved_searches') ||
        sql.includes('FROM offers') ||
        sql.includes('FROM interview_rounds') ||
        sql.includes('FROM lead_status_proposals') ||
        sql.includes('FROM skill_study_plans') ||
        sql.includes('FROM network_contacts') ||
        sql.includes('FROM referral_messages') ||
        sql.includes('FROM recruiter_interview_schedules') ||
        sql.includes('FROM recruiter_messages') ||
        sql.includes('FROM candidate_verifications'))
    )
      return { rows: [], rowCount: 0 };
    if (sql.includes('UPDATE candidate_profiles')) {
      state.profilePatch = params.slice(1);
      return { rows: [], rowCount: 1 };
    }
    if (sql.startsWith('DELETE FROM ')) {
      state.deletedTables.push(sql.split(' ')[2]!);
      if (sql.includes('moderated_subjects')) {
        if (sql.includes("subject_type IN ('account', 'profile')")) {
          state.hidden.delete(`account:${params[0]}`);
          state.hidden.delete(`profile:${params[0]}`);
        } else state.hidden.delete(`${params[0]}:${params[1]}`);
      }
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('SELECT owner_id AS "ownerId", type, status FROM privacy_requests')) {
      const row = state.privacy.find((entry) => entry.id === params[0]);
      return {
        rows: row ? [{ ownerId: row.ownerId, type: row.type, status: row.status }] : [],
        rowCount: row ? 1 : 0,
      };
    }
    if (sql.includes("UPDATE privacy_requests SET details = ''")) {
      for (const row of state.privacy)
        if (row.ownerId === params[0]) {
          row.details = '';
          row.resolutionNote = null;
        }
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE privacy_requests') && sql.includes('handled_by')) {
      const row = state.privacy.find((entry) => entry.id === params[0])!;
      row.status = params[1] as string;
      row.handledBy = params[2] as string;
      if (params[3]) row.resolutionNote = params[3] as string;
      if (['completed', 'rejected'].includes(row.status)) row.resolvedAt = new Date();
      return { rows: [row], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO moderation_cases')) {
      const row: CaseRow = {
        id: params[0] as string,
        reporterId: params[1] as string,
        subjectType: params[2],
        subjectId: params[3],
        reason: params[4],
        details: params[5],
        status: 'open',
        assignedTo: null,
        decidedBy: null,
        decisionNote: null,
        decidedAt: null,
        appealReason: null,
        appealCount: 0,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      state.cases.set(row.id, row);
      return { rows: [{ id: row.id, status: row.status, createdAt: row.createdAt }], rowCount: 1 };
    }
    if (sql.includes('appeal_count AS "appealCount" FROM moderation_cases')) {
      const row = state.cases.get(params[0] as string);
      return {
        rows:
          row && row.reporterId === params[1]
            ? [{ status: row.status, appealCount: row.appealCount }]
            : [],
        rowCount: row && row.reporterId === params[1] ? 1 : 0,
      };
    }
    if (sql.includes('pg_advisory_xact_lock')) return { rows: [{}], rowCount: 1 };
    if (sql.includes("status = 'actioned'") && sql.includes('id <> $3')) {
      const rows = [...state.cases.values()]
        .filter(
          (row) =>
            row.subjectType === params[0] &&
            row.subjectId === params[1] &&
            row.id !== params[2] &&
            row.status === 'actioned',
        )
        .map((row) => ({ id: row.id, decidedBy: row.decidedBy ?? null }));
      return { rows: rows.slice(0, 1), rowCount: Math.min(rows.length, 1) };
    }
    if (
      sql.includes('subject_type AS "subjectType"') &&
      sql.includes('FROM moderation_cases WHERE id = $1')
    ) {
      const row = state.cases.get(params[0] as string);
      return {
        rows: row
          ? [
              {
                status: row.status,
                reporterId: row.reporterId,
                subjectType: row.subjectType,
                subjectId: row.subjectId,
              },
            ]
          : [],
        rowCount: row ? 1 : 0,
      };
    }
    if (sql.includes('INSERT INTO moderated_subjects')) {
      state.hidden.set(`${params[0]}:${params[1]}`, params[2] as string);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('DELETE FROM moderated_subjects')) {
      state.hidden.delete(`${params[0]}:${params[1]}`);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("SET status = 'appealed'")) {
      const row = state.cases.get(params[0] as string)!;
      row.status = 'appealed';
      row.appealReason = params[1];
      row.appealCount += 1;
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes("UPDATE moderation_cases SET details = ''")) {
      for (const row of state.cases.values())
        if (row.reporterId === params[0]) {
          row.details = '';
          row.appealReason = null;
          row.appealCount = 0;
        }
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE moderation_cases')) {
      const row = state.cases.get(params[0] as string)!;
      row.status = params[1] as string;
      row.assignedTo = params[2];
      if (params.length > 3) {
        row.decidedBy = params[2];
        row.decisionNote = params[3];
        row.decidedAt = new Date();
      }
      return { rows: [], rowCount: 1 };
    }
    // Fraud investigations (16.08): checked before the generic moderation
    // reads because the investigation columns embed an evidence subquery.
    if (sql.includes('reporter_id AS "reporterId" FROM moderation_cases')) {
      const row = state.cases.get(params[0] as string);
      return {
        rows: row ? [{ reporterId: row.reporterId }] : [],
        rowCount: row ? 1 : 0,
      };
    }
    if (sql.includes('JOIN moderation_cases mc') && sql.includes('WHERE inv.id = $1')) {
      const row = state.investigations.get(params[0] as string);
      const moderationCase = row ? state.cases.get(row.moderationCaseId as string) : undefined;
      return {
        rows: row
          ? [
              {
                status: row.status,
                moderationCaseId: row.moderationCaseId,
                reporterId: moderationCase?.reporterId,
                subjectType: moderationCase?.subjectType,
                subjectId: moderationCase?.subjectId,
              },
            ]
          : [],
        rowCount: row ? 1 : 0,
      };
    }
    if (sql.includes('FROM fraud_investigations') && sql.includes('moderation_case_id = $1')) {
      const rows = [...state.investigations.values()].filter(
        (row) =>
          row.moderationCaseId === params[0] &&
          ['open', 'in_progress'].includes(row.status as string),
      );
      return { rows: rows.map((row) => ({ id: row.id })), rowCount: rows.length };
    }
    if (sql.includes('INSERT INTO fraud_investigations')) {
      const row: Record<string, unknown> = {
        id: params[0],
        moderationCaseId: params[1],
        status: 'open',
        summary: params[2],
        openedBy: params[3],
        outcome: null,
        decisionNote: null,
        decidedBy: null,
        decidedAt: null,
        closedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        evidence: [] as Array<Record<string, unknown>>,
      };
      state.investigations.set(row.id as string, row);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('SELECT status FROM fraud_investigations')) {
      const row = state.investigations.get(params[0] as string);
      return { rows: row ? [{ status: row.status }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes('INSERT INTO fraud_investigation_evidence')) {
      const row = state.investigations.get(params[1] as string)!;
      (row.evidence as Array<Record<string, unknown>>).push({
        id: params[0],
        note: params[3],
        authorId: params[2],
        createdAt: new Date(),
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('count(*)::int AS count FROM fraud_investigation_evidence')) {
      const row = state.investigations.get(params[0] as string);
      const count = row ? (row.evidence as unknown[]).length : 0;
      return { rows: [{ count }], rowCount: 1 };
    }
    if (sql.includes('UPDATE fraud_investigations')) {
      const row = state.investigations.get(params[0] as string)!;
      if (sql.includes("status = 'decided'")) {
        row.status = 'decided';
        row.outcome = params[1];
        row.decisionNote = params[2];
        row.decidedBy = params[3];
        row.decidedAt = new Date();
        row.closedAt = null;
      } else if (sql.includes("status = 'closed'")) {
        row.status = 'closed';
        row.closedAt = new Date();
      } else if (sql.includes('outcome = NULL')) {
        row.status = 'in_progress';
        row.outcome = null;
        row.decisionNote = null;
        row.decidedBy = null;
        row.decidedAt = null;
        row.closedAt = null;
      } else if (sql.includes("status = 'in_progress'")) {
        row.status = 'in_progress';
      }
      row.updatedAt = new Date();
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM fraud_investigations inv')) {
      if (sql.includes('WHERE inv.id = $1')) {
        const row = state.investigations.get(params[0] as string);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }
      // Simulate the separation-of-duties list filter the SQL declares:
      // the reporter and an account/profile subject never list the
      // investigation (evidence notes stay internal).
      const rows = [...state.investigations.values()].filter((row) => {
        if (params[0] !== null && row.status !== params[0]) return false;
        if (!sql.includes('mc.reporter_id <> $3')) return true;
        const moderationCase = state.cases.get(row.moderationCaseId as string);
        if (!moderationCase) return false;
        if (moderationCase.reporterId === params[2]) return false;
        return !(
          (moderationCase.subjectType === 'account' || moderationCase.subjectType === 'profile') &&
          moderationCase.subjectId === params[2]
        );
      });
      return { rows: rows.slice(0, params[1] as number), rowCount: rows.length };
    }
    if (sql.includes('SELECT id FROM moderation_cases WHERE id = $1 FOR UPDATE')) {
      const row = state.cases.get(params[0] as string);
      return { rows: row ? [{ id: row.id }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audit.push({
        id: params[0],
        actorId: params[1],
        actorRole: params[2],
        action: params[3],
        targetType: params[4],
        targetId: params[5],
        metadata: JSON.parse(params[6] as string) as unknown,
        requestId: params[7],
        createdAt: new Date(),
        sequence: String(state.audit.length + 1),
      });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM moderation_cases')) {
      if (sql.includes('WHERE reporter_id = $1')) {
        const rows = [...state.cases.values()]
          .filter((row) => row.reporterId === params[0])
          .map((row) => {
            if (sql.includes('assigned_to')) return row;
            const { reporterId, assignedTo, decidedBy, decisionNote, ...own } = row;
            void reporterId;
            void assignedTo;
            void decidedBy;
            void decisionNote;
            return own;
          });
        return { rows, rowCount: rows.length };
      }
      const rows = [...state.cases.values()].filter((row) => {
        if (params[0] !== null && row.status !== params[0]) return false;
        // Simulate the separation-of-duties queue filter the SQL declares.
        if (!sql.includes('reporter_id <> $3')) return true;
        if (row.reporterId === params[2]) return false;
        return !(
          (row.subjectType === 'account' || row.subjectType === 'profile') &&
          row.subjectId === params[2]
        );
      });
      return { rows: rows.slice(0, params[1] as number), rowCount: rows.length };
    }
    if (sql.includes('INSERT INTO privacy_requests')) {
      const duplicate = state.privacy.some(
        (row) =>
          row.ownerId === params[1] &&
          row.type === params[2] &&
          ['received', 'in_progress'].includes(row.status),
      );
      if (duplicate) return { rows: [], rowCount: 0 };
      const row: PrivacyRow = {
        id: params[0] as string,
        ownerId: params[1] as string,
        type: params[2] as string,
        status: 'received',
        details: params[3] as string,
        dueAt: params[4] as Date,
        resolvedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        handledBy: null,
        resolutionNote: null,
      };
      state.privacy.push(row);
      return {
        rows: [
          {
            id: row.id,
            type: row.type,
            status: row.status,
            dueAt: row.dueAt,
            createdAt: row.createdAt,
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM privacy_requests') && sql.includes('WHERE owner_id = $1')) {
      const rows = state.privacy.filter((row) => row.ownerId === params[0]);
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM privacy_requests')) {
      const rows = state.privacy.filter((row) => params[0] === null || row.status === params[0]);
      return { rows: rows.slice(0, params[1] as number), rowCount: rows.length };
    }
    if (sql.includes('FROM audit_logs')) {
      const rows = state.audit.filter((row) => params[0] === null || row.action === params[0]);
      return { rows: [...rows].reverse().slice(0, params[1] as number), rowCount: rows.length };
    }
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql.trim())) return { rows: [], rowCount: 0 };
    throw new Error(`unexpected query: ${sql.slice(0, 80)}`);
  };
  const database = {
    pool: {
      query,
      connect: async () => ({ query, release: () => undefined }),
    },
  } as unknown as Database;
  return { database, state };
}

async function harness(options: Record<string, unknown> = {}) {
  const { database, state } = fakeDatabase();
  const app = await createApp(database, origin, async () => true, options as never);
  const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
  const csrf = session.json().csrf as string;
  const headers = { cookie, origin, 'x-csrf-token': csrf };
  return { app, state, headers };
}

const report = {
  subjectType: 'job',
  subjectId: 'job-123',
  reason: 'scam',
  details: 'Asks for a joining fee',
};

test('a candidate can report and open a privacy request but reaches no admin surface', async () => {
  const { app, state, headers } = await harness();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/moderation/reports',
      headers,
      payload: report,
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().status, 'open');
    assert.equal(state.cases.size, 1);

    for (const url of [
      '/api/admin/moderation',
      '/api/admin/audit',
      '/api/admin/privacy-requests',
    ]) {
      const response = await app.inject({ method: 'GET', url, headers: { cookie } });
      assert.equal(response.statusCode, 403, url);
    }
    const decision = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${caseId}/decision`,
      headers,
      payload: { action: 'dismiss' },
    });
    assert.equal(decision.statusCode, 403);

    const before = Date.now();
    const privacy = await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'erasure', details: 'Delete my account data' },
    });
    assert.equal(privacy.statusCode, 201);
    assert.equal(privacy.json().status, 'received');
    assert.equal(privacy.json().overdue, false);
    const dueMs = Date.parse(privacy.json().dueAt as string) - before;
    assert.ok(dueMs > 29.9 * 86400_000 && dueMs < 30.1 * 86400_000, `due in ${dueMs}ms`);

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'erasure' },
    });
    assert.equal(duplicate.statusCode, 409);

    const own = await app.inject({
      method: 'GET',
      url: '/api/account/privacy-requests',
      headers: { cookie },
    });
    assert.equal(own.statusCode, 200);
    assert.equal(own.json().items.length, 1);
    assert.equal(own.json().items[0].type, 'erasure');
  } finally {
    await app.close();
  }
});

test('a moderator works the queue and every decision writes an audit entry', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    const id = [...state.cases.keys()][0]!;
    // A moderator other than the reporter works the queue (separation of duties).
    state.actorId = moderatorId;
    state.role = 'moderator';

    const queue = await app.inject({
      method: 'GET',
      url: '/api/admin/moderation?status=open',
      headers: { cookie },
    });
    assert.equal(queue.statusCode, 200);
    assert.equal(queue.json().items.length, 1);
    assert.equal(queue.json().items[0].reason, 'scam');

    // Deciding before review is an illegal transition.
    const early = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/decision`,
      headers,
      payload: { action: 'action' },
    });
    assert.equal(early.statusCode, 409);

    for (const [action, status] of [
      ['start_review', 'in_review'],
      ['action', 'actioned'],
    ] as const) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/admin/moderation/${id}/decision`,
        headers,
        payload: { action, note: 'Verified against the source posting' },
      });
      assert.equal(response.statusCode, 200, action);
      assert.equal(response.json().status, status);
    }
    assert.equal(state.audit.length, 2);
    // Actioning hides the reported subject (16.07 hide/restore).
    assert.equal(state.hidden.size, 1);
    assert.deepEqual(state.audit[1], {
      ...state.audit[1],
      actorId: moderatorId,
      actorRole: 'moderator',
      action: 'moderation.decision',
      targetType: 'moderation_case',
      targetId: id,
      metadata: { decision: 'action', from: 'in_review', to: 'actioned', subjectHidden: true },
    });
    // The free-text decision note is on the case, never copied into audit metadata.
    assert.equal(JSON.stringify(state.audit).includes('Verified against'), false);

    // A moderator cannot read the audit log or the privacy queue.
    for (const url of ['/api/admin/audit', '/api/admin/privacy-requests']) {
      const response = await app.inject({ method: 'GET', url, headers: { cookie } });
      assert.equal(response.statusCode, 403, url);
    }
    // 'appeal' is not a moderator decision, and an unknown case is a plain 404.
    const appealAsDecision = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/decision`,
      headers,
      payload: { action: 'appeal' },
    });
    assert.equal(appealAsDecision.statusCode, 400);
    const missing = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${caseId}/decision`,
      headers,
      payload: { action: 'start_review' },
    });
    assert.equal(missing.statusCode, 404);
  } finally {
    await app.close();
  }
});

test('the reporter can appeal once; an admin reads audit and privacy queues', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'access' },
    });
    const id = [...state.cases.keys()][0]!;

    // Appealing an undecided case is refused.
    const earlyAppeal = await app.inject({
      method: 'POST',
      url: `/api/moderation/reports/${id}/appeal`,
      headers,
      payload: { reason: 'Please look again' },
    });
    assert.equal(earlyAppeal.statusCode, 409);

    state.actorId = moderatorId;
    state.role = 'moderator';
    for (const action of ['start_review', 'dismiss'] as const)
      await app.inject({
        method: 'POST',
        url: `/api/admin/moderation/${id}/decision`,
        headers,
        payload: { action },
      });

    state.actorId = ownerId;
    state.role = 'candidate';
    const appeal = await app.inject({
      method: 'POST',
      url: `/api/moderation/reports/${id}/appeal`,
      headers,
      payload: { reason: 'The fee request is in the posting text' },
    });
    assert.equal(appeal.statusCode, 200);
    assert.equal(appeal.json().status, 'appealed');
    assert.equal(state.audit.at(-1)?.action, 'moderation.appeal');

    state.actorId = moderatorId;
    state.role = 'moderator';
    for (const action of ['reopen', 'dismiss'] as const) {
      const response = await app.inject({
        method: 'POST',
        url: `/api/admin/moderation/${id}/decision`,
        headers,
        payload: { action },
      });
      assert.equal(response.statusCode, 200, action);
    }
    state.actorId = ownerId;
    state.role = 'candidate';
    const secondAppeal = await app.inject({
      method: 'POST',
      url: `/api/moderation/reports/${id}/appeal`,
      headers,
      payload: { reason: 'Appealing again' },
    });
    assert.equal(secondAppeal.statusCode, 409);
    // Another reporter's case is indistinguishable from an unknown id.
    const foreign = await app.inject({
      method: 'POST',
      url: `/api/moderation/reports/${caseId}/appeal`,
      headers,
      payload: { reason: 'Not mine' },
    });
    assert.equal(foreign.statusCode, 404);

    for (const role of ['admin', 'super_admin']) {
      state.role = role;
      const audit = await app.inject({
        method: 'GET',
        url: '/api/admin/audit',
        headers: { cookie },
      });
      assert.equal(audit.statusCode, 200, role);
      assert.ok(audit.json().items.length >= 5);
      assert.equal(audit.json().items[0].action, 'moderation.decision');
      const filtered = await app.inject({
        method: 'GET',
        url: '/api/admin/audit?action=moderation.appeal',
        headers: { cookie },
      });
      assert.equal(filtered.json().items.length, 1);
      const privacy = await app.inject({
        method: 'GET',
        url: '/api/admin/privacy-requests',
        headers: { cookie },
      });
      assert.equal(privacy.statusCode, 200, role);
      assert.equal(privacy.json().items[0].ownerId, ownerId);
      assert.equal(privacy.json().items[0].overdue, false);
    }
  } finally {
    await app.close();
  }
});

test('validation, anonymity and an unknown stored role all fail closed', async () => {
  const { app, state, headers } = await harness();
  try {
    const anonymous = await app.inject({ method: 'GET', url: '/api/admin/moderation' });
    assert.equal(anonymous.statusCode, 401);

    const badReason = await app.inject({
      method: 'POST',
      url: '/api/moderation/reports',
      headers,
      payload: { ...report, reason: 'annoying' },
    });
    assert.equal(badReason.statusCode, 400);
    const badPrivacyType = await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'portability' },
    });
    assert.equal(badPrivacyType.statusCode, 400);
    assert.equal(state.cases.size, 0);
    assert.equal(state.privacy.length, 0);

    // A role value the matrix does not know (for example a future recruiter role written
    // by mistake) grants nothing, not even the candidate surfaces.
    state.role = 'recruiter';
    const reportAttempt = await app.inject({
      method: 'POST',
      url: '/api/moderation/reports',
      headers,
      payload: report,
    });
    assert.equal(reportAttempt.statusCode, 403);
    const queue = await app.inject({
      method: 'GET',
      url: '/api/admin/moderation',
      headers: { cookie },
    });
    assert.equal(queue.statusCode, 403);
  } finally {
    await app.close();
  }
});

test('admin surface: me, own reports, role assignment guards and audit', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    const me = await app.inject({ method: 'GET', url: '/api/admin/me', headers: { cookie } });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().role, 'candidate');
    assert.deepEqual(me.json().permissions, [
      'moderation:report',
      'privacy:request',
      'verification:request',
    ]);
    const own = await app.inject({
      method: 'GET',
      url: '/api/moderation/reports',
      headers: { cookie },
    });
    assert.equal(own.statusCode, 200);
    assert.equal(own.json().items.length, 1);

    const targetId = '44444444-4444-4444-8444-444444444444';
    const asCandidate = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/role`,
      headers,
      payload: { role: 'moderator' },
    });
    assert.equal(asCandidate.statusCode, 403);
    state.role = 'super_admin';
    const self = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${ownerId}/role`,
      headers,
      payload: { role: 'candidate' },
    });
    assert.equal(self.statusCode, 409);
    const noTotp = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/role`,
      headers,
      payload: { role: 'moderator' },
    });
    assert.equal(noTotp.statusCode, 409);
    state.targetTotp = true;
    const assigned = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/role`,
      headers,
      payload: { role: 'moderator' },
    });
    assert.equal(assigned.statusCode, 200);
    assert.equal(state.targetRole, 'moderator');
    // Promotion revokes the target's live sessions (the fake reports two), so the next sign-in
    // must complete the authenticator step-up for the privileged role.
    assert.deepEqual(assigned.json(), { id: targetId, role: 'moderator', sessionsRevoked: 2 });
    assert.equal(state.audit.at(-1)?.action, 'roles.assign');
    assert.equal((state.audit.at(-1)?.metadata as { sessionsRevoked?: number }).sessionsRevoked, 2);
    const sessionRevokes = () =>
      state.queries.filter((query) => query.sql.includes('UPDATE sessions SET revoked_at')).length;
    const revokesAfterPromotion = sessionRevokes();
    const demoted = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/role`,
      headers,
      payload: { role: 'candidate' },
    });
    assert.equal(demoted.statusCode, 200);
    assert.deepEqual(demoted.json(), { id: targetId, role: 'candidate', sessionsRevoked: 0 });
    assert.equal(sessionRevokes(), revokesAfterPromotion, 'demotion revokes no sessions');
  } finally {
    await app.close();
  }
});

test('user management: suspend/reinstate and credential reset guards and audit', async () => {
  const otpSecret = Buffer.alloc(32, 7);
  const { app, state, headers } = await harness({
    emailOtp: { secret: otpSecret, provider: { send: async () => undefined } },
  });
  try {
    const targetId = '44444444-4444-4444-8444-444444444444';
    const asCandidate = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/suspend`,
      headers,
      payload: { suspended: true },
    });
    assert.equal(asCandidate.statusCode, 403);
    state.role = 'admin';
    const self = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${ownerId}/suspend`,
      headers,
      payload: { suspended: true },
    });
    assert.equal(self.statusCode, 409);
    const suspended = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/suspend`,
      headers,
      payload: { suspended: true },
    });
    assert.equal(suspended.statusCode, 200);
    assert.deepEqual(suspended.json(), { id: targetId, suspended: true, sessionsRevoked: 2 });
    assert.equal(state.targetSuspended, true);
    assert.equal(state.audit.at(-1)?.action, 'users.suspend');
    const reinstated = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/suspend`,
      headers,
      payload: { suspended: false },
    });
    assert.equal(reinstated.json().sessionsRevoked, 0);
    assert.equal(state.targetSuspended, false);
    // An admin cannot manage a privileged target; a super admin can, and the
    // reset demotes it back to candidate.
    state.targetRole = 'moderator';
    const peerReset = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/reset-credentials`,
      headers,
      payload: { confirm: true },
    });
    assert.equal(peerReset.statusCode, 403);
    state.role = 'super_admin';
    state.targetRecoveryEmail = 'target-recovery@example.com';
    const unconfirmed = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/reset-credentials`,
      headers,
      payload: { confirm: false },
    });
    assert.equal(unconfirmed.statusCode, 400);
    const reset = await app.inject({
      method: 'POST',
      url: `/api/admin/users/${targetId}/reset-credentials`,
      headers,
      payload: { confirm: true },
    });
    assert.equal(reset.statusCode, 200);
    assert.deepEqual(reset.json(), {
      id: targetId,
      role: 'candidate',
      sessionsRevoked: 2,
      recoveryEmailCleared: true,
      otpChallengesInvalidated: 1,
    });
    assert.equal(state.targetRole, 'candidate');
    // The recovery address is cleared and pending one-time-code challenges for both the sign-in
    // and the former recovery address are deleted in the same transaction.
    assert.equal(state.targetRecoveryEmail, null);
    const resetUpdate = state.queries.find((query) => query.sql.includes('password_hash = NULL'));
    assert.ok(resetUpdate?.sql.includes('recovery_email = NULL'));
    assert.ok(resetUpdate?.sql.includes('recovery_email_verified_at = NULL'));
    const challengeDelete = state.queries.find((query) =>
      query.sql.includes('DELETE FROM email_otp_challenges'),
    );
    assert.deepEqual(challengeDelete?.params[0], [
      hashOtpEmail('target@example.com', otpSecret),
      hashOtpEmail('target-recovery@example.com', otpSecret),
    ]);
    assert.ok(
      state.queries.some((query) => query.sql.includes('DELETE FROM email_change_requests')),
      'pending email change invalidated',
    );
    assert.equal(state.audit.at(-1)?.action, 'users.reset_credentials');
    const resetMetadata = state.audit.at(-1)?.metadata as {
      recoveryEmailCleared?: boolean;
      otpChallengesInvalidated?: number;
    };
    assert.equal(resetMetadata.recoveryEmailCleared, true);
    assert.equal(resetMetadata.otpChallengesInvalidated, 1);
  } finally {
    await app.close();
  }
});

test('DSAR execution: withdraw, instant export, rectification patch, erasure guards', async () => {
  const { app, state, headers } = await harness();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'rectification', details: 'Fix my location' },
    });
    const id = state.privacy[0]!.id;
    assert.equal(created.statusCode, 201);

    // Instant self-service export (18.15): no completed access request needed.
    const exported = await app.inject({
      method: 'GET',
      url: '/api/account/privacy-export',
      headers: { cookie },
    });
    assert.equal(exported.statusCode, 200);
    assert.equal(exported.json().account.email, 'candidate@example.com');
    assert.equal(JSON.stringify(exported.json()).includes('password'), true); // note only
    assert.equal('passwordHash' in exported.json().account, false);
    assert.deepEqual(exported.json().offers, []);
    assert.deepEqual(exported.json().interviewRounds, []);
    assert.deepEqual(exported.json().statusProposals, []);
    assert.deepEqual(exported.json().skillStudyPlans, []);
    assert.deepEqual(exported.json().networkContacts, []);
    assert.deepEqual(exported.json().referralMessagesSent, []);
    assert.deepEqual(exported.json().recruiterInterviewSchedules, []);
    assert.deepEqual(exported.json().recruiterMessagesSent, []);

    state.role = 'admin';
    const completeEarly = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'complete', profilePatch: { location: 'Hyderabad' } },
    });
    assert.equal(completeEarly.statusCode, 409);
    const started = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'start' },
    });
    assert.equal(started.statusCode, 200);
    const noPatch = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'complete' },
    });
    assert.equal(noPatch.statusCode, 409);
    const completed = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'complete', profilePatch: { location: 'Hyderabad' } },
    });
    assert.equal(completed.statusCode, 200);
    assert.equal(completed.json().status, 'completed');
    assert.deepEqual(state.profilePatch, [null, null, 'Hyderabad']);
    // Location rectification is matching-relevant: exactly one durable
    // recompute is enqueued in the same transaction.
    assert.equal(state.outbox.length, 1);
    assert.equal(state.outbox[0]?.type, 'search.recompute');
    assert.equal(state.outbox[0]?.ownerId, ownerId);
    assert.equal(state.audit.at(-1)?.action, 'privacy.decide');

    // Erasure of the acting admin's own account is refused; unconfirmed too.
    state.role = 'candidate';
    await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'erasure' },
    });
    const erasureId = state.privacy.at(-1)!.id;
    state.role = 'admin';
    await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${erasureId}/decision`,
      headers,
      payload: { action: 'start' },
    });
    const unconfirmed = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${erasureId}/decision`,
      headers,
      payload: { action: 'complete' },
    });
    assert.equal(unconfirmed.statusCode, 409);
    const ownErasure = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${erasureId}/decision`,
      headers,
      payload: { action: 'complete', confirmErasure: true },
    });
    assert.equal(ownErasure.statusCode, 409);
    assert.deepEqual(state.deletedTables, []);

    // Withdraw works for the owner on a fresh open request.
    state.role = 'candidate';
    const withdrawn = await app.inject({
      method: 'POST',
      url: `/api/account/privacy-requests/${erasureId}/withdraw`,
      headers,
      payload: {},
    });
    assert.equal(withdrawn.statusCode, 200);
    assert.equal(withdrawn.json().status, 'withdrawn');
  } finally {
    await app.close();
  }
});

test('fraud investigation workflow: RBAC, evidence gate, decision, audit (16.08)', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    const id = [...state.cases.keys()][0]!;

    // A candidate reaches no investigation surface.
    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'Deposit requests' },
    });
    assert.equal(forbidden.statusCode, 403);
    const forbiddenList = await app.inject({
      method: 'GET',
      url: '/api/admin/investigations',
      headers: { cookie },
    });
    assert.equal(forbiddenList.statusCode, 403);

    state.actorId = moderatorId;
    state.role = 'moderator';
    // Secret-shaped summary text is refused and stores nothing.
    const secret = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'token: abc123secret' },
    });
    assert.equal(secret.statusCode, 400);
    assert.equal(state.investigations.size, 0);

    const opened = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'Deposit requests reported by two candidates' },
    });
    assert.equal(opened.statusCode, 201);
    assert.equal(opened.json().status, 'open');
    assert.deepEqual(opened.json().evidence, []);
    const investigationId = opened.json().id as string;

    // One active investigation per case.
    const second = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'Another look' },
    });
    assert.equal(second.statusCode, 409);

    // Deciding before any evidence is refused.
    const earlyDecision = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/transition`,
      headers,
      payload: { action: 'decide', outcome: 'confirmed_fraud' },
    });
    assert.equal(earlyDecision.statusCode, 409);

    const evidence = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/evidence`,
      headers,
      payload: { note: 'Posting asks for a refundable deposit before interview' },
    });
    assert.equal(evidence.statusCode, 201);
    assert.equal(evidence.json().evidence.length, 1);

    const decided = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/transition`,
      headers,
      payload: { action: 'decide', outcome: 'confirmed_fraud', note: 'Pattern matches reports' },
    });
    assert.equal(decided.statusCode, 200);
    assert.equal(decided.json().status, 'decided');
    assert.equal(decided.json().outcome, 'confirmed_fraud');
    assert.ok(decided.json().decidedAt);

    // Evidence is closed once decided; closing then reopening clears the outcome.
    const lateEvidence = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/evidence`,
      headers,
      payload: { note: 'Late note' },
    });
    assert.equal(lateEvidence.statusCode, 409);
    const closed = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/transition`,
      headers,
      payload: { action: 'close' },
    });
    assert.equal(closed.json().status, 'closed');
    assert.ok(closed.json().closedAt);
    const reopened = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/transition`,
      headers,
      payload: { action: 'reopen' },
    });
    assert.equal(reopened.json().status, 'in_progress');
    assert.equal(reopened.json().outcome, null);

    // Every write was audited; free text never reached audit metadata.
    const investigationAudit = state.audit.filter(
      (entry) => entry.action === 'moderation.investigation',
    );
    assert.deepEqual(
      investigationAudit.map((entry) => (entry.metadata as { event: string }).event),
      ['opened', 'evidence_added', 'decide', 'close', 'reopen'],
    );
    assert.equal(JSON.stringify(state.audit).includes('refundable deposit'), false);
    assert.equal(JSON.stringify(state.audit).includes('Pattern matches'), false);
    // The investigation never decided or hid anything by itself.
    assert.equal(state.cases.get(id)?.status, 'open');
    assert.equal(state.hidden.size, 0);
  } finally {
    await app.close();
  }
});

test('separation of duties: a moderator cannot decide or investigate their own report', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    const id = [...state.cases.keys()][0]!;

    // The reporter, now holding the moderator role, still cannot work it.
    state.role = 'moderator';
    for (const action of ['start_review', 'dismiss'] as const) {
      const decision = await app.inject({
        method: 'POST',
        url: `/api/admin/moderation/${id}/decision`,
        headers,
        payload: { action },
      });
      assert.equal(decision.statusCode, 403, action);
    }
    const ownInvestigation = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'Looking into my own report' },
    });
    assert.equal(ownInvestigation.statusCode, 403);
    assert.equal(state.cases.get(id)?.status, 'open');
    assert.equal(state.investigations.size, 0);
    assert.equal(state.audit.length, 0);

    // Another moderator opens the investigation; the reporter still cannot
    // add evidence to it or decide it.
    state.actorId = moderatorId;
    const opened = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'Deposit requests reported by two candidates' },
    });
    assert.equal(opened.statusCode, 201);
    const investigationId = opened.json().id as string;

    state.actorId = ownerId;
    const ownEvidence = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/evidence`,
      headers,
      payload: { note: 'Evidence on my own report' },
    });
    assert.equal(ownEvidence.statusCode, 403);
    const ownTransition = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/transition`,
      headers,
      payload: { action: 'start' },
    });
    assert.equal(ownTransition.statusCode, 403);
    assert.equal(state.investigations.get(investigationId)?.status, 'open');
    assert.deepEqual(state.investigations.get(investigationId)?.evidence, []);

    // Reading is separation-of-duties too: the reporter's list hides the
    // investigation (and its evidence), the other moderator's shows it.
    const ownList = await app.inject({
      method: 'GET',
      url: '/api/admin/investigations',
      headers: { cookie },
    });
    assert.equal(ownList.statusCode, 200);
    assert.deepEqual(ownList.json().items, []);
    state.actorId = moderatorId;
    const otherList = await app.inject({
      method: 'GET',
      url: '/api/admin/investigations',
      headers: { cookie },
    });
    assert.equal(otherList.json().items.length, 1);
    assert.equal(otherList.json().items[0].id, investigationId);

    // The other moderator can do both.
    const evidence = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/evidence`,
      headers,
      payload: { note: 'Posting asks for a refundable deposit before interview' },
    });
    assert.equal(evidence.statusCode, 201);
  } finally {
    await app.close();
  }
});

test('separation of duties: a moderator cannot decide or investigate a case about themselves', async () => {
  const { app, state, headers } = await harness();
  try {
    // Someone else reports the moderator's own account.
    await app.inject({
      method: 'POST',
      url: '/api/moderation/reports',
      headers,
      payload: {
        subjectType: 'account',
        subjectId: moderatorId,
        reason: 'harassment',
        details: 'Abusive messages from this account',
      },
    });
    const id = [...state.cases.keys()][0]!;

    // The subject, holding the moderator role, cannot bury the case.
    state.actorId = moderatorId;
    state.role = 'moderator';
    for (const action of ['start_review', 'dismiss'] as const) {
      const decision = await app.inject({
        method: 'POST',
        url: `/api/admin/moderation/${id}/decision`,
        headers,
        payload: { action },
      });
      assert.equal(decision.statusCode, 403, action);
    }
    const ownInvestigation = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'Looking into the case about me' },
    });
    assert.equal(ownInvestigation.statusCode, 403);
    assert.equal(state.cases.get(id)?.status, 'open');
    assert.equal(state.investigations.size, 0);
    assert.equal(state.audit.length, 0);
  } finally {
    await app.close();
  }
});

test('dismissing one case never unhides a subject another case still actions', async () => {
  const { app, state, headers } = await harness();
  const decide = async (id: string, action: string) =>
    app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/decision`,
      headers,
      payload: { action },
    });
  try {
    // Three reports about the same subject.
    for (let index = 0; index < 3; index += 1)
      await app.inject({
        method: 'POST',
        url: '/api/moderation/reports',
        headers,
        payload: report,
      });
    const [first, second, third] = [...state.cases.keys()] as [string, string, string];

    state.actorId = moderatorId;
    state.role = 'moderator';
    for (const id of [first, second]) {
      assert.equal((await decide(id, 'start_review')).statusCode, 200);
      const actioned = await decide(id, 'action');
      assert.equal(actioned.json().subjectHidden, true);
    }
    assert.equal(state.hidden.get('job:job-123'), second);

    // Dismissing a case that never actioned the subject keeps it hidden
    // (the hide is re-pointed at the earliest remaining actioned case).
    assert.equal((await decide(third, 'start_review')).statusCode, 200);
    const dismissedThird = await decide(third, 'dismiss');
    assert.equal(dismissedThird.statusCode, 200);
    assert.equal(dismissedThird.json().subjectHidden, true);
    assert.equal(state.hidden.get('job:job-123'), first);

    // The reporter appeals the second case; on reopen and dismissal the
    // subject stays hidden under the first, still-actioned case.
    state.actorId = ownerId;
    state.role = 'candidate';
    const appeal = await app.inject({
      method: 'POST',
      url: `/api/moderation/reports/${second}/appeal`,
      headers,
      payload: { reason: 'Please look again' },
    });
    assert.equal(appeal.statusCode, 200);
    state.actorId = moderatorId;
    state.role = 'moderator';
    assert.equal((await decide(second, 'reopen')).statusCode, 200);
    const dismissedSecond = await decide(second, 'dismiss');
    assert.equal(dismissedSecond.statusCode, 200);
    assert.equal(dismissedSecond.json().subjectHidden, true);
    assert.equal(state.hidden.get('job:job-123'), first);
    assert.equal((state.audit.at(-1)?.metadata as { subjectHidden: boolean }).subjectHidden, true);

    // Only when the last actioned case is dismissed does the subject return.
    state.actorId = ownerId;
    state.role = 'candidate';
    await app.inject({
      method: 'POST',
      url: `/api/moderation/reports/${first}/appeal`,
      headers,
      payload: { reason: 'Please look again' },
    });
    state.actorId = moderatorId;
    state.role = 'moderator';
    assert.equal((await decide(first, 'reopen')).statusCode, 200);
    const dismissedFirst = await decide(first, 'dismiss');
    assert.equal(dismissedFirst.statusCode, 200);
    assert.equal(dismissedFirst.json().subjectHidden, false);
    assert.equal(state.hidden.size, 0);
  } finally {
    await app.close();
  }
});

const targetId = '99999999-9999-4999-8999-999999999999';
const erasureRow = (status = 'in_progress'): PrivacyRow => ({
  id: '88888888-8888-4888-8888-888888888888',
  ownerId: targetId,
  type: 'erasure',
  status,
  details: '',
  dueAt: new Date(Date.now() + 86_400_000),
  resolvedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  handledBy: null,
  resolutionNote: null,
});

test('DSAR export covers owner tables, excludes secrets/internal fields, flags caps', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    const seeded = [...state.cases.values()][0]!;
    seeded.assignedTo = targetId;
    seeded.decidedBy = targetId;
    seeded.decisionNote = 'internal note';
    seeded.details = 'Asks for a fee; my password: hunter2';
    state.queries.length = 0;
    const exported = await app.inject({
      method: 'GET',
      url: '/api/account/privacy-export',
      headers: { cookie },
    });
    assert.equal(exported.statusCode, 200);
    const bundle = exported.json();
    assert.equal(bundle.account.recoveryEmail, 'recovery@example.com');
    for (const section of [
      'accountAcceptances',
      'sessions',
      'applicationStages',
      'leadHistory',
      'employerApplicationAcknowledgements',
      'jobFeedback',
      'searchJobs',
      'runEvents',
      'interviewRoundDocuments',
      'resumeResults',
      'resumeFieldCorrections',
      'resumeSkillCorrections',
      'resumeVersionGroups',
      'jobSightings',
      'notificationEvents',
      'notificationDeliveries',
      'supportCases',
      'referralRequests',
      'recruiterInvitations',
      'employerMemberships',
      'employerMemberInvitations',
      'aiUsage',
      'moderatedSubjects',
      'authoredContent',
      'submittedPostings',
    ])
      assert.deepEqual(bundle[section], [], section);
    assert.equal(bundle.pendingEmailChange, null);
    assert.equal(bundle.profilePhoto, null);
    assert.equal(bundle.candidateConsent, null);
    assert.equal(bundle.referrerProfile, null);
    assert.deepEqual(bundle.completeness.possiblyTruncatedSections, []);
    // Own report facts only: no administrator identifiers or internal note.
    assert.equal(bundle.moderationReports.length, 1);
    for (const field of ['reporterId', 'assignedTo', 'decidedBy', 'decisionNote'])
      assert.equal(field in bundle.moderationReports[0], false, field);
    assert.equal(JSON.stringify(bundle).includes('internal note'), false);
    // Secret-shaped free text the owner typed is redacted in the bundle and
    // the sanitisation is stated, not silent.
    assert.equal(JSON.stringify(bundle).includes('hunter2'), false);
    assert.ok(bundle.completeness.sanitisation.redactedFields >= 1);
    assert.equal(typeof bundle.completeness.sanitisation.truncatedFields, 'number');
    assert.ok(
      bundle.completeness.excluded.some((entry: string) => entry.includes('resolution notes')),
    );
    // No export query selects secret/internal columns, and every data query
    // is scoped to the authenticated owner alone (foreign-owner safety).
    const forbidden = [
      'password_hash',
      'totp_secret',
      'token_hash',
      'parsed_text_encrypted',
      'current_digest',
      'new_digest',
      'email_hash',
      'SELECT *',
      'decision_note',
      'assigned_to',
      'decided_by',
      'bucket',
      'sha256',
      'object_version',
      'idempotency',
      'dedupe_key',
      'last_error',
      'opened_by',
      'invited_by',
      'hidden_by',
      'spent_micro',
    ];
    const dataQueries = state.queries.filter(
      (entry) => entry.sql.includes('FROM ') && !entry.sql.includes('access_expires_at'),
    );
    assert.ok(dataQueries.length >= 40);
    for (const entry of dataQueries) {
      for (const column of forbidden)
        assert.equal(entry.sql.includes(column), false, `${column} in ${entry.sql.slice(0, 60)}`);
      assert.deepEqual(entry.params, [ownerId], entry.sql.slice(0, 60));
    }
  } finally {
    await app.close();
  }
});

test('erasure deletes every owner table incl. outbox, then refuses a repeat', async () => {
  const { app, state, headers } = await harness();
  try {
    state.privacy.push({ ...erasureRow(), details: 'please delete everything' });
    state.role = 'admin';
    const id = state.privacy[0]!.id;
    const completed = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'complete', confirmErasure: true },
    });
    assert.equal(completed.statusCode, 200, completed.body);
    for (const table of [
      'notification_events',
      'notification_deliveries',
      'referral_messages',
      'recruiter_messages',
      'referral_requests',
      'recruiter_invitations',
      'lead_status_proposals',
      'application_stages',
      'resume_field_corrections',
      'resume_skill_corrections',
      'resume_version_groups',
      'resume_builder_documents',
      'profile_photos',
      'notification_preferences',
      'candidate_consents',
      'candidate_verifications',
      'referrer_profiles',
      'support_cases',
      'email_change_requests',
      'employer_members',
      'ai_user_usage',
      'moderated_subjects',
      'command_executions',
      'outbox_events',
      'users',
    ])
      assert.ok(state.deletedTables.includes(table), table);
    assert.equal(state.deletedTables.at(-1), 'users');
    // Proof survives, free text does not.
    assert.equal(state.privacy[0]!.status, 'completed');
    assert.equal(state.privacy[0]!.details, '');
    assert.equal(state.privacy[0]!.resolutionNote, null);
    const audit = state.audit.at(-1)!;
    assert.equal(audit.action, 'privacy.decide');
    assert.ok(((audit.metadata as { erasedRows: number }).erasedRows ?? 0) > 0);
    // Idempotent: completing again deletes nothing a second time.
    const before = [...state.deletedTables];
    const repeat = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'complete', confirmErasure: true },
    });
    assert.equal(repeat.statusCode, 409);
    assert.deepEqual(state.deletedTables, before);
  } finally {
    await app.close();
  }
});

test('erasure re-checks privilege and upload set under lock; in-flight upload is cancelled', async () => {
  const removed: string[] = [];
  const cancelled: string[] = [];
  const storage = {
    bucket: 'resumes',
    delete: async (object: { resumeId: string }) => {
      removed.push(object.resumeId);
    },
    cancelUpload: async (object: { resumeId: string }) => {
      cancelled.push(object.resumeId);
    },
  };
  const upload = (id: string, status: string, objectVersion: string | null) => ({
    id,
    bucket: 'resumes',
    sha256: 'a'.repeat(64),
    bytes: 10,
    contentType: 'application/pdf',
    objectVersion,
    status,
  });
  // A new upload appearing after the storage scan aborts erasure untouched.
  {
    const { app, state, headers } = await harness({ resumeStorage: storage });
    try {
      state.privacy.push(erasureRow());
      state.role = 'admin';
      state.uploads = [upload('u1', 'queued', 'v1')];
      state.uploadsNow = [upload('u1', 'queued', 'v1'), upload('u2', 'queued', 'v2')];
      const response = await app.inject({
        method: 'POST',
        url: `/api/admin/privacy-requests/${state.privacy[0]!.id}/decision`,
        headers,
        payload: { action: 'complete', confirmErasure: true },
      });
      assert.equal(response.statusCode, 409, response.body);
      assert.deepEqual(state.deletedTables, []);
      assert.deepEqual(removed, ['u1']);
    } finally {
      await app.close();
    }
  }
  // Promotion to a privileged role after the pre-check is refused in-tx.
  {
    const { app, state, headers } = await harness({ resumeStorage: storage });
    try {
      state.privacy.push(erasureRow());
      state.role = 'admin';
      state.targetRoleTx = 'admin';
      const response = await app.inject({
        method: 'POST',
        url: `/api/admin/privacy-requests/${state.privacy[0]!.id}/decision`,
        headers,
        payload: { action: 'complete', confirmErasure: true },
      });
      assert.equal(response.statusCode, 403, response.body);
      assert.deepEqual(state.deletedTables, []);
    } finally {
      await app.close();
    }
  }
  // An in-flight upload (no object version) is cancelled, not orphaned.
  {
    const { app, state, headers } = await harness({ resumeStorage: storage });
    try {
      state.privacy.push(erasureRow());
      state.role = 'admin';
      state.uploads = [upload('u3', 'uploading', null)];
      const response = await app.inject({
        method: 'POST',
        url: `/api/admin/privacy-requests/${state.privacy[0]!.id}/decision`,
        headers,
        payload: { action: 'complete', confirmErasure: true },
      });
      assert.equal(response.statusCode, 200, response.body);
      assert.deepEqual(cancelled, ['u3']);
      assert.ok(state.deletedTables.includes('users'));
    } finally {
      await app.close();
    }
  }
});

test('reopening an investigation cannot create a second active one on the case', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    const id = [...state.cases.keys()][0]!;
    state.actorId = moderatorId;
    state.role = 'moderator';
    const opened = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'First look' },
    });
    const firstId = opened.json().id as string;
    await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${firstId}/evidence`,
      headers,
      payload: { note: 'Deposit requested before interview' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${firstId}/transition`,
      headers,
      payload: { action: 'decide', outcome: 'inconclusive' },
    });
    // A fresh investigation opens while the first is decided...
    const second = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'Second look' },
    });
    assert.equal(second.statusCode, 201);
    // ...so reopening the first would leave two active: refused.
    const reopen = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${firstId}/transition`,
      headers,
      payload: { action: 'reopen' },
    });
    assert.equal(reopen.statusCode, 409);
    assert.equal(state.investigations.get(firstId)?.status, 'decided');
  } finally {
    await app.close();
  }
});

test('moderation queue reading is separation-of-duties; own list hides internal fields', async () => {
  const { app, state, headers } = await harness();
  try {
    // A workable case, a case about the moderator, and the moderator's own report.
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    await app.inject({
      method: 'POST',
      url: '/api/moderation/reports',
      headers,
      payload: { subjectType: 'account', subjectId: moderatorId, reason: 'harassment' },
    });
    state.actorId = moderatorId;
    state.role = 'moderator';
    await app.inject({
      method: 'POST',
      url: '/api/moderation/reports',
      headers,
      payload: { subjectType: 'job', subjectId: 'job-999', reason: 'spam' },
    });
    const queue = await app.inject({
      method: 'GET',
      url: '/api/admin/moderation',
      headers: { cookie },
    });
    assert.equal(queue.statusCode, 200);
    // Neither the case about the moderator (reporter identity/details) nor
    // their own report is readable from the queue.
    assert.deepEqual(
      queue.json().items.map((item: { subjectId: string }) => item.subjectId),
      ['job-123'],
    );

    // The reporter's own list carries their facts only, never the internal
    // assignment, decider or decision note (as in the DSAR export).
    const workable = [...state.cases.values()].find((row) => row.subjectId === 'job-123')!;
    workable.assignedTo = moderatorId;
    workable.decidedBy = moderatorId;
    workable.decisionNote = 'internal note';
    state.actorId = ownerId;
    state.role = 'candidate';
    const own = await app.inject({
      method: 'GET',
      url: '/api/moderation/reports',
      headers: { cookie },
    });
    assert.equal(own.statusCode, 200);
    assert.equal(own.json().items.length, 2);
    for (const field of ['reporterId', 'assignedTo', 'decidedBy', 'decisionNote'])
      assert.equal(field in own.json().items[0], false, field);
    assert.equal(JSON.stringify(own.json()).includes('internal note'), false);
  } finally {
    await app.close();
  }
});

test('privacy request creation serialises the one-open-request check', async () => {
  const { app, state, headers } = await harness();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'access' },
    });
    assert.equal(created.statusCode, 201);
    const lockIndex = state.queries.findIndex(
      (entry) =>
        entry.sql.includes('pg_advisory_xact_lock') &&
        String(entry.params[0]).startsWith('privacy-requests:'),
    );
    const insertIndex = state.queries.findIndex((entry) =>
      entry.sql.includes('INSERT INTO privacy_requests'),
    );
    assert.ok(lockIndex >= 0, 'advisory lock taken');
    assert.ok(lockIndex < insertIndex, 'lock precedes the insert');
  } finally {
    await app.close();
  }
});

test('investigation evidence is capped at the readable bound', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({ method: 'POST', url: '/api/moderation/reports', headers, payload: report });
    const id = [...state.cases.keys()][0]!;
    state.actorId = moderatorId;
    state.role = 'moderator';
    const opened = await app.inject({
      method: 'POST',
      url: `/api/admin/moderation/${id}/investigations`,
      headers,
      payload: { summary: 'Deposit requests' },
    });
    const investigationId = opened.json().id as string;
    const evidence = state.investigations.get(investigationId)?.evidence as unknown[];
    for (let index = 0; index < 50; index += 1)
      evidence.push({ id: `evidence-${index}`, note: 'note', authorId: moderatorId });
    const refused = await app.inject({
      method: 'POST',
      url: `/api/admin/investigations/${investigationId}/evidence`,
      headers,
      payload: { note: 'One note too many' },
    });
    assert.equal(refused.statusCode, 409);
    assert.equal(evidence.length, 50);
  } finally {
    await app.close();
  }
});

test('erasure scrubs the erased reporter text and profile hide', async () => {
  const { app, state, headers } = await harness();
  try {
    state.privacy.push(erasureRow());
    state.cases.set(caseId, {
      id: caseId,
      reporterId: targetId,
      subjectType: 'job',
      subjectId: 'job-123',
      reason: 'scam',
      details: 'my own words with personal detail',
      status: 'dismissed',
      appealReason: 'my appeal words',
      appealCount: 1,
    });
    state.hidden.set(`account:${targetId}`, caseId);
    state.hidden.set(`profile:${targetId}`, caseId);
    state.role = 'admin';
    const completed = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${state.privacy[0]!.id}/decision`,
      headers,
      payload: { action: 'complete', confirmErasure: true },
    });
    assert.equal(completed.statusCode, 200, completed.body);
    assert.equal(state.cases.get(caseId)?.details, '');
    assert.equal(state.cases.get(caseId)?.appealReason, null);
    assert.equal(state.hidden.size, 0);
  } finally {
    await app.close();
  }
});

test('unstorable text in moderation and privacy bodies is a 400, never a stored 500', async () => {
  const { app, state, headers } = await harness();
  try {
    // A NUL cannot live in a Postgres text column; the schema must refuse
    // it up front instead of failing the insert as a server fault.
    const nulReport = await app.inject({
      method: 'POST',
      url: '/api/moderation/reports',
      headers,
      payload: { ...report, details: 'fee\u0000demand' },
    });
    assert.equal(nulReport.statusCode, 400, nulReport.body);
    assert.equal(state.cases.size, 0);
    const nulPrivacy = await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'access', details: 'my\u0000data' },
    });
    assert.equal(nulPrivacy.statusCode, 400, nulPrivacy.body);
    assert.equal(state.privacy.length, 0);
    // A lone surrogate is equally unstorable.
    const surrogate = await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'access', details: 'my\ud800data' },
    });
    assert.equal(surrogate.statusCode, 400, surrogate.body);
    assert.equal(state.privacy.length, 0);
  } finally {
    await app.close();
  }
});

test('a privacy decision refuses fields that do not match the request type', async () => {
  const { app, state, headers } = await harness();
  try {
    await app.inject({
      method: 'POST',
      url: '/api/account/privacy-requests',
      headers,
      payload: { type: 'access' },
    });
    const id = state.privacy[0]!.id;
    state.role = 'admin';
    await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'start' },
    });
    // A profile patch on an access request must not be silently ignored
    // while the request completes as if the correction had been applied.
    const patched = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'complete', profilePatch: { location: 'Hyderabad' } },
    });
    assert.equal(patched.statusCode, 409, patched.body);
    assert.equal(state.privacy[0]!.status, 'in_progress');
    const confirmed = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'complete', confirmErasure: true },
    });
    assert.equal(confirmed.statusCode, 409, confirmed.body);
    assert.equal(state.privacy[0]!.status, 'in_progress');
    // The matching decision still completes.
    const completed = await app.inject({
      method: 'POST',
      url: `/api/admin/privacy-requests/${id}/decision`,
      headers,
      payload: { action: 'complete' },
    });
    assert.equal(completed.statusCode, 200, completed.body);
  } finally {
    await app.close();
  }
});

test('admin analytics CSV export is admin-only and aggregate-only', async () => {
  const { app, state } = await harness();
  try {
    const asCandidate = await app.inject({
      method: 'GET',
      url: '/api/admin/analytics/export',
      headers: { cookie },
    });
    assert.equal(asCandidate.statusCode, 403);
    state.role = 'admin';
    const exported = await app.inject({
      method: 'GET',
      url: '/api/admin/analytics/export',
      headers: { cookie },
    });
    assert.equal(exported.statusCode, 200);
    assert.match(exported.headers['content-type'] as string, /text\/csv/);
    assert.match(
      exported.headers['content-disposition'] as string,
      /careerscope-admin-analytics\.csv/,
    );
    assert.ok(exported.body.includes('"users","candidate","3"'));
    assert.ok(exported.body.includes('"leads","total","5"'));
    assert.ok(!exported.body.includes('@'), 'no email-shaped personal data in the export');
  } finally {
    await app.close();
  }
});
