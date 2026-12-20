import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Database } from './database.js';
import { MarketRepository } from './market.js';
import type { CollectedJobInput, SourceOutcome } from './jobs.js';

// Proves the evidence is real: sightings accumulate across runs, a refreshed
// posting is recognised as the same role rather than a new one, and nothing is
// visible across owners.
test('posting evidence accumulates across searches and detects a refreshed listing', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const root = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await root.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../../migrations', import.meta.url)),
    });
    const owner = randomUUID();
    const stranger = randomUUID();
    for (const id of [owner, stranger]) {
      await database.pool.query(
        'INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)',
        [id, `${id}@example.test`, 'synthetic-not-a-login'],
      );
    }

    // Use the production search lifecycle so this verifies Database.settle's
    // transactional sighting upsert, rather than duplicating that SQL here.
    const sight = async (
      ownerId: string,
      fingerprint: string,
      postedAt: string | null,
      duplicatePostedAt?: string,
    ) => {
      const search = await database.createSearch(ownerId, randomUUID(), {
        query: 'Backend Engineer',
        sources: ['remoteok'],
      });
      const entry = (await database.unpublished()).find(
        (candidate) => candidate.command.aggregateId === search.id,
      );
      assert.ok(entry, 'creating a search must write its collection command');
      const fence = await database.claim(entry.command.id);
      assert.ok(fence, 'a worker must claim the collection command');
      assert.equal(await database.startSearch(entry.command, fence), true);
      const listing: CollectedJobInput = {
        fingerprint,
        sourceJobId: fingerprint,
        title: 'Backend Engineer',
        company: 'Acme',
        location: 'Remote',
        description: 'Synthetic integration fixture',
        source: 'remoteok',
        sourceUrl: 'https://remoteok.com/remote-jobs/synthetic',
        applyUrl: 'https://example.test/apply',
        postedAt,
      };
      const jobs = duplicatePostedAt
        ? [listing, { ...listing, title: 'Duplicate title', postedAt: duplicatePostedAt }]
        : [listing];
      const outcomes: SourceOutcome[] = [
        {
          source: 'remoteok',
          status: 'completed',
          accepted: jobs.length,
          limited: false,
          errorCode: null,
        },
      ];
      assert.equal(await database.completeCollection(entry.command, fence, jobs, outcomes), true);
      return {
        runId: search.id,
        replay: () => database.completeCollection(entry.command, fence, jobs, outcomes),
      };
    };

    const market = new MarketRepository(database.pool);
    const ninetyDaysAgo = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const yesterday = new Date(Date.now() - 86_400_000).toISOString();

    // Keep both stored timestamps well before the next real completion.
    const initial = await sight(owner, 'long-open', ninetyDaysAgo, yesterday);
    const persisted = await database.pool.query<{ title: string }>(
      `SELECT data->>'title' AS title FROM search_jobs WHERE run_id = $1 AND fingerprint = $2`,
      [initial.runId, 'long-open'],
    );
    assert.deepEqual(persisted.rows, [{ title: 'Backend Engineer' }]);
    const first = await market.posting(owner, 'long-open');
    assert.ok(first);
    assert.equal(first.sightings, 1, 'one persisted run/fingerprint must contribute one sighting');
    assert.equal(first.repostCount, 0, 'a duplicate row is not a later search for the posting');
    assert.equal(first.title, 'Backend Engineer');
    const sightingDates = await database.pool.query<{ lastPostedAt: Date }>(
      `SELECT last_posted_at AS "lastPostedAt"
       FROM job_sightings WHERE owner_id = $1 AND fingerprint = $2`,
      [owner, 'long-open'],
    );
    assert.equal(sightingDates.rows[0]?.lastPostedAt.toISOString(), ninetyDaysAgo);
    assert.equal(
      await initial.replay(),
      false,
      'the completed collection command cannot be replayed',
    );
    assert.deepEqual(await market.posting(owner, 'long-open'), first);
    const seeded = await database.pool.query<{ firstSeenAt: Date; lastSeenAt: Date }>(
      `UPDATE job_sightings
       SET first_seen_at = now() - interval '35 days', last_seen_at = now() - interval '1 day'
       WHERE owner_id = $1 AND fingerprint = 'long-open'
       RETURNING first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt"`,
      [owner],
    );
    assert.equal(seeded.rowCount, 1);
    const stored = seeded.rows[0]!;
    for (let i = 0; i < 4; i += 1) await sight(owner, 'long-open', ninetyDaysAgo);

    const longOpen = await market.posting(owner, 'long-open');
    assert.ok(longOpen);
    assert.ok(
      new Date(longOpen.lastSeenAt).valueOf() > stored.lastSeenAt.valueOf(),
      'a later completed search must advance persisted last-seen time',
    );
    assert.equal(longOpen.sightings, 5);
    assert.equal(longOpen.repostCount, 0);
    assert.ok(
      longOpen.daysOpen !== null && longOpen.daysOpen >= 89,
      `daysOpen=${longOpen.daysOpen}`,
    );
    assert.ok(longOpen.signals.includes('long_open'));
    assert.ok(longOpen.signals.includes('persistent'));
    assert.ok(!longOpen.signals.includes('recently_posted'));
    assert.ok(longOpen.lastSeenAt >= longOpen.firstSeenAt);
    assert.equal(
      new Date(longOpen.firstSeenAt).toISOString(),
      stored.firstSeenAt.toISOString(),
      'repeated search completions must preserve the original first-seen timestamp',
    );

    // The same posting returns claiming a newer date. That is a refresh of an
    // old role, and it is the signal a job board will never surface.
    await sight(owner, 'long-open', yesterday);
    const refreshed = await market.posting(owner, 'long-open');
    assert.ok(refreshed);
    assert.equal(refreshed.repostCount, 1, 'a newer claimed date must count as a repost');
    assert.ok(refreshed.signals.includes('reposted'));

    // A genuinely new posting must not be tarred with the same brush.
    await sight(owner, 'fresh', yesterday);
    const fresh = await market.posting(owner, 'fresh');
    assert.ok(fresh);
    assert.deepEqual(fresh.signals.sort(), ['first_sighting', 'recently_posted']);
    assert.equal(fresh.repostCount, 0);

    // A posting with no date at all must not be guessed at.
    await sight(owner, 'undated', null);
    const undated = await market.posting(owner, 'undated');
    assert.ok(undated);
    assert.equal(undated.daysOpen, null, 'a missing posting date must stay null, not be invented');
    assert.ok(!undated.signals.includes('long_open'));

    // Owner isolation: the stranger's identical fingerprint is a separate row
    // and never appears in the owner's evidence.
    assert.equal(await market.posting(stranger, 'long-open'), null);
    await sight(stranger, 'long-open', ninetyDaysAgo);
    const strangerView = await market.posting(stranger, 'long-open');
    assert.equal(strangerView?.sightings, 1, "another owner's history must not be shared");
    assert.equal(await market.posting(owner, 'not-a-real-fingerprint'), null);

    assert.equal(strangerView?.repostCount, 0);
    assert.deepEqual(await market.posting(owner, 'long-open'), refreshed);

    // A later transaction clock may already have won the row before an
    // older transaction obtains it. Seed that timestamp without a timing race.
    await sight(owner, 'clock-order', null);
    const later = await database.pool.query<{ firstSeenAt: Date; lastSeenAt: Date }>(
      `UPDATE job_sightings SET last_seen_at = now() + interval '1 day'
       WHERE owner_id = $1 AND fingerprint = $2
       RETURNING first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt"`,
      [owner, 'clock-order'],
    );
    assert.equal(later.rowCount, 1);
    await sight(owner, 'clock-order', null);
    const delayed = await market.posting(owner, 'clock-order');
    assert.ok(delayed);
    assert.equal(
      new Date(delayed.firstSeenAt).toISOString(),
      later.rows[0]!.firstSeenAt.toISOString(),
    );
    assert.equal(
      new Date(delayed.lastSeenAt).toISOString(),
      later.rows[0]!.lastSeenAt.toISOString(),
    );
    assert.equal(delayed.sightings, 2, 'time ordering must not drop a distinct run');

    const stale = await market.stalePostings(owner);
    const fingerprints = stale.map((row) => row.fingerprint);
    assert.ok(fingerprints.includes('long-open'));
    assert.ok(!fingerprints.includes('fresh'), 'a fresh single sighting is not a stale posting');

    const companies = await market.companies(owner);
    assert.equal(companies.length, 1);
    assert.equal(companies[0].company, 'Acme');
    assert.equal(companies[0].reposts, 1);

    // Workspace-only trends (15.13): each owner sees only their own sightings.
    // The owner has four fingerprints by now; the stranger sighted the same
    // 'long-open' fingerprint once, so their total is exactly that one.
    const trends = await market.trends(owner, { weeks: 12 });
    assert.equal(trends.scope, 'workspace-only');
    assert.equal(trends.weeks.length, 12);
    assert.equal(trends.totals.postings, 4);
    assert.equal(trends.weeks.at(-1)?.cumulativePostings, trends.totals.postings);
    const strangerTrends = await market.trends(stranger, { weeks: 12 });
    assert.equal(strangerTrends.totals.postings, 1);
    assert.equal(strangerTrends.totals.sightings, 1);

    // Bounds are not negotiable from the caller.
    assert.ok((await market.stalePostings(owner, { limit: 100000 })).length <= 200);

    // A stale provider response must not roll the high-water date backwards or
    // make a replay of that date look like a second repost.
    const orderedFingerprint = 'posting-date-order';
    const twelveHoursAgo = new Date(Date.now() - 43_200_000).toISOString();
    for (const [input, expectedDate, expectedReposts] of [
      [null, null, 0],
      [ninetyDaysAgo, ninetyDaysAgo, 0],
      [yesterday, yesterday, 1],
      [ninetyDaysAgo, yesterday, 1],
      [null, yesterday, 1],
      [yesterday, yesterday, 1],
      [twelveHoursAgo, twelveHoursAgo, 2],
    ] as const) {
      await sight(owner, orderedFingerprint, input);
      const date = await database.pool.query<{ lastPostedAt: Date | null }>(
        `SELECT last_posted_at AS "lastPostedAt"
         FROM job_sightings WHERE owner_id = $1 AND fingerprint = $2`,
        [owner, orderedFingerprint],
      );
      assert.equal(date.rowCount, 1);
      assert.equal(date.rows[0]!.lastPostedAt?.toISOString() ?? null, expectedDate);
      assert.equal((await market.posting(owner, orderedFingerprint))?.repostCount, expectedReposts);
    }
    assert.equal((await market.posting(owner, orderedFingerprint))?.sightings, 7);
  } finally {
    await database.pool.end();
    // A plain drop is intentional: FORCE would terminate a leaked query and
    // turn teardown into the misleading "administrator command" failure.
    // If ownership is incomplete, PostgreSQL must fail cleanup diagnostically.
    await root.pool.query(`DROP DATABASE IF EXISTS "${name}"`);
    await root.pool.end();
  }
});

