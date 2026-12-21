import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Skill study plan (15.11) routes, proven without a database: a fake pool
 * serves one live session and in-memory plan rows, following offers.test.ts.
 * The plan is the candidate's own record only; no learning-path content is
 * accepted or returned, and a foreign entry is indistinguishable from a
 * missing one.
 */

const origin = 'http://localhost:5280';
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

interface PlanRow {
  id: string;
  ownerId: string;
  skill: string;
  status: string;
  targetDate: string | null;
  note: string | null;
  createdAt: Date;
  updatedAt: Date;
}

function studyPlanDatabase() {
  const rows: PlanRow[] = [];
  const publicRow = (row: PlanRow) => {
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
        if (sql.includes('INSERT INTO skill_study_plans')) {
          const duplicate = rows.some(
            (row) =>
              row.ownerId === params[1] &&
              row.skill.toLowerCase() === String(params[2]).toLowerCase(),
          );
          if (duplicate || rows.filter((row) => row.ownerId === params[1]).length >= 50)
            return { rows: [], rowCount: 0 };
          const row: PlanRow = {
            id: params[0] as string,
            ownerId: params[1] as string,
            skill: params[2] as string,
            status: params[3] as string,
            targetDate: params[4] as string | null,
            note: params[5] as string | null,
            createdAt: new Date('2026-12-21T00:00:00Z'),
            updatedAt: new Date('2026-12-21T00:00:00Z'),
          };
          rows.push(row);
          return { rows: [publicRow(row)], rowCount: 1 };
        }
        if (sql.includes('UPDATE skill_study_plans')) {
          const row = rows.find((entry) => entry.ownerId === params[0] && entry.id === params[1]);
          if (!row) return { rows: [], rowCount: 0 };
          const nextSkill = (params[2] as string | null) ?? row.skill;
          const duplicate = rows.some(
            (entry) =>
              entry.ownerId === params[0] &&
              entry.id !== params[1] &&
              entry.skill.toLowerCase() === nextSkill.toLowerCase(),
          );
          if (duplicate) return { rows: [], rowCount: 0 };
          row.skill = nextSkill;
          if (params[3]) row.status = params[3] as string;
          if (params[4]) row.targetDate = params[5] as string | null;
          if (params[6]) row.note = params[7] as string | null;
          return { rows: [publicRow(row)], rowCount: 1 };
        }
        if (sql.includes('DELETE FROM skill_study_plans')) {
          const index = rows.findIndex(
            (entry) => entry.ownerId === params[0] && entry.id === params[1],
          );
          if (index < 0) return { rows: [], rowCount: 0 };
          rows.splice(index, 1);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('SELECT 1 FROM skill_study_plans')) {
          const owned = rows.some((entry) => entry.ownerId === params[0] && entry.id === params[1]);
          return { rows: owned ? [{ '?column?': 1 }] : [], rowCount: owned ? 1 : 0 };
        }
        if (sql.includes('FROM skill_study_plans')) {
          const owned = rows.filter((entry) => entry.ownerId === params[0]);
          return { rows: owned.map(publicRow), rowCount: owned.length };
        }
        return { rows: [], rowCount: 0 };
      },
    },
  } as unknown as Database;
}

async function authedApp() {
  const app = await createApp(studyPlanDatabase(), origin, async () => true);
  const session = await app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { cookie: sessionCookie },
  });
  const headers = { cookie: sessionCookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, headers };
}

test('study plan create, duplicate refusal, patch, clear and delete', async () => {
  const { app, headers } = await authedApp();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/skill-study-plans',
      headers,
      payload: { skill: 'TypeScript', targetDate: '2027-02-01', note: 'Weekends' },
    });
    assert.equal(created.statusCode, 201);
    const body = created.json();
    assert.equal(body.skill, 'TypeScript');
    assert.equal(body.status, 'planned');
    assert.equal(body.targetDate, '2027-02-01');
    assert.equal(body.note, 'Weekends');

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/skill-study-plans',
      headers,
      payload: { skill: 'typescript' },
    });
    assert.equal(duplicate.statusCode, 409);

    // Generated learning-path content is not an accepted field.
    const smuggled = await app.inject({
      method: 'POST',
      url: '/api/skill-study-plans',
      headers,
      payload: { skill: 'SQL', courseUrl: 'https://example.test/course' },
    });
    assert.equal(smuggled.statusCode, 400);

    const listed = await app.inject({
      method: 'GET',
      url: '/api/skill-study-plans',
      headers: { cookie: sessionCookie },
    });
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.json().items.length, 1);

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/skill-study-plans/${body.id}`,
      headers,
      payload: { status: 'learning', targetDate: null, note: null },
    });
    assert.equal(patched.statusCode, 200);
    assert.equal(patched.json().status, 'learning');
    assert.equal(patched.json().targetDate, null);
    assert.equal(patched.json().note, null);

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/skill-study-plans/99999999-9999-4999-8999-999999999999',
      headers,
      payload: { status: 'done' },
    });
    assert.equal(missing.statusCode, 404);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/skill-study-plans/${body.id}`,
      headers,
    });
    assert.equal(removed.statusCode, 204);
    const afterDelete = await app.inject({
      method: 'GET',
      url: '/api/skill-study-plans',
      headers: { cookie: sessionCookie },
    });
    assert.equal(afterDelete.json().items.length, 0);
  } finally {
    await app.close();
  }
});
