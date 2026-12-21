import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Consent registry (12.17): GET /api/account/consents aggregates only the
 * session owner's stored consent records, reports absent records honestly as
 * not_recorded, and refuses unauthenticated reads before any consent query.
 */

const origin = 'http://localhost:5280';
const cookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

function fakeDatabase(rows: {
  marketing?: unknown[];
  recruiter?: unknown[];
  profile?: unknown[];
  preferences?: unknown[];
}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const query = async (sql: string, params: unknown[] = []) => {
    queries.push({ sql, params });
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('SELECT role FROM users'))
      return { rows: [{ role: 'candidate' }], rowCount: 1 };
    if (sql.includes('SELECT email, email_verified_at FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (sql.includes('FROM account_acceptances'))
      return { rows: rows.marketing ?? [], rowCount: (rows.marketing ?? []).length };
    if (sql.includes('FROM candidate_consents'))
      return { rows: rows.recruiter ?? [], rowCount: (rows.recruiter ?? []).length };
    if (sql.includes('FROM candidate_profiles'))
      return { rows: rows.profile ?? [], rowCount: (rows.profile ?? []).length };
    if (sql.includes('FROM privacy_requests'))
      return params[1] === ownerId
        ? {
            rows: [
              {
                id: params[0],
                type: 'erasure',
                status: 'completed',
                details: 'private detail',
                dueAt: new Date('2027-01-20T00:00:00Z'),
                resolvedAt: new Date('2026-12-21T00:00:00Z'),
                createdAt: new Date('2026-12-20T00:00:00Z'),
                updatedAt: new Date('2026-12-21T00:00:00Z'),
              },
            ],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 };
    if (sql.includes('FROM notification_preferences'))
      return { rows: rows.preferences ?? [], rowCount: (rows.preferences ?? []).length };
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: { query, connect: async () => ({ query, release: () => undefined }) },
  } as unknown as Database;
  return { database, queries };
}

async function harness(rows: Parameters<typeof fakeDatabase>[0]) {
  const { database, queries } = fakeDatabase(rows);
  const app = await createApp(database, origin, async () => true, {});
  return { app, queries };
}

test('consent registry returns the owner stored states with revoke endpoints', async () => {
  const { app, queries } = await harness({
    marketing: [
      { accepted: true, version: 'marketing-v1', recordedAt: '2026-12-20T10:00:00.000Z' },
    ],
    recruiter: [],
    profile: [{ scheduledDiscoveryEnabled: true }],
    preferences: [
      {
        interviewInApp: true,
        interviewEmail: false,
        jobMatchInApp: false,
        jobMatchEmail: false,
        applicationInApp: true,
        applicationEmail: false,
        recruiterInApp: true,
        recruiterEmail: false,
        updatedAt: '2026-12-20T11:00:00.000Z',
      },
    ],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/account/consents',
      headers: { cookie },
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.deepEqual(
      body.consents.map((entry: { id: string; state: string }) => [entry.id, entry.state]),
      [
        ['marketing', 'granted'],
        ['recruiter_discoverability', 'not_recorded'],
        ['scheduled_discovery', 'granted'],
        ['notification_channels', 'granted'],
        ['mailbox_integration', 'not_available'],
      ],
    );
    assert.equal(body.consents[0].version, 'marketing-v1');
    assert.deepEqual(body.consents[0].revoke, {
      method: 'POST',
      path: '/api/account/marketing-consent',
      body: { optIn: false },
      available: true,
    });
    // Recruiter portal is off by default, so that revocation is unavailable.
    assert.equal(body.consents[1].revoke.available, false);
    assert.deepEqual(body.consents[3].channels, {
      interview: { inApp: true, email: false },
      jobMatch: { inApp: false, email: false },
      application: { inApp: true, email: false },
      recruiter: { inApp: true, email: false },
    });
    assert.equal(body.consents[4].revoke, null);
    assert.deepEqual(body.deletion, {
      method: 'POST',
      path: '/api/account/privacy-requests',
      body: { type: 'erasure' },
      available: true,
    });
    // Every consent query is scoped to the session owner and nothing else.
    const consentQueries = queries.filter(
      (entry) =>
        entry.sql.includes('account_acceptances') ||
        entry.sql.includes('candidate_consents') ||
        entry.sql.includes('candidate_profiles') ||
        entry.sql.includes('notification_preferences'),
    );
    assert.equal(consentQueries.length, 4);
    for (const entry of consentQueries) assert.deepEqual(entry.params, [ownerId]);
  } finally {
    await app.close();
  }
});

test('absent records are not_recorded and switched-off records are not_granted', async () => {
  const { app } = await harness({
    marketing: [
      { accepted: false, version: 'marketing-v1', recordedAt: '2026-12-20T10:00:00.000Z' },
    ],
    recruiter: [
      {
        discoverable: false,
        withdrawnAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T10:00:00.000Z',
      },
    ],
    profile: [],
    preferences: [],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/account/consents',
      headers: { cookie },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(
      response.json().consents.map((entry: { state: string }) => entry.state),
      ['not_granted', 'not_granted', 'not_recorded', 'not_recorded', 'not_available'],
    );
    for (const entry of response.json().consents.slice(0, 4))
      assert.equal(entry.revoke.available, false, entry.id);
  } finally {
    await app.close();
  }
});

test('unauthenticated consent registry read is refused before any consent query', async () => {
  const { app, queries } = await harness({});
  try {
    const response = await app.inject({ method: 'GET', url: '/api/account/consents' });
    assert.equal(response.statusCode, 401);
    assert.equal(
      queries.some(
        (entry) =>
          entry.sql.includes('account_acceptances') ||
          entry.sql.includes('candidate_consents') ||
          entry.sql.includes('candidate_profiles') ||
          entry.sql.includes('notification_preferences'),
      ),
      false,
    );
  } finally {
    await app.close();
  }
});

test('privacy request receipt carries evidence facts only, owner-scoped (12.17)', async () => {
  const { app } = await harness({});
  try {
    const id = '33333333-3333-4333-8333-333333333333';
    const response = await app.inject({
      method: 'GET',
      url: `/api/account/privacy-requests/${id}/receipt`,
      headers: { cookie },
    });
    assert.equal(response.statusCode, 200);
    assert.match(
      response.headers['content-disposition'] as string,
      /careerscope-privacy-receipt-.*\.json/,
    );
    const body = response.json();
    assert.equal(body.requestId, id);
    assert.equal(body.type, 'erasure');
    assert.equal(body.status, 'completed');
    assert.equal(body.overdue, false);
    assert.match(body.note, /retention wording/);
    assert.equal('details' in body, false);
  } finally {
    await app.close();
  }
});

test('consent receipt downloads the same registry as dated evidence (12.17)', async () => {
  const { app } = await harness({
    marketing: [
      { accepted: false, version: 'marketing-v1', recordedAt: '2026-12-20T10:00:00.000Z' },
    ],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/account/consents/receipt',
      headers: { cookie },
    });
    assert.equal(response.statusCode, 200);
    assert.match(
      String(response.headers['content-disposition']),
      /attachment; filename="careerscope-consent-receipt\.json"/,
    );
    const body = response.json();
    assert.equal(body.schemaVersion, 1);
    assert.ok(Number.isFinite(Date.parse(body.generatedAt)));
    assert.equal(body.consents.length, 5);
    assert.equal(body.consents[0].state, 'not_granted');
    assert.match(body.note, /not_recorded, never inferred/);
    assert.equal('email' in body, false);
  } finally {
    await app.close();
  }
});
