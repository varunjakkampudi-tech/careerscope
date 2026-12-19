import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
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
    cases: new Map<string, CaseRow>(),
    privacy: [] as PrivacyRow[],
    audit: [] as Array<Record<string, unknown>>,
  };
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('token_hash = $1 AND access_expires_at'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('SELECT email, email_verified_at FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (sql.includes('SELECT role FROM users WHERE id'))
      return { rows: [{ role: state.role }], rowCount: 1 };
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
    if (sql.includes('SELECT status FROM moderation_cases')) {
      const row = state.cases.get(params[0] as string);
      return { rows: row ? [{ status: row.status }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes("SET status = 'appealed'")) {
      const row = state.cases.get(params[0] as string)!;
      row.status = 'appealed';
      row.appealReason = params[1];
      row.appealCount += 1;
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
      const rows = [...state.cases.values()].filter(
        (row) => params[0] === null || row.status === params[0],
      );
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

async function harness() {
  const { database, state } = fakeDatabase();
  const app = await createApp(database, origin, async () => true);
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
    assert.deepEqual(state.audit[1], {
      ...state.audit[1],
      actorId: ownerId,
      actorRole: 'moderator',
      action: 'moderation.decision',
      targetType: 'moderation_case',
      targetId: id,
      metadata: { decision: 'action', from: 'in_review', to: 'actioned' },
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

    state.role = 'moderator';
    for (const action of ['start_review', 'dismiss'] as const)
      await app.inject({
        method: 'POST',
        url: `/api/admin/moderation/${id}/decision`,
        headers,
        payload: { action },
      });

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
