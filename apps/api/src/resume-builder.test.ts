import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Stage 10 resume-builder routes, proven without a database: a fake pool
 * serves one live session (following unauthorized-access.test.ts) and the
 * builder itself is stateless, so no other query may be needed.
 */

const origin = 'http://localhost:5280';
const sessionCookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

function sessionDatabase() {
  return {
    pool: {
      query: async (sql: string) => {
        if (sql.includes('access_expires_at > now()'))
          return { rows: [{ id: sessionId, owner_id: ownerId }] };
        if (sql.includes('FROM users')) return { rows: [{ email: null, email_verified_at: null }] };
        return { rows: [] };
      },
    },
  } as unknown as Database;
}

const document = {
  fullName: 'Candidate Example',
  headline: 'Frontend Engineer',
  email: 'candidate@example.test',
  summary: 'Frontend engineer building accessible React applications for checkout products.',
  skills: ['CSS', 'React', 'TypeScript', 'Testing', 'Accessibility'],
  experience: [
    {
      role: 'Frontend Engineer',
      organization: 'Example Payments',
      startDate: 'Jan 2022',
      current: true,
      bullets: ['Built React checkout flows used by 40000 customers'],
    },
  ],
};
const jobText = 'React and TypeScript engineer with GraphQL experience.';

async function authedApp(rateLimit: (key: string) => Promise<boolean> = async () => true) {
  const app = await createApp(sessionDatabase(), origin, rateLimit);
  const session = await app.inject({
    method: 'GET',
    url: '/api/session',
    headers: { cookie: sessionCookie },
  });
  const csrf = session.json().csrf as string;
  const headers = { cookie: sessionCookie, origin, 'x-csrf-token': csrf };
  return { app, headers };
}

test('resume-builder routes refuse anonymous and CSRF-less callers', async () => {
  const { app } = await authedApp();
  try {
    for (const url of [
      '/api/resume-builder/render',
      '/api/resume-builder/analyze',
      '/api/resume-builder/variant',
      '/api/resume-builder/cover-letter',
      '/api/resume-builder/export.pdf',
      '/api/resume-builder/variant/export.pdf',
    ]) {
      const anonymous = await app.inject({
        method: 'POST',
        url,
        headers: { origin },
        payload: { document },
      });
      assert.equal(anonymous.statusCode, 401, url);
      const csrfLess = await app.inject({
        method: 'POST',
        url,
        headers: { cookie: sessionCookie, origin },
        payload: { document },
      });
      assert.equal(csrfLess.statusCode, 403, url);
    }
  } finally {
    await app.close();
  }
});

test('render, analyze, variant and cover-letter return deterministic results', async () => {
  const { app, headers } = await authedApp();
  try {
    const render = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/render',
      headers,
      payload: { document, templateId: 'modern' },
    });
    assert.equal(render.statusCode, 200);
    assert.equal(render.json().templates.length, 5);
    assert.match(render.json().html, /Candidate Example/);
    assert.match(render.json().text, /EXPERIENCE/);

    const analyze = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/analyze',
      headers,
      payload: { document, jobText },
    });
    assert.equal(analyze.statusCode, 200);
    assert.ok(analyze.json().ats.score > 0);
    assert.ok(analyze.json().keywords.matched.includes('react'));
    assert.ok(analyze.json().keywords.missing.includes('graphql'));

    const portfolio = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/portfolio',
      headers,
      payload: { document },
    });
    assert.equal(portfolio.statusCode, 200);
    assert.match(portfolio.headers['content-type'] as string, /text\/html/);
    assert.match(portfolio.body, /Candidate Example/);
    assert.ok(!portfolio.body.includes('<script'));

    const checklist = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/linkedin-checklist',
      headers,
      payload: { document },
    });
    assert.equal(checklist.statusCode, 200);
    assert.equal(checklist.json().total, 10);
    assert.ok(checklist.json().doneCount > 0);
    assert.match(checklist.json().note, /does not access LinkedIn/);

    const variant = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/variant',
      headers,
      payload: { document, jobText },
    });
    assert.equal(variant.statusCode, 200);
    assert.equal(variant.json().document.skills[0], 'React');
    assert.ok(variant.json().diff.every((entry: { kind: string }) => entry.kind === 'reordered'));

    const letter = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/cover-letter',
      headers,
      payload: { document, role: 'Frontend Engineer', organization: 'Example Health', jobText },
    });
    assert.equal(letter.statusCode, 200);
    assert.match(letter.json().text, /Example Health/);
    assert.ok(!letter.json().text.includes('GraphQL'));
  } finally {
    await app.close();
  }
});

