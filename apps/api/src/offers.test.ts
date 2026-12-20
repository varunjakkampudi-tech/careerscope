import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Offer decision tracking (9.11) routes, proven without a database: a fake
 * pool serves one live session, one owned saved lead and an in-memory offers
 * row, following resume-builder.test.ts. Decision fields are candidate
 * reported only; nothing is sent to an employer.
 */

const origin = 'http://localhost:5280';
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const leadId = '33333333-3333-4333-8333-333333333333';
const strangerLeadId = '44444444-4444-4444-8444-444444444444';

interface OfferRow {
  id: string;
  label: string;
  currency: string;
  components: { baseSalary: number };
  leadId: string | null;
  decisionStatus: string;
  decisionDeadline: string | null;
  negotiationNote: string;
  createdAt: Date;
  updatedAt: Date;
}

function offersDatabase() {
  let row: OfferRow | null = null;
  return {
    pool: {
      query: async (sql: string, params: unknown[] = []) => {
        if (sql.includes('access_expires_at > now()'))
          return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
        if (sql.includes('FROM users'))
          return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
        if (sql.includes('FROM saved_leads')) {
          const owned = params[0] === ownerId && params[1] === leadId;
          return { rows: owned ? [{ '?column?': 1 }] : [], rowCount: owned ? 1 : 0 };
        }
        if (sql.includes('INSERT INTO offers')) {
          row = {
            id: params[0] as string,
            label: params[2] as string,
            currency: params[3] as string,
            components: JSON.parse(params[4] as string) as { baseSalary: number },
            leadId: params[5] as string | null,
            decisionStatus: params[6] as string,
            decisionDeadline: params[7] as string | null,
            negotiationNote: params[8] as string,
            createdAt: new Date('2026-12-20T00:00:00Z'),
            updatedAt: new Date('2026-12-20T00:00:00Z'),
          };
          return { rows: [row], rowCount: 1 };
        }
        if (sql.includes('UPDATE offers')) {
          if (!row || params[1] !== row.id) return { rows: [], rowCount: 0 };
          if (params[5]) row.leadId = params[6] as string | null;
          if (params[7]) row.decisionStatus = params[7] as string;
          if (params[8]) row.decisionDeadline = params[9] as string | null;
          if (params[10] !== null) row.negotiationNote = params[10] as string;
          return { rows: [row], rowCount: 1 };
        }
        if (sql.includes('FROM offers')) return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
        return { rows: [], rowCount: 0 };
      },
    },
  } as unknown as Database;
}

async function authedApp() {
  const app = await createApp(offersDatabase(), origin, async () => true);
  const session = await app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { cookie: sessionCookie },
  });
  const headers = { cookie: sessionCookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, headers };
}

test('offer create stores decision tracking and refuses a lead the candidate does not own', async () => {
  const { app, headers } = await authedApp();
  try {
    const stranger = await app.inject({
      method: 'POST',
      url: '/api/offers',
      headers,
      payload: {
        label: 'Example Health',
        components: { baseSalary: 900_000 },
        leadId: strangerLeadId,
      },
    });
    assert.equal(stranger.statusCode, 404);

    const created = await app.inject({
      method: 'POST',
      url: '/api/offers',
      headers,
      payload: {
        label: 'Example Health',
        components: { baseSalary: 900_000 },
        leadId,
        decisionStatus: 'negotiating',
        decisionDeadline: '2027-01-15',
        negotiationNote: 'Asked about joining date',
      },
    });
    assert.equal(created.statusCode, 201);
    const body = created.json();
    assert.equal(body.leadId, leadId);
    assert.equal(body.decisionStatus, 'negotiating');
    assert.equal(body.decisionDeadline, '2027-01-15');
    assert.equal(body.negotiationNote, 'Asked about joining date');
    assert.ok(['open', 'due-soon', 'due-today', 'overdue'].includes(body.deadlineState));

    const invalid = await app.inject({
      method: 'POST',
      url: '/api/offers',
      headers,
      payload: {
        label: 'Example Health',
        components: { baseSalary: 900_000 },
        decisionDeadline: '2027-02-30',
      },
    });
    assert.equal(invalid.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('offer patch updates the decision and explicit null clears deadline and lead', async () => {
  const { app, headers } = await authedApp();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/offers',
      headers,
      payload: {
        label: 'Example Payments',
        components: { baseSalary: 1_100_000 },
        leadId,
        decisionDeadline: '2026-12-25',
      },
    });
    assert.equal(created.statusCode, 201);
    const id = created.json().id as string;

    const accepted = await app.inject({
      method: 'PATCH',
      url: `/api/offers/${id}`,
      headers,
      payload: { decisionStatus: 'accepted' },
    });
    assert.equal(accepted.statusCode, 200);
    assert.equal(accepted.json().decisionStatus, 'accepted');
    assert.equal(accepted.json().deadlineState, 'decided');
    assert.equal(accepted.json().leadId, leadId);

    const cleared = await app.inject({
      method: 'PATCH',
      url: `/api/offers/${id}`,
      headers,
      payload: { decisionDeadline: null, leadId: null },
    });
    assert.equal(cleared.statusCode, 200);
    assert.equal(cleared.json().decisionDeadline, null);
    assert.equal(cleared.json().leadId, null);
    assert.equal(cleared.json().deadlineState, 'none');
  } finally {
    await app.close();
  }
});
