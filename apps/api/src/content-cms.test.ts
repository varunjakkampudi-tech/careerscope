import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Content management (16.11) routes, proven against a fake pool.
 * The working copy is administrator-only; readers see the published
 * snapshot only, so a draft revision never changes public content.
 */

const origin = 'http://localhost:5280';
const cookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';

type Entry = {
  id: string;
  slug: string;
  status: string;
  title: string;
  summary: string;
  metaTitle: string;
  metaDescription: string;
  sections: unknown;
  publishedTitle: string | null;
  publishedSummary: string | null;
  publishedMetaTitle: string | null;
  publishedMetaDescription: string | null;
  publishedSections: unknown;
  publishedVersion: number;
  publishedAt: Date | null;
  snapshotWithdrawn: boolean;
  scheduledTitle: string | null;
  scheduledSummary: string | null;
  scheduledMetaTitle: string | null;
  scheduledMetaDescription: string | null;
  scheduledSections: unknown;
  scheduledPublishAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

function fakeDatabase() {
  const state = {
    role: 'admin',
    entries: new Map<string, Entry>(),
    audit: [] as Array<{ action: string; metadata: string }>,
    publicSql: [] as string[],
    slugRace: false,
  };
  const view = (row: Entry) => ({
    id: row.id,
    slug: row.slug,
    status: row.status,
    title: row.title,
    summary: row.summary,
    metaTitle: row.metaTitle,
    metaDescription: row.metaDescription,
    sections: row.sections,
    publishedVersion: row.publishedVersion,
    publishedAt: row.publishedAt,
    scheduledPublishAt: row.scheduledPublishAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
  const query = async (sql: string, params: unknown[] = []) => {
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('SELECT role FROM users WHERE id'))
      return { rows: [{ role: state.role }], rowCount: 1 };
    if (sql.includes('FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql.trim())) return { rows: [], rowCount: 0 };
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audit.push({ action: params[3] as string, metadata: params[6] as string });
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('SELECT id FROM content_entries WHERE slug')) {
      const found = [...state.entries.values()].find((row) => row.slug === params[0]);
      return { rows: found ? [{ id: found.id }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.includes('INSERT INTO content_entries')) {
      // A concurrent create of the same slug wins the unique index after
      // this request's pre-check read: Postgres answers 23505.
      if (state.slugRace) throw Object.assign(new Error('duplicate key'), { code: '23505' });
      const row: Entry = {
        id: params[0] as string,
        slug: params[1] as string,
        status: 'draft',
        title: params[2] as string,
        summary: params[3] as string,
        metaTitle: params[4] as string,
        metaDescription: params[5] as string,
        sections: JSON.parse(params[6] as string),
        publishedTitle: null,
        publishedSummary: null,
        publishedMetaTitle: null,
        publishedMetaDescription: null,
        publishedSections: null,
        publishedVersion: 0,
        publishedAt: null,
        snapshotWithdrawn: false,
        scheduledTitle: null,
        scheduledSummary: null,
        scheduledMetaTitle: null,
        scheduledMetaDescription: null,
        scheduledSections: null,
        scheduledPublishAt: null,
        createdAt: new Date('2026-12-21T00:00:00Z'),
        updatedAt: new Date('2026-12-21T00:00:00Z'),
      };
      state.entries.set(row.id, row);
      return { rows: [view(row)], rowCount: 1 };
    }
    const clearSchedule = (row: Entry) => {
      row.scheduledTitle = null;
      row.scheduledSummary = null;
      row.scheduledMetaTitle = null;
      row.scheduledMetaDescription = null;
      row.scheduledSections = null;
      row.scheduledPublishAt = null;
    };
    if (sql.includes("SET status = 'published'")) {
      const row = state.entries.get(params[0] as string)!;
      row.status = 'published';
      row.publishedTitle = row.title;
      row.publishedSummary = row.summary;
      row.publishedMetaTitle = row.metaTitle;
      row.publishedMetaDescription = row.metaDescription;
      row.publishedSections = row.sections;
      row.publishedVersion += 1;
      row.publishedAt = new Date('2026-12-21T02:00:00Z');
      if (sql.includes('snapshot_withdrawn = false')) row.snapshotWithdrawn = false;
      clearSchedule(row);
      return { rows: [view(row)], rowCount: 1 };
    }
    if (sql.includes("SET status = 'scheduled'")) {
      const row = state.entries.get(params[0] as string)!;
      row.status = 'scheduled';
      row.scheduledTitle = row.title;
      row.scheduledSummary = row.summary;
      row.scheduledMetaTitle = row.metaTitle;
      row.scheduledMetaDescription = row.metaDescription;
      row.scheduledSections = row.sections;
      row.scheduledPublishAt = params[1] as Date;
      if (sql.includes('snapshot_withdrawn = false')) row.snapshotWithdrawn = false;
      return { rows: [view(row)], rowCount: 1 };
    }
    if (sql.includes('SET title = $2')) {
      const row = state.entries.get(params[0] as string)!;
      row.title = params[1] as string;
      row.summary = params[2] as string;
      row.metaTitle = params[3] as string;
      row.metaDescription = params[4] as string;
      row.sections = JSON.parse(params[5] as string);
      return { rows: [view(row)], rowCount: 1 };
    }
    if (sql.includes('SET status = $2')) {
      const row = state.entries.get(params[0] as string)!;
      row.status = params[1] as string;
      if (sql.includes("snapshot_withdrawn = snapshot_withdrawn OR $2 = 'archived'"))
        row.snapshotWithdrawn = row.snapshotWithdrawn || params[1] === 'archived';
      clearSchedule(row);
      return { rows: [view(row)], rowCount: 1 };
    }
    if (sql.includes('FROM content_entries') && sql.includes('scheduled_publish_at <= now()')) {
      state.publicSql.push(sql);
      const now = new Date();
      const due = (row: Entry) =>
        row.scheduledPublishAt !== null && row.scheduledPublishAt.getTime() <= now.getTime();
      // The withdrawal gate applies only when the real query carries it,
      // so a public query that drops the predicate fails these tests.
      const withdrawalGated = sql.includes('snapshot_withdrawn');
      const publicRows = [...state.entries.values()].filter(
        (row) =>
          row.status !== 'archived' &&
          (due(row) || (row.publishedVersion >= 1 && (!withdrawalGated || !row.snapshotWithdrawn))),
      );
      if (sql.includes('WHERE slug = $1')) {
        const row = publicRows.find((entry) => entry.slug === params[0]);
        return {
          rows: row
            ? [
                {
                  slug: row.slug,
                  title: due(row) ? row.scheduledTitle : row.publishedTitle,
                  summary: due(row) ? row.scheduledSummary : row.publishedSummary,
                  metaTitle: due(row) ? row.scheduledMetaTitle : row.publishedMetaTitle,
                  metaDescription: due(row)
                    ? row.scheduledMetaDescription
                    : row.publishedMetaDescription,
                  sections: due(row) ? row.scheduledSections : row.publishedSections,
                  publishedVersion: row.publishedVersion + (due(row) ? 1 : 0),
                  publishedAt: due(row) ? row.scheduledPublishAt : row.publishedAt,
                },
              ]
            : [],
          rowCount: row ? 1 : 0,
        };
      }
      const rows = publicRows.map((row) => ({
        slug: row.slug,
        title: due(row) ? row.scheduledTitle : row.publishedTitle,
        summary: due(row) ? row.scheduledSummary : row.publishedSummary,
        publishedVersion: row.publishedVersion + (due(row) ? 1 : 0),
        publishedAt: due(row) ? row.scheduledPublishAt : row.publishedAt,
      }));
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM content_entries WHERE id = $1')) {
      const row = state.entries.get(params[0] as string);
      return { rows: row ? [view(row)] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes('FROM content_entries')) {
      const rows = [...state.entries.values()]
        .filter((row) => params[0] === null || row.status === params[0])
        .map(view);
      return { rows, rowCount: rows.length };
    }
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: { query, connect: async () => ({ query, release: () => undefined }) },
  } as unknown as Database;
  return { database, state };
}

async function authedApp() {
  const { database, state } = fakeDatabase();
  const app = await createApp(database, origin, async () => true);
  const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, headers, state };
}

const draft = {
  slug: 'reading-a-job-description',
  title: 'Reading a job description',
  summary: 'How to read a job description and separate requirements from preferences.',
  metaTitle: 'Reading a job description well',
  metaDescription:
    'Read a job description carefully: separate real requirements from preferences and prepare honest evidence for each one.',
  sections: [
    {
      heading: 'Start with the responsibilities',
      paragraphs: ['The responsibilities describe the work you would actually do each week.'],
    },
  ],
};

test('draft is invisible publicly until review and publish; revision and archive behave', async () => {
  const { app, headers, state } = await authedApp();
  try {
    // Candidates and moderators cannot use the editor at all.
    state.role = 'candidate';
    const denied = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: draft,
    });
    assert.equal(denied.statusCode, 403);
    state.role = 'moderator';
    const moderatorDenied = await app.inject({
      method: 'GET',
      url: '/api/admin/content',
      headers: { cookie },
    });
    assert.equal(moderatorDenied.statusCode, 403);
    state.role = 'admin';

    // Strict body: no status or author can be smuggled in.
    const smuggled = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: { ...draft, status: 'published' },
    });
    assert.equal(smuggled.statusCode, 400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: draft,
    });
    assert.equal(created.statusCode, 201);
    const id = created.json().entry.id as string;
    assert.equal(created.json().entry.status, 'draft');
    assert.deepEqual(created.json().entry.problems, []);

    // Duplicate slug is a conflict.
    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: draft,
    });
    assert.equal(duplicate.statusCode, 409);

    // Public reads need no account and see nothing before publish.
    const publicList = await app.inject({ method: 'GET', url: '/api/content/guides' });
    assert.equal(publicList.statusCode, 200);
    assert.deepEqual(publicList.json().guides, []);
    const publicGuide = await app.inject({
      method: 'GET',
      url: `/api/content/guides/${draft.slug}`,
    });
    assert.equal(publicGuide.statusCode, 404);

    // Draft cannot skip review.
    const skip = await app.inject({
      method: 'POST',
      url: `/api/admin/content/${id}/transition`,
      headers,
      payload: { to: 'published' },
    });
    assert.equal(skip.statusCode, 409);

    const review = await app.inject({
      method: 'POST',
      url: `/api/admin/content/${id}/transition`,
      headers,
      payload: { to: 'in_review' },
    });
    assert.equal(review.statusCode, 200);

    // Frozen while in review.
    const frozen = await app.inject({
      method: 'PATCH',
      url: `/api/admin/content/${id}`,
      headers,
      payload: { title: 'Changed during review' },
    });
    assert.equal(frozen.statusCode, 409);

    const published = await app.inject({
      method: 'POST',
      url: `/api/admin/content/${id}/transition`,
      headers,
      payload: { to: 'published' },
    });
    assert.equal(published.statusCode, 200);
    assert.equal(published.json().entry.publishedVersion, 1);

    const live = await app.inject({ method: 'GET', url: `/api/content/guides/${draft.slug}` });
    assert.equal(live.statusCode, 200);
    assert.equal(live.json().guide.title, draft.title);

    // A new revision edits the working copy only; readers keep version 1.
    const revise = await app.inject({
      method: 'POST',
      url: `/api/admin/content/${id}/transition`,
      headers,
      payload: { to: 'draft' },
    });
    assert.equal(revise.statusCode, 200);
    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/admin/content/${id}`,
      headers,
      payload: { title: 'Reading a job description, revised' },
    });
    assert.equal(edited.statusCode, 200);
    const stillLive = await app.inject({
      method: 'GET',
      url: `/api/content/guides/${draft.slug}`,
    });
    assert.equal(stillLive.json().guide.title, draft.title);
    assert.equal(stillLive.json().guide.publishedVersion, 1);

    // Archiving withdraws the snapshot from public reads.
    const archived = await app.inject({
      method: 'POST',
      url: `/api/admin/content/${id}/transition`,
      headers,
      payload: { to: 'archived' },
    });
    assert.equal(archived.statusCode, 200);
    const withdrawn = await app.inject({
      method: 'GET',
      url: `/api/content/guides/${draft.slug}`,
    });
    assert.equal(withdrawn.statusCode, 404);

    // Returning an archived entry to draft must not resurrect the
    // withdrawn snapshot: it stays private through draft and review
    // until the entry is explicitly published again.
    const restored = await app.inject({
      method: 'POST',
      url: `/api/admin/content/${id}/transition`,
      headers,
      payload: { to: 'draft' },
    });
    assert.equal(restored.statusCode, 200);
    const stillWithdrawn = await app.inject({
      method: 'GET',
      url: `/api/content/guides/${draft.slug}`,
    });
    assert.equal(stillWithdrawn.statusCode, 404);
    const listWhileWithdrawn = await app.inject({ method: 'GET', url: '/api/content/guides' });
    assert.deepEqual(listWhileWithdrawn.json().guides, []);
    await app.inject({
      method: 'POST',
      url: `/api/admin/content/${id}/transition`,
      headers,
      payload: { to: 'in_review' },
    });
    const reviewWithdrawn = await app.inject({
      method: 'GET',
      url: `/api/content/guides/${draft.slug}`,
    });
    assert.equal(reviewWithdrawn.statusCode, 404);
    const republished = await app.inject({
      method: 'POST',
      url: `/api/admin/content/${id}/transition`,
      headers,
      payload: { to: 'published' },
    });
    assert.equal(republished.statusCode, 200);
    assert.equal(republished.json().entry.publishedVersion, 2);
    const liveAgain = await app.inject({ method: 'GET', url: `/api/content/guides/${draft.slug}` });
    assert.equal(liveAgain.statusCode, 200);
    assert.equal(liveAgain.json().guide.title, 'Reading a job description, revised');
    // The real public queries gate on the withdrawal flag, not status alone.
    assert.ok(state.publicSql.every((sql) => sql.includes('snapshot_withdrawn')));

    // Every change was audited with state only, never article text.
    assert.deepEqual(
      state.audit.map((row) => row.action),
      [
        'content.entry.create',
        'content.entry.transition',
        'content.entry.transition',
        'content.entry.transition',
        'content.entry.update',
        'content.entry.transition',
        'content.entry.transition',
        'content.entry.transition',
        'content.entry.transition',
      ],
    );
    for (const row of state.audit) assert.equal(row.metadata.includes('responsibilities'), false);
  } finally {
    await app.close();
  }
});

test('placeholder copy cannot enter review', async () => {
  const { app, headers } = await authedApp();
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: {
        ...draft,
        slug: 'unfinished-guide',
        sections: [{ heading: 'Soon', paragraphs: ['Coming soon.'] }],
      },
    });
    assert.equal(created.statusCode, 201);
    assert.ok(created.json().entry.problems.length > 0);
    const review = await app.inject({
      method: 'POST',
      url: `/api/admin/content/${created.json().entry.id}/transition`,
      headers,
      payload: { to: 'in_review' },
    });
    assert.equal(review.statusCode, 409);
  } finally {
    await app.close();
  }
});

test('scheduling freezes a snapshot that readers see only once due', async () => {
  const { app, headers, state } = await authedApp();
  const transition = (id: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: `/api/admin/content/${id}/transition`, headers, payload });
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: { ...draft, slug: 'scheduled-guide' },
    });
    const id = created.json().entry.id as string;
    assert.equal(created.json().entry.scheduledPublishAt, null);
    await transition(id, { to: 'in_review' });

    // Scheduling needs a future time, and a time belongs to scheduling only.
    assert.equal((await transition(id, { to: 'scheduled' })).statusCode, 400);
    const past = new Date(Date.now() - 60_000).toISOString();
    assert.equal((await transition(id, { to: 'scheduled', publishAt: past })).statusCode, 400);
    const far = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000).toISOString();
    assert.equal((await transition(id, { to: 'scheduled', publishAt: far })).statusCode, 400);
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    assert.equal((await transition(id, { to: 'published', publishAt: future })).statusCode, 400);

    const scheduled = await transition(id, { to: 'scheduled', publishAt: future });
    assert.equal(scheduled.statusCode, 200);
    assert.equal(scheduled.json().entry.status, 'scheduled');
    assert.equal(scheduled.json().entry.scheduledPublishAt, future);
    assert.deepEqual(scheduled.json().entry.nextStatuses, ['published', 'in_review', 'archived']);

    // Not due yet: readers see nothing, and the working copy stays frozen.
    const early = await app.inject({ method: 'GET', url: '/api/content/guides/scheduled-guide' });
    assert.equal(early.statusCode, 404);
    const frozen = await app.inject({
      method: 'PATCH',
      url: `/api/admin/content/${id}`,
      headers,
      payload: { title: 'Changed while scheduled' },
    });
    assert.equal(frozen.statusCode, 409);

    // Cancelling returns to review and clears the schedule.
    const cancelled = await transition(id, { to: 'in_review' });
    assert.equal(cancelled.statusCode, 200);
    assert.equal(cancelled.json().entry.scheduledPublishAt, null);

    // Schedule again, then let the time pass: the scheduled snapshot is
    // served as version 1 without any worker or further transition.
    await transition(id, { to: 'scheduled', publishAt: future });
    state.entries.get(id)!.scheduledPublishAt = new Date(Date.now() - 1000);
    const due = await app.inject({ method: 'GET', url: '/api/content/guides/scheduled-guide' });
    assert.equal(due.statusCode, 200);
    assert.equal(due.json().guide.title, draft.title);
    assert.equal(due.json().guide.publishedVersion, 1);
    // The real query gates on the database clock, not application state.
    assert.ok(state.publicSql.every((sql) => sql.includes('scheduled_publish_at <= now()')));

    // Publishing now settles the same version into the published snapshot.
    const published = await transition(id, { to: 'published' });
    assert.equal(published.statusCode, 200);
    assert.equal(published.json().entry.publishedVersion, 1);
    assert.equal(published.json().entry.scheduledPublishAt, null);

    // A scheduled revision keeps version 1 live until its time, then
    // readers see version 2; the live version is never taken down early.
    await transition(id, { to: 'draft' });
    await app.inject({
      method: 'PATCH',
      url: `/api/admin/content/${id}`,
      headers,
      payload: { title: 'Reading a job description, second edition' },
    });
    await transition(id, { to: 'in_review' });
    await transition(id, { to: 'scheduled', publishAt: future });
    const stillLive = await app.inject({
      method: 'GET',
      url: '/api/content/guides/scheduled-guide',
    });
    assert.equal(stillLive.json().guide.title, draft.title);
    assert.equal(stillLive.json().guide.publishedVersion, 1);
    state.entries.get(id)!.scheduledPublishAt = new Date(Date.now() - 1000);
    const second = await app.inject({ method: 'GET', url: '/api/content/guides/scheduled-guide' });
    assert.equal(second.json().guide.title, 'Reading a job description, second edition');
    assert.equal(second.json().guide.publishedVersion, 2);

    // Archiving a scheduled entry withdraws it from public reads.
    await transition(id, { to: 'archived' });
    const withdrawn = await app.inject({
      method: 'GET',
      url: '/api/content/guides/scheduled-guide',
    });
    assert.equal(withdrawn.statusCode, 404);

    // The schedule time is audited; article text never is.
    assert.ok(state.audit.some((row) => row.metadata.includes(future)));
    for (const row of state.audit) assert.equal(row.metadata.includes('responsibilities'), false);
  } finally {
    await app.close();
  }
});

test('a withdrawn guide scheduled again stays private until the schedule is due', async () => {
  const { app, headers, state } = await authedApp();
  const transition = (id: string, payload: Record<string, unknown>) =>
    app.inject({ method: 'POST', url: `/api/admin/content/${id}/transition`, headers, payload });
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: { ...draft, slug: 'withdrawn-guide' },
    });
    const id = created.json().entry.id as string;
    await transition(id, { to: 'in_review' });
    await transition(id, { to: 'published' });
    const live = await app.inject({ method: 'GET', url: '/api/content/guides/withdrawn-guide' });
    assert.equal(live.statusCode, 200);

    // Archive, restore to draft and schedule a republication: neither
    // restoring nor scheduling may resurrect the withdrawn snapshot
    // before the scheduled time.
    await transition(id, { to: 'archived' });
    await transition(id, { to: 'draft' });
    await app.inject({
      method: 'PATCH',
      url: `/api/admin/content/${id}`,
      headers,
      payload: { title: 'Reading a job description, restored' },
    });
    await transition(id, { to: 'in_review' });
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await transition(id, { to: 'scheduled', publishAt: future });
    const pending = await app.inject({ method: 'GET', url: '/api/content/guides/withdrawn-guide' });
    assert.equal(pending.statusCode, 404);

    // Once due, the scheduled snapshot is the explicit republication.
    state.entries.get(id)!.scheduledPublishAt = new Date(Date.now() - 1000);
    const due = await app.inject({ method: 'GET', url: '/api/content/guides/withdrawn-guide' });
    assert.equal(due.statusCode, 200);
    assert.equal(due.json().guide.title, 'Reading a job description, restored');
    assert.equal(due.json().guide.publishedVersion, 2);
  } finally {
    await app.close();
  }
});

test('unstorable content text is a 400 and a slug race is the same 409 as the pre-check', async () => {
  const { app, headers, state } = await authedApp();
  try {
    const nulTitle = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: { ...draft, title: 'Reading\u0000a job description' },
    });
    assert.equal(nulTitle.statusCode, 400, nulTitle.body);
    const nulParagraph = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: {
        ...draft,
        sections: [{ heading: 'Start', paragraphs: ['weekly\u0000work'] }],
      },
    });
    assert.equal(nulParagraph.statusCode, 400, nulParagraph.body);
    assert.equal(state.entries.size, 0);

    state.slugRace = true;
    const raced = await app.inject({
      method: 'POST',
      url: '/api/admin/content',
      headers,
      payload: draft,
    });
    assert.equal(raced.statusCode, 409, raced.body);
  } finally {
    await app.close();
  }
});