test('export.pdf returns PDF bytes with a download disposition', async () => {
  const { app, headers } = await authedApp();
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/export.pdf',
      headers,
      payload: { document },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['content-type'], 'application/pdf');
    assert.match(
      String(response.headers['content-disposition']),
      /attachment; filename="resume\.pdf"/,
    );
    assert.ok(response.rawPayload.subarray(0, 5).toString('latin1') === '%PDF-');
    assert.ok(response.rawPayload.toString('latin1').trimEnd().endsWith('%%EOF'));
  } finally {
    await app.close();
  }
});

test('variant/export.pdf exports the job variant directly, facts only', async () => {
  const { app, headers } = await authedApp();
  try {
    const variant = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/variant',
      headers,
      payload: { document, jobText },
    });
    assert.equal(variant.statusCode, 200);
    const response = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/variant/export.pdf',
      headers,
      payload: { document, jobText },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers['content-type'], 'application/pdf');
    assert.match(
      String(response.headers['content-disposition']),
      /attachment; filename="resume-job-version\.pdf"/,
    );
    assert.ok(response.rawPayload.subarray(0, 5).toString('latin1') === '%PDF-');
    assert.ok(response.rawPayload.toString('latin1').trimEnd().endsWith('%%EOF'));
    // Deterministic: same input, same bytes; and different from the plain
    // editor export because the variant reorders existing skills first.
    const again = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/variant/export.pdf',
      headers,
      payload: { document, jobText },
    });
    assert.ok(response.rawPayload.equals(again.rawPayload));
    const plain = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/export.pdf',
      headers,
      payload: { document },
    });
    assert.ok(!response.rawPayload.equals(plain.rawPayload));
    // Missing job text is refused, never guessed.
    const noJob = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/variant/export.pdf',
      headers,
      payload: { document },
    });
    assert.equal(noJob.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('strict schemas reject unknown fields and bad documents; rate limit applies', async () => {
  const { app, headers } = await authedApp();
  try {
    for (const payload of [
      { document, templateId: 'fancy' },
      { document, extra: true },
      { document: { fullName: '' } },
      { document: { ...document, nickname: 'hidden' } },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/resume-builder/render',
        headers,
        payload,
      });
      assert.equal(response.statusCode, 400, JSON.stringify(payload));
    }
    const noJob = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/variant',
      headers,
      payload: { document },
    });
    assert.equal(noJob.statusCode, 400);
  } finally {
    await app.close();
  }

  const limited = await authedApp(async (key) => !key.startsWith('resume-builder:'));
  try {
    const response = await limited.app.inject({
      method: 'POST',
      url: '/api/resume-builder/render',
      headers: limited.headers,
      payload: { document },
    });
    assert.equal(response.statusCode, 429);
  } finally {
    await limited.app.close();
  }
});

