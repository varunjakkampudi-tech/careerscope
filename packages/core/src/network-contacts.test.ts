import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from './database.js';
import {
  NetworkContactRepository,
  isDuplicateNetworkContact,
  networkContactCap,
  networkContactCreateSchema,
  networkContactFollowUpState,
  networkContactKey,
  networkContactPatchSchema,
  sortNetworkContacts,
  type StoredNetworkContact,
} from './network-contacts.js';

/**
 * Networking contacts (Batch 129): bounded candidate-entered records only —
 * no discovery, scraping or messaging fields exist — with owner scoping,
 * the per-owner cap and case-insensitive duplicate refusal proven against
 * a fake pool that records every statement.
 */

const ownerId = '11111111-1111-4111-8111-111111111111';

test('contact input is bounded, trimmed and strict', () => {
  const parsed = networkContactCreateSchema.parse({ name: '  Asha Rao  ' });
  assert.equal(parsed.name, 'Asha Rao');
  assert.equal(parsed.relationship, 'other');
  assert.equal(networkContactCreateSchema.safeParse({ name: '   ' }).success, false);
  assert.equal(networkContactCreateSchema.safeParse({ name: 'x'.repeat(161) }).success, false);
  assert.equal(
    networkContactCreateSchema.safeParse({ name: 'Asha', relationship: 'friend' }).success,
    false,
  );
  assert.equal(
    networkContactCreateSchema.safeParse({ name: 'Asha', email: 'not-an-email' }).success,
    false,
  );
  // Only https profile links; no scraping target or message body can be added.
  assert.equal(
    networkContactCreateSchema.safeParse({ name: 'Asha', profileUrl: 'http://example.test' })
      .success,
    false,
  );
  assert.equal(
    networkContactCreateSchema.safeParse({ name: 'Asha', message: 'hello' }).success,
    false,
  );
  assert.equal(
    networkContactCreateSchema.safeParse({ name: 'Asha', nextFollowUpOn: '2027-02-30' }).success,
    false,
  );
  assert.equal(networkContactPatchSchema.safeParse({}).success, false);
  assert.deepEqual(networkContactPatchSchema.parse({ nextFollowUpOn: null, note: null }), {
    nextFollowUpOn: null,
    note: null,
  });
});

test('duplicate detection is name+company, case-insensitive', () => {
  const existing = [
    { id: 'a', name: 'Asha Rao', company: 'Acme' },
    { id: 'b', name: 'Asha Rao', company: 'Globex' },
    { id: 'c', name: 'Ben Lee', company: null },
  ];
  assert.equal(networkContactKey(' Asha Rao ', 'ACME'), 'asha rao|acme');
  assert.equal(isDuplicateNetworkContact(existing, { name: 'asha rao', company: 'acme' }), true);
  assert.equal(
    isDuplicateNetworkContact(existing, { name: 'Asha Rao', company: 'Initech' }),
    false,
  );
  assert.equal(isDuplicateNetworkContact(existing, { name: 'Ben Lee' }), true);
  assert.equal(
    isDuplicateNetworkContact(existing, { name: 'Asha Rao', company: 'Acme' }, 'a'),
    false,
  );
});

test('follow-up state and ordering put overdue contacts first', () => {
  const today = '2026-12-22';
  assert.equal(networkContactFollowUpState({ nextFollowUpOn: '2026-12-21' }, today), 'overdue');
  assert.equal(networkContactFollowUpState({ nextFollowUpOn: today }, today), 'due');
  assert.equal(networkContactFollowUpState({ nextFollowUpOn: '2026-12-23' }, today), 'upcoming');
  assert.equal(networkContactFollowUpState({ nextFollowUpOn: null }, today), 'none');
  const sorted = sortNetworkContacts(
    [
      { name: 'No date', nextFollowUpOn: null },
      { name: 'Later', nextFollowUpOn: '2027-01-10' },
      { name: 'Overdue', nextFollowUpOn: '2026-12-01' },
      { name: 'Due', nextFollowUpOn: today },
    ],
    today,
  );
  assert.deepEqual(
    sorted.map((contact) => contact.name),
    ['Overdue', 'Due', 'Later', 'No date'],
  );
});

test('repository statements are owner-scoped with cap and conflict guard', async () => {
  const statements: { sql: string; params: unknown[] }[] = [];
  const row: StoredNetworkContact = {
    id: '33333333-3333-4333-8333-333333333333',
    name: 'Asha Rao',
    company: 'Acme',
    role: null,
    relationship: 'recruiter',
    email: null,
    profileUrl: null,
    lastContactedOn: null,
    nextFollowUpOn: '2026-12-29',
    note: null,
    createdAt: new Date('2026-12-22T00:00:00Z'),
    updatedAt: new Date('2026-12-22T00:00:00Z'),
  };
  const database = {
    pool: {
      query: async (sql: string, params: unknown[] = []) => {
        statements.push({ sql, params });
        if (sql.startsWith('INSERT') || sql.startsWith('UPDATE'))
          return { rows: [row], rowCount: 1 };
        if (sql.startsWith('DELETE')) return { rows: [], rowCount: 1 };
        return { rows: [row], rowCount: 1 };
      },
    },
  } as unknown as Database;
  const repository = new NetworkContactRepository(database);
  const created = await repository.create(
    ownerId,
    networkContactCreateSchema.parse({
      name: 'Asha Rao',
      company: 'Acme',
      relationship: 'recruiter',
      nextFollowUpOn: '2026-12-29',
    }),
  );
  assert.equal(created.outcome, 'created');
  assert.match(statements[0]!.sql, new RegExp(`< ${networkContactCap}`));
  assert.match(statements[0]!.sql, /ON CONFLICT \(owner_id, lower\(name\)/);
  assert.equal(statements[0]!.params[1], ownerId);
  await repository.list(ownerId);
  assert.match(statements[1]!.sql, /WHERE owner_id = \$1/);
  const updated = await repository.update(ownerId, row.id, { nextFollowUpOn: null });
  assert.notEqual(updated, 'duplicate');
  assert.match(statements[2]!.sql, /WHERE owner_id = \$1 AND id = \$2/);
  assert.equal(await repository.delete(ownerId, row.id), true);
  assert.match(statements[3]!.sql, /WHERE owner_id = \$1 AND id = \$2/);
});
