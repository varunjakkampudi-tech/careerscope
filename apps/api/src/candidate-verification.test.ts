import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Candidate verification (16.05) routes, proven against a fake pool.
 * Claims-only: the attestation and its review state exist, identity
 * documents do not, and `verified_claim` is a reviewed claim only.
 * The role is mutated between requests to prove RBAC re-reads it.
 */

const origin = 'http://localhost:5280';
const cookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const unknownId = '33333333-3333-4333-8333-333333333333';
const adminId = '44444444-4444-4444-8444-444444444444';

type ClaimRow = {
  ownerId: string;
  status: string;
  statement: string;
  confirmsOwnProfile: boolean;
  confirmsAccurate: boolean;
  submittedAt: Date | null;
  decidedAt: Date | null;
  updatedAt: Date;
};

function fakeDatabase() {
  const state = {
    role: 'candidate',
    actorId: ownerId,
    claims: new Map<string, ClaimRow>(),
    audit: [] as Array<{ action: string; metadata: string }>,
  };
  const view = (row: ClaimRow) => {
    const { ownerId: _ownerId, ...rest } = row;
    return rest;
  };
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: state.actorId }], rowCount: 1 };
    if (sql.includes('SELECT role FROM users WHERE id'))
      return { rows: [{ role: state.role }], rowCount: 1 };
    if (sql.includes('FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql.trim())) return { rows: [], rowCount: 0 };
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audit.push({ action: params[3] as string, metadata: params[6] as string });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO candidate_verifications')) {
      const row: ClaimRow = {
        ownerId: params[0] as string,
        status: 'pending',
        statement: params[1] as string,
        confirmsOwnProfile: true,
        confirmsAccurate: true,
        submittedAt: new Date('2026-12-21T00:00:00Z'),
        decidedAt: null,
        updatedAt: new Date('2026-12-21T00:00:00Z'),
      };
      state.claims.set(row.ownerId, row);
      return { rows: [view(row)], rowCount: 1 };
    }
    if (sql.includes("SET status = 'withdrawn'")) {
      const row = state.claims.get(params[0] as string)!;
      row.status = 'withdrawn';
      row.statement = '';
      row.confirmsOwnProfile = false;
      row.confirmsAccurate = false;
      row.submittedAt = null;
      row.decidedAt = null;
      return { rows: [view(row)], rowCount: 1 };
    }
    if (sql.includes('UPDATE candidate_verifications')) {
      const row = state.claims.get(params[0] as string)!;
      row.status = params[1] as string;
      row.decidedAt = new Date('2026-12-21T01:00:00Z');
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('SELECT status FROM candidate_verifications')) {
      const row = state.claims.get(params[0] as string);
      return { rows: row ? [{ status: row.status }] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes('owner_id AS "ownerId"') && sql.includes('candidate_verifications')) {
      const rows = [...state.claims.values()]
        .filter((row) => params[0] === null || row.status === params[0])
        .map((row) => ({ ownerId: row.ownerId, ...view(row) }));
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM candidate_verifications')) {
      const row = state.claims.get(params[0] as string);
      return { rows: row ? [view(row)] : [], rowCount: row ? 1 : 0 };
    }
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: {
      query,
      connect: async () => ({ query, release: () => undefined }),
    },
  } as unknown as Database;
  return { database, state };
}

async function authedApp() {
  const { database, state } = fakeDatabase();
  const app = await createApp(database, origin, async () => true);
  const session = await app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { cookie },
  });
  const headers = { cookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, headers, state };
}

const attestation = {
  confirmsOwnProfile: true,
  confirmsAccurate: true,
  statement: 'These are my own profile details.',
};