test('the pipeline distinguishes neglected work from finished work', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const root = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await root.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../../migrations', import.meta.url)),
    });
    const owner = randomUUID();
    await database.pool.query('INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)', [
      owner,
      `${owner}@example.test`,
      'synthetic-not-a-login',
    ]);

    const lead = (status: string, changedDaysAgo: number) =>
      database.pool.query(
        `INSERT INTO saved_leads (id, owner_id, fingerprint, data, status, status_changed_at)
         VALUES (gen_random_uuid(), $1, $2, $3::jsonb, $4, now() - ($5 || ' days')::interval)`,
        [
          owner,
          randomUUID(),
          JSON.stringify({ title: 'Backend Engineer', company: 'Acme' }),
          status,
          changedDaysAgo,
        ],
      );

    await lead('applied', 40); // cold
    await lead('interviewing', 30); // cold
    await lead('saved', 1); // fresh
    await lead('rejected', 90); // finished, not neglected
    await lead('archived', 90); // finished, not neglected

    const market = new MarketRepository(database.pool);
    const pipeline = await market.pipeline(owner);
    assert.equal(
      pipeline.stalledActive,
      2,
      'rejected and archived are finished work and must not be counted as stalled',
    );

    const stalled = await market.stalled(owner);
    const statuses = stalled.map((row) => row.status).sort();
    assert.deepEqual(statuses, ['applied', 'interviewing']);
    assert.ok(stalled[0].daysSinceChange >= 39);
    // Oldest neglect first: that is the one costing the most.
    assert.ok(stalled[0].daysSinceChange >= stalled[1].daysSinceChange);
    assert.equal(stalled[0].title, 'Backend Engineer');

    assert.equal((await market.stalled(owner, { days: 365 })).length, 0);
  } finally {
    await database.pool.end();
    // Keep teardown diagnostic; never hide an in-flight query with FORCE.
    await root.pool.query(`DROP DATABASE IF EXISTS "${name}"`);
    await root.pool.end();
  }
});
