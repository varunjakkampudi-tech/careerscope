import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from './database.js';
import {
  SkillStudyPlanRepository,
  isDuplicateSkillStudyPlan,
  skillStudyPlanCap,
  skillStudyPlanCapReached,
  skillStudyPlanCreateSchema,
  skillStudyPlanKey,
  skillStudyPlanPatchSchema,
  type StoredSkillStudyPlan,
} from './skill-study-plans.js';

/**
 * Candidate-owned skill study plan (15.11): bounded candidate input only —
 * no learning-path content is accepted, generated or stored — with the
 * per-owner cap, case-insensitive duplicate refusal and owner scoping
 * proven against a fake pool that records every statement.
 */

const ownerId = '11111111-1111-4111-8111-111111111111';
const otherOwnerId = '22222222-2222-4222-8222-222222222222';

test('study plan input is bounded, trimmed and strict', () => {
  const parsed = skillStudyPlanCreateSchema.parse({ skill: '  TypeScript  ' });
  assert.equal(parsed.skill, 'TypeScript');
  assert.equal(parsed.status, 'planned');
  assert.equal(skillStudyPlanCreateSchema.safeParse({ skill: '   ' }).success, false);
  assert.equal(skillStudyPlanCreateSchema.safeParse({ skill: 'x'.repeat(81) }).success, false);
  assert.equal(
    skillStudyPlanCreateSchema.safeParse({ skill: 'SQL', status: 'mastered' }).success,
    false,
  );
  assert.equal(
    skillStudyPlanCreateSchema.safeParse({ skill: 'SQL', targetDate: '2027-02-30' }).success,
    false,
  );
  assert.equal(
    skillStudyPlanCreateSchema.safeParse({ skill: 'SQL', targetDate: '15-01-2027' }).success,
    false,
  );
  assert.equal(
    skillStudyPlanCreateSchema.safeParse({ skill: 'SQL', note: 'x'.repeat(1001) }).success,
    false,
  );
  // No generated learning-path content can be smuggled in as extra fields.
  assert.equal(
    skillStudyPlanCreateSchema.safeParse({ skill: 'SQL', courseUrl: 'https://example.test' })
      .success,
    false,
  );
  assert.equal(skillStudyPlanPatchSchema.safeParse({}).success, false);
  assert.deepEqual(skillStudyPlanPatchSchema.parse({ targetDate: null, note: null }), {
    targetDate: null,
    note: null,
  });
});

test('duplicate detection is case-insensitive and ignores the renamed entry', () => {
  const existing = [
    { id: 'a', skill: 'TypeScript' },
    { id: 'b', skill: 'SQL' },
  ];
  assert.equal(skillStudyPlanKey('  TypeScript '), 'typescript');
  assert.equal(isDuplicateSkillStudyPlan(existing, 'typescript'), true);
  assert.equal(isDuplicateSkillStudyPlan(existing, ' TYPESCRIPT ', 'a'), false);
  assert.equal(isDuplicateSkillStudyPlan(existing, 'sql', 'a'), true);
  assert.equal(isDuplicateSkillStudyPlan(existing, 'Go'), false);
  assert.equal(skillStudyPlanCapReached(skillStudyPlanCap - 1), false);
  assert.equal(skillStudyPlanCapReached(skillStudyPlanCap), true);
});

interface RecordedQuery {
  sql: string;
  params: unknown[];
}

function fakeDatabase(handler: (sql: string, params: unknown[]) => unknown) {
  const queries: RecordedQuery[] = [];
  const database = {
    pool: {
      query: async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        return handler(sql, params);
      },
    },
  } as unknown as Database;
  return { database, queries };
}

const storedPlan = (overrides: Partial<StoredSkillStudyPlan> = {}): StoredSkillStudyPlan => ({
  id: '33333333-3333-4333-8333-333333333333',
  skill: 'TypeScript',
  status: 'planned',
  targetDate: null,
  note: null,
  createdAt: new Date('2026-12-21T00:00:00Z'),
  updatedAt: new Date('2026-12-21T00:00:00Z'),
  ...overrides,
});

test('create is owner-scoped, capped and duplicate-safe in one insert', async () => {
  const { database, queries } = fakeDatabase(() => ({ rows: [storedPlan()], rowCount: 1 }));
  const repository = new SkillStudyPlanRepository(database);
  const created = await repository.create(
    ownerId,
    skillStudyPlanCreateSchema.parse({ skill: 'TypeScript', note: '   ' }),
  );
  assert.equal(created.outcome, 'created');
  assert.equal(queries.length, 1);
  assert.match(queries[0]!.sql, /INSERT INTO skill_study_plans/);
  assert.match(queries[0]!.sql, /count\(\*\) FROM skill_study_plans WHERE owner_id = \$2/);
  assert.ok(queries[0]!.sql.includes(`< ${skillStudyPlanCap}`));
  assert.match(queries[0]!.sql, /ON CONFLICT \(owner_id, lower\(skill\)\) DO NOTHING/);
  assert.equal(queries[0]!.params[1], ownerId);
  // A blank note is stored as no note.
  assert.equal(queries[0]!.params[5], null);

  const conflict = fakeDatabase(() => ({ rows: [], rowCount: 0 }));
  assert.deepEqual(
    await new SkillStudyPlanRepository(conflict.database).create(
      ownerId,
      skillStudyPlanCreateSchema.parse({ skill: 'typescript' }),
    ),
    { outcome: 'conflict' },
  );
});

test('list, update and delete never cross owners', async () => {
  const plan = storedPlan();
  const { database, queries } = fakeDatabase((sql, params) => {
    if (sql.startsWith('SELECT id, skill')) return { rows: [plan], rowCount: 1 };
    if (sql.startsWith('UPDATE'))
      return params[0] === ownerId && params[1] === plan.id
        ? { rows: [{ ...plan, status: 'learning' }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    if (sql.startsWith('SELECT 1')) return { rows: [], rowCount: params[0] === ownerId ? 1 : 0 };
    if (sql.startsWith('DELETE'))
      return { rows: [], rowCount: params[0] === ownerId && params[1] === plan.id ? 1 : 0 };
    return { rows: [], rowCount: 0 };
  });
  const repository = new SkillStudyPlanRepository(database);
  assert.deepEqual(await repository.list(ownerId), [plan]);
  const updated = await repository.update(ownerId, plan.id, { status: 'learning' });
  assert.equal(typeof updated === 'object' && updated?.status, 'learning');
  // A foreign owner sees the same null/false as a missing entry.
  assert.equal(await repository.update(otherOwnerId, plan.id, { status: 'done' }), null);
  assert.equal(await repository.delete(otherOwnerId, plan.id), false);
  assert.equal(await repository.delete(ownerId, plan.id), true);
  for (const query of queries) {
    assert.match(query.sql, /owner_id = \$1|owner_id = \$2/);
    assert.ok(query.params.includes(ownerId) || query.params.includes(otherOwnerId));
  }
});

test('renaming onto an own skill is a duplicate, not a silent overwrite', async () => {
  const plan = storedPlan();
  const { database } = fakeDatabase((sql) => {
    if (sql.startsWith('UPDATE')) return { rows: [], rowCount: 0 };
    if (sql.startsWith('SELECT 1')) return { rows: [{ '?column?': 1 }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const repository = new SkillStudyPlanRepository(database);
  assert.equal(await repository.update(ownerId, plan.id, { skill: 'sql' }), 'duplicate');
});
