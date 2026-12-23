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
  const rows = new Map<string, OfferRow>();
  const queries: string[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    queries.push(sql);
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (sql.includes('FROM saved_leads')) {
      const owned = params[0] === ownerId && params[1] === leadId;
      return { rows: owned ? [{ '?column?': 1 }] : [], rowCount: owned ? 1 : 0 };
    }
    if (sql.includes('INSERT INTO offers')) {
      const row: OfferRow = {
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
      rows.set(row.id, row);
      return { rows: [row], rowCount: 1 };
    }
    if (sql.includes('UPDATE offers')) {
      const row = rows.get(params[1] as string);
      if (!row) return { rows: [], rowCount: 0 };
      if (params[5]) row.leadId = params[6] as string | null;
      if (params[7]) row.decisionStatus = params[7] as string;
      if (params[8]) row.decisionDeadline = params[9] as string | null;
      if (params[10] !== null) row.negotiationNote = params[10] as string;
      return { rows: [row], rowCount: 1 };
    }
    if (sql.includes('FROM offers')) {
      const found = params.length >= 2 ? rows.get(params[1] as string) : undefined;
      const selected = params.length >= 2 ? (found ? [found] : []) : [...rows.values()];
      return { rows: selected, rowCount: selected.length };
    }
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: {
      query,
      connect: async () => ({ query, release: () => undefined }),
    },
  } as unknown as Database;
  return { database, queries };
}

async function authedApp() {
  const { database, queries } = offersDatabase();
  const app = await createApp(database, origin, async () => true);
  const session = await app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { cookie: sessionCookie },
  });
  const headers = { cookie: sessionCookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, headers, queries };
}

test('offer create stores decision tracking and refuses a lead the candidate does not own', async () => {
  const { app, headers, queries } = await authedApp();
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
    // Cap count+insert serialise per owner (parallel bursts cannot pass 20):
    // the advisory lock is taken before the insert, inside one transaction.
    const lockAt = queries.findIndex((sql) => sql.includes('pg_advisory_xact_lock'));
    const insertAt = queries.findIndex((sql) => sql.includes('INSERT INTO offers'));
    assert.ok(lockAt >= 0 && insertAt > lockAt, 'advisory lock precedes offer insert');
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

test('offer compare converts cross-currency only with explicit dated FX (15.02)', async () => {
  const { app, headers } = await authedApp();
  try {
    const create = async (label: string, currency: string, baseSalary: number) => {
      const response = await app.inject({
        method: 'POST',
        url: '/api/offers',
        headers,
        payload: { label, currency, components: { baseSalary } },
      });
      assert.equal(response.statusCode, 201);
      return response.json().id as string;
    };
    const inr = await create('Example INR', 'INR', 900_000);
    const usd = await create('Example USD', 'USD', 10_000);
    const inrTwo = await create('Example INR Two', 'INR', 1_100_000);
    const compare = (query: string) =>
      app.inject({ method: 'GET', url: `/api/offers/compare?${query}`, headers });

    // No FX: cross-currency stays refused, never an invented rate.
    assert.equal((await compare(`a=${inr}&b=${usd}`)).statusCode, 422);

    // Valid explicit FX: 1 USD = 80 INR, so B converts to 800,000 INR and
    // the original USD offer is preserved untouched in the response.
    const converted = await compare(
      `a=${inr}&b=${usd}&fxRate=80&fxDate=2026-12-01&fxSource=Candidate%20note`,
    );
    assert.equal(converted.statusCode, 200);
    const body = converted.json();
    assert.equal(body.b.currency, 'USD');
    assert.equal(body.b.breakdown.totalCtc, 10_000);
    assert.equal(body.comparison.b.currency, 'INR');
    assert.equal(body.comparison.b.totalCtc, 800_000);
    assert.equal(body.comparison.ctcDelta, -100_000);
    assert.deepEqual(body.conversion, {
      fromCurrency: 'USD',
      toCurrency: 'INR',
      rate: 80,
      date: '2026-12-01',
      source: 'Candidate note',
      suppliedBy: 'candidate',
    });

    // Same currency without FX still compares, with no conversion.
    const same = await compare(`a=${inr}&b=${inrTwo}`);
    assert.equal(same.statusCode, 200);
    assert.equal(same.json().conversion, null);

    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    for (const query of [
      `a=${inr}&b=${usd}&fxRate=80`,
      `a=${inr}&b=${usd}&fxRate=80&fxDate=2026-12-01`,
      `a=${inr}&b=${usd}&fxRate=0&fxDate=2026-12-01&fxSource=Note`,
      `a=${inr}&b=${usd}&fxRate=-80&fxDate=2026-12-01&fxSource=Note`,
      `a=${inr}&b=${usd}&fxRate=80&fxDate=${tomorrow}&fxSource=Note`,
      // Same currency plus FX is a needless conversion: refused, not ignored.
      `a=${inr}&b=${inrTwo}&fxRate=80&fxDate=2026-12-01&fxSource=Note`,
    ]) {
      assert.equal((await compare(query)).statusCode, 400, query);
    }
  } finally {
    await app.close();
  }
});
