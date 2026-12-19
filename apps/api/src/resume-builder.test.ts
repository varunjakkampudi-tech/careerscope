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
        if (sql.includes('token_hash = $1 AND access_expires_at'))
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
    assert.equal(render.json().templates.length, 3);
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