test('submit, admin review to verified_claim, suspend; resubmission cannot clear suspension', async () => {
  const { app, headers, state } = await authedApp();
  try {
    const empty = await app.inject({
      method: 'GET',
      url: '/api/account/verification',
      headers: { cookie },
    });
    assert.equal(empty.statusCode, 200);
    assert.equal(empty.json().verification.status, 'none');

    // Both confirmations are required, and identity-document fields are refused.
    for (const payload of [
      { confirmsOwnProfile: true, confirmsAccurate: false },
      { ...attestation, documentNumber: 'should-never-be-stored' },
      { ...attestation, statement: 'a'.repeat(501) },
    ]) {
      const refused = await app.inject({
        method: 'POST',
        url: '/api/account/verification',
        headers,
        payload,
      });
      assert.equal(refused.statusCode, 400);
    }

    const submitted = await app.inject({
      method: 'POST',
      url: '/api/account/verification',
      headers,
      payload: attestation,
    });
    assert.equal(submitted.statusCode, 201);
    assert.equal(submitted.json().verification.status, 'pending');

    const again = await app.inject({
      method: 'POST',
      url: '/api/account/verification',
      headers,
      payload: attestation,
    });
    assert.equal(again.statusCode, 409);

    // A candidate (and a moderator) cannot read or decide the queue.
    for (const role of ['candidate', 'moderator']) {
      state.role = role;
      const queue = await app.inject({
        method: 'GET',
        url: '/api/admin/candidates?status=pending',
        headers: { cookie },
      });
      assert.equal(queue.statusCode, 403, role);
      const decide = await app.inject({
        method: 'POST',
        url: `/api/admin/candidates/${ownerId}/verification`,
        headers,
        payload: { decision: 'verified_claim' },
      });
      assert.equal(decide.statusCode, 403, role);
    }

    // Separation of duties: the claimant, now an admin, cannot decide the
    // claim they submitted; another administrator must review it.
    state.role = 'admin';
    const ownDecision = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${ownerId}/verification`,
      headers,
      payload: { decision: 'verified_claim' },
    });
    assert.equal(ownDecision.statusCode, 403);
    assert.equal(state.claims.get(ownerId)?.status, 'pending');
    assert.deepEqual(
      state.audit.map((entry) => entry.action),
      ['candidate.verification.request'],
    );

    state.actorId = adminId;
    const queue = await app.inject({
      method: 'GET',
      url: '/api/admin/candidates?status=pending',
      headers: { cookie },
    });
    assert.equal(queue.statusCode, 200);
    assert.equal(queue.json().candidates.length, 1);
    assert.equal(queue.json().candidates[0].statement, attestation.statement);
    assert.equal('email' in queue.json().candidates[0], false);

    const decided = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${ownerId}/verification`,
      headers,
      payload: { decision: 'verified_claim' },
    });
    assert.equal(decided.statusCode, 200);
    assert.deepEqual(decided.json(), { ownerId, status: 'verified_claim' });

    const illegal = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${ownerId}/verification`,
      headers,
      payload: { decision: 'rejected' },
    });
    assert.equal(illegal.statusCode, 409);

    const suspended = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${ownerId}/verification`,
      headers,
      payload: { decision: 'suspended' },
    });
    assert.equal(suspended.statusCode, 200);

    state.actorId = ownerId;
    state.role = 'candidate';
    const resubmit = await app.inject({
      method: 'POST',
      url: '/api/account/verification',
      headers,
      payload: attestation,
    });
    assert.equal(resubmit.statusCode, 409);
    const withdraw = await app.inject({
      method: 'POST',
      url: '/api/account/verification/withdraw',
      headers,
      payload: {},
    });
    assert.equal(withdraw.statusCode, 409);

    // Only an administrator can reinstate a suspended claim to pending
    // review; reinstatement is not a reviewed claim. The claimant-admin
    // cannot reinstate their own claim either.
    state.role = 'admin';
    const ownReinstate = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${ownerId}/verification`,
      headers,
      payload: { decision: 'pending' },
    });
    assert.equal(ownReinstate.statusCode, 403);
    state.actorId = adminId;
    const reinstated = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${ownerId}/verification`,
      headers,
      payload: { decision: 'pending' },
    });
    assert.equal(reinstated.statusCode, 200);
    assert.equal(reinstated.json().status, 'pending');
    const reinstateAgain = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${ownerId}/verification`,
      headers,
      payload: { decision: 'pending' },
    });
    assert.equal(reinstateAgain.statusCode, 409);

    assert.deepEqual(
      state.audit.map((entry) => entry.action),
      [
        'candidate.verification.request',
        'candidate.verification.decision',
        'candidate.verification.decision',
        'candidate.verification.decision',
      ],
    );
    // Audit metadata carries state only, never the statement.
    assert.equal(
      state.audit.some((entry) => entry.metadata.includes(attestation.statement)),
      false,
    );
  } finally {
    await app.close();
  }
});

test('rejection allows re-submit; withdrawal clears the attestation and allows re-submit', async () => {
  const { app, headers, state } = await authedApp();
  try {
    const missingWithdraw = await app.inject({
      method: 'POST',
      url: '/api/account/verification/withdraw',
      headers,
      payload: {},
    });
    assert.equal(missingWithdraw.statusCode, 404);

    await app.inject({
      method: 'POST',
      url: '/api/account/verification',
      headers,
      payload: attestation,
    });
    state.actorId = adminId;
    state.role = 'admin';
    const unknown = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${unknownId}/verification`,
      headers,
      payload: { decision: 'rejected' },
    });
    assert.equal(unknown.statusCode, 404);
    const rejected = await app.inject({
      method: 'POST',
      url: `/api/admin/candidates/${ownerId}/verification`,
      headers,
      payload: { decision: 'rejected' },
    });
    assert.equal(rejected.statusCode, 200);

    state.actorId = ownerId;
    state.role = 'candidate';
    const resubmitted = await app.inject({
      method: 'POST',
      url: '/api/account/verification',
      headers,
      payload: { confirmsOwnProfile: true, confirmsAccurate: true },
    });
    assert.equal(resubmitted.statusCode, 200);
    assert.equal(resubmitted.json().verification.status, 'pending');
    assert.equal(resubmitted.json().verification.statement, '');

    const withdrawn = await app.inject({
      method: 'POST',
      url: '/api/account/verification/withdraw',
      headers,
      payload: {},
    });
    assert.equal(withdrawn.statusCode, 200);
    assert.equal(withdrawn.json().verification.status, 'withdrawn');
    assert.equal(withdrawn.json().verification.confirmsOwnProfile, false);
    assert.equal(withdrawn.json().verification.submittedAt, null);

    const withdrawnAgain = await app.inject({
      method: 'POST',
      url: '/api/account/verification/withdraw',
      headers,
      payload: {},
    });
    assert.equal(withdrawnAgain.statusCode, 409);

    const afterWithdraw = await app.inject({
      method: 'POST',
      url: '/api/account/verification',
      headers,
      payload: attestation,
    });
    assert.equal(afterWithdraw.statusCode, 200);
    assert.equal(afterWithdraw.json().verification.status, 'pending');
  } finally {
    await app.close();
  }
});

test('DSAR export includes the own attestation without the decider reference', async () => {
  const { app, headers } = await authedApp();
  try {
    await app.inject({
      method: 'POST',
      url: '/api/account/verification',
      headers,
      payload: attestation,
    });
    const exported = await app.inject({
      method: 'GET',
      url: '/api/account/privacy-export',
      headers: { cookie },
    });
    assert.equal(exported.statusCode, 200);
    const bundle = exported.json();
    assert.equal(bundle.candidateVerification.status, 'pending');
    assert.equal(bundle.candidateVerification.statement, attestation.statement);
    assert.equal('decidedBy' in bundle.candidateVerification, false);
  } finally {
    await app.close();
  }
});
