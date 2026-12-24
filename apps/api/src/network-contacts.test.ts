import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Networking contacts (Batch 129) routes, proven without a database: a fake
 * pool serves one live session and in-memory contact rows. Contacts are the
 * candidate's own records only; no discovery or messaging field is accepted,
 * and a foreign contact is indistinguishable from a missing one.
 */

const origin = 'http://localhost:5280';
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

interface ContactRow {
  id: string;
  ownerId: string;
  name: string;
  company: string | null;
  role: string | null;
  relationship: string;
  email: string | null;
  profileUrl: string | null;
  lastContactedOn: string | null;
  nextFollowUpOn: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function contactsDatabase() {
  const rows: ContactRow[] = [];
  const publicRow = (row: ContactRow) => {
    const { ownerId: _ownerId, ...rest } = row;
    return rest;
  };
  return {
    pool: {
      query: async (sql: string, params: unknown[] = []) => {
        if (sql.includes('access_expires_at > now()'))
          return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
        if (sql.includes('FROM users'))
          return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
        if (sql.includes('INSERT INTO network_contacts')) {
          const duplicate = rows.some(
            (row) =>
              row.ownerId === params[1] &&
              row.name.toLowerCase() === String(params[2]).toLowerCase() &&
              (row.company ?? '').toLowerCase() === String(params[3] ?? '').toLowerCase(),
          );
          if (duplicate) return { rows: [], rowCount: 0 };
          const row: ContactRow = {
            id: params[0] as string,
            ownerId: params[1] as string,
            name: params[2] as string,
            company: params[3] as string | null,
            role: params[4] as string | null,
            relationship: params[5] as string,
            email: params[6] as string | null,
            profileUrl: params[7] as string | null,
            lastContactedOn: params[8] as string | null,
            nextFollowUpOn: params[9] as string | null,
            note: params[10] as string | null,
            createdAt: new Date('2026-12-22T00:00:00Z'),
            updatedAt: new Date('2026-12-22T00:00:00Z'),
          };
          rows.push(row);
          return { rows: [publicRow(row)], rowCount: 1 };
        }
        if (sql.includes('UPDATE network_contacts')) {
          const row = rows.find((entry) => entry.ownerId === params[0] && entry.id === params[1]);
          if (!row) return { rows: [], rowCount: 0 };
          if (params[2]) row.name = params[2] as string;
          if (params[3]) row.company = params[4] as string | null;
          if (params[5]) row.role = params[6] as string | null;
          if (params[7]) row.relationship = params[7] as string;
          if (params[8]) row.email = params[9] as string | null;
          if (params[10]) row.profileUrl = params[11] as string | null;
          if (params[12]) row.lastContactedOn = params[13] as string | null;
          if (params[14]) row.nextFollowUpOn = params[15] as string | null;
          if (params[16]) row.note = params[17] as string | null;
          return { rows: [publicRow(row)], rowCount: 1 };
        }
        if (sql.includes('DELETE FROM network_contacts')) {
          const index = rows.findIndex(
            (entry) => entry.ownerId === params[0] && entry.id === params[1],
          );
          if (index < 0) return { rows: [], rowCount: 0 };
          rows.splice(index, 1);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('SELECT 1 FROM network_contacts')) {
          const owned = rows.some((entry) => entry.ownerId === params[0] && entry.id === params[1]);
          return { rows: owned ? [{ '?column?': 1 }] : [], rowCount: owned ? 1 : 0 };
        }
        if (sql.includes('FROM network_contacts')) {
          const owned = rows.filter((entry) => entry.ownerId === params[0]);
          return { rows: owned.map(publicRow), rowCount: owned.length };
        }
        return { rows: [], rowCount: 0 };
      },
    },
  } as unknown as Database;
}

test('contact create, duplicate refusal, patch, clear and delete', async () => {
  const app = await createApp(contactsDatabase(), origin, async () => true);
  try {
    const session = await app.inject({
      method: 'GET',
      url: '/api/session',
      headers: { cookie: sessionCookie },
    });
    const headers = {
      cookie: sessionCookie,
      origin,
      'x-csrf-token': session.json().csrf as string,
    };
    const created = await app.inject({
      method: 'POST',
      url: '/api/network-contacts',
      headers,
      payload: {
        name: 'Asha Rao',
        company: 'Acme',
        relationship: 'recruiter',
        nextFollowUpOn: '2026-12-29',
        note: 'Spoke after the meetup',
      },
    });
    assert.equal(created.statusCode, 201);
    const body = created.json();
    assert.equal(body.name, 'Asha Rao');
    assert.equal(body.relationship, 'recruiter');
    assert.equal(body.nextFollowUpOn, '2026-12-29');

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/network-contacts',
      headers,
      payload: { name: 'asha rao', company: 'ACME' },
    });
    assert.equal(duplicate.statusCode, 409);

    // No message-sending or discovery field exists to smuggle in.
    const smuggled = await app.inject({
      method: 'POST',
      url: '/api/network-contacts',
      headers,
      payload: { name: 'Ben Lee', message: 'Please refer me' },
    });
    assert.equal(smuggled.statusCode, 400);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/network-contacts',
      headers: { cookie: sessionCookie },
    });
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.json().items.length, 1);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/network-contacts/${body.id}`,
      headers,
      payload: { lastContactedOn: '2026-12-22', nextFollowUpOn: null, note: null },
    });
    assert.equal(patched.statusCode, 200);
    assert.equal(patched.json().lastContactedOn, '2026-12-22');
    assert.equal(patched.json().nextFollowUpOn, null);
    assert.equal(patched.json().note, null);

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/network-contacts/99999999-9999-4999-8999-999999999999',
      headers,
      payload: { note: 'x' },
    });
    assert.equal(missing.statusCode, 404);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/network-contacts/${body.id}`,
      headers,
    });
    assert.equal(removed.statusCode, 204);
  } finally {
    await app.close();
  }
});