test('saved builder versions append immutably and insights aggregate own leads', async () => {
  const saved: Array<Record<string, unknown>> = [];
  const leads = [
    {
      status: 'applied',
      salary: { annualMin: 900000, annualMax: 1200000, currency: 'INR', raw: '₹9-12 LPA' },
      missingSkills: ['GraphQL', 'Testing'],
    },
    {
      status: 'saved',
      salary: { annualMin: null, annualMax: null, currency: null, raw: null },
      missingSkills: ['GraphQL'],
    },
  ];
  const lockKeys: unknown[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (sql.includes('pg_advisory_xact_lock')) {
      lockKeys.push(params[0]);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('count(*)::text AS total FROM resume_builder_documents'))
      return { rows: [{ total: String(saved.length) }], rowCount: 1 };
    if (sql.includes('INSERT INTO resume_builder_documents')) {
      const groupId = params[2] as string;
      const version =
        Math.max(
          0,
          ...saved.filter((row) => row.groupId === groupId).map((row) => row.version as number),
        ) + 1;
      const row = {
        id: params[0],
        groupId,
        version,
        title: params[3],
        templateId: params[4],
        document: JSON.parse(params[5] as string) as unknown,
        createdAt: new Date(),
      };
      saved.push(row);
      return { rows: [row], rowCount: 1 };
    }
    if (
      sql.startsWith('SELECT') &&
      sql.includes('FROM resume_builder_documents') &&
      sql.includes('AND id = $2')
    ) {
      const row = saved.find((entry) => entry.id === params[1]);
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes('DELETE FROM resume_builder_documents')) {
      const index = saved.findIndex((entry) => entry.id === params[1]);
      if (index >= 0) saved.splice(index, 1);
      return { rows: [], rowCount: index >= 0 ? 1 : 0 };
    }
    if (sql.includes('FROM resume_builder_documents'))
      return { rows: [...saved].reverse(), rowCount: saved.length };
    if (sql.includes('FROM saved_leads')) return { rows: leads, rowCount: leads.length };
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql.trim())) return { rows: [], rowCount: 0 };
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: { query, connect: async () => ({ query, release: () => undefined }) },
  } as unknown as Database;
  const app = await createApp(database, origin, async () => true);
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
    const first = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/documents',
      headers,
      payload: { document, templateId: 'modern' },
    });
    assert.equal(first.statusCode, 201);
    assert.equal(first.json().version, 1);
    const second = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/documents',
      headers,
      payload: { document, templateId: 'modern', groupId: first.json().groupId },
    });
    assert.equal(second.statusCode, 201);
    assert.equal(second.json().version, 2);
    const list = await app.inject({
      method: 'GET',
      url: '/api/resume-builder/documents',
      headers: { cookie: sessionCookie },
    });
    assert.equal(list.json().items.length, 2);
    const loaded = await app.inject({
      method: 'GET',
      url: `/api/resume-builder/documents/${first.json().id}`,
      headers: { cookie: sessionCookie },
    });
    assert.equal(loaded.json().document.fullName, 'Candidate Example');
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/resume-builder/documents/${first.json().id}`,
      headers,
    });
    assert.equal(removed.statusCode, 204);
    const missing = await app.inject({
      method: 'GET',
      url: `/api/resume-builder/documents/${first.json().id}`,
      headers: { cookie: sessionCookie },
    });
    assert.equal(missing.statusCode, 404);
    // The saved-version limit counts all of the owner's groups, so saves
    // into different groups must take the same owner-scoped advisory lock;
    // a per-group lock would let concurrent saves both pass the count.
    const otherGroup = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/documents',
      headers,
      payload: { document, templateId: 'classic' },
    });
    assert.equal(otherGroup.statusCode, 201);
    assert.ok(lockKeys.length >= 3);
    // The derived title is bounded to 160 characters; an astral character
    // straddling the bound must not be cut into a lone surrogate.
    const astral = await app.inject({
      method: 'POST',
      url: '/api/resume-builder/documents',
      headers,
      payload: {
        document: { fullName: 'A'.repeat(120), headline: `${'B'.repeat(36)}\u{1F600} tail` },
        templateId: 'classic',
      },
    });
    assert.equal(astral.statusCode, 201);
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(astral.json().title), astral.json().title);
    assert.ok(astral.json().title.includes('\u{1F600}'));
    assert.deepEqual([...new Set(lockKeys)], [`resume-builder:${ownerId}`]);

    const insights = await app.inject({
      method: 'GET',
      url: '/api/insights',
      headers: { cookie: sessionCookie },
    });
    assert.equal(insights.statusCode, 200);
    assert.equal(insights.json().sampledLeads, 2);
    assert.equal(insights.json().insights.applicationsByStatus.applied, 1);
    assert.equal(insights.json().insights.salaryDisclosedPostings, 1);
    // One disclosed range (₹9–12 LPA): median is its midpoint, never the ceiling.
    assert.equal(insights.json().insights.medianAnnualDisclosed, 1050000);
    assert.equal(insights.json().skillGaps[0].skill, 'GraphQL');
    assert.equal(insights.json().skillGaps[0].postings, 2);
  } finally {
    await app.close();
  }
});

test('saving a builder document with unstorable text answers 400, not a storage fault', async () => {
  const { app, headers } = await authedApp();
  try {
    for (const payload of [
      { document: { fullName: 'Candidate\u0000Example' }, templateId: 'classic' },
      { document, title: 'Saved \uD800version', templateId: 'classic' },
    ]) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/resume-builder/documents',
        headers,
        payload,
      });
      assert.equal(response.statusCode, 400, response.body);
    }
  } finally {
    await app.close();
  }
});
