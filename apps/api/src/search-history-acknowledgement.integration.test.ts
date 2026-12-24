import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { Auth, Database, refreshCookie, sessionCookie } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Batch 18 against real PostgreSQL: 9.09 candidate-recorded employer
 * acknowledgement write path and 8.05 search-history delete/clear.
 * Runs only in the CI services job (isolated database).
 */
test(
  'acknowledgement recording and search-history delete/clear are owner-scoped',
  { timeout: 60_000 },
  async () => {
    const configuredDatabase = process.env.DATABASE_URL;
    assert.ok(configuredDatabase, 'integration test requires an isolated DATABASE_URL');
    const databaseUrl = new URL(configuredDatabase);
    assert.ok(['127.0.0.1', 'localhost'].includes(databaseUrl.hostname));
    const admin = new Database(configuredDatabase);
    const name = `test_${randomUUID().replaceAll('-', '')}`;
    const creator = await admin.pool.connect();
    try {
      await creator.query('SET statement_timeout = 0');
      await creator.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
    } finally {
      creator.release();
    }
    databaseUrl.pathname = `/${name}`;
    const database = new Database(databaseUrl.href);
    const origin = 'https://careerscope.test';
    let app: FastifyInstance | undefined;

    try {
      await migrate(database.db, {
        migrationsFolder: fileURLToPath(new URL('../../../migrations', import.meta.url)),
      });
      const ownerId = randomUUID();
      const otherOwnerId = randomUUID();
      const appliedLeadId = randomUUID();
      const savedLeadId = randomUUID();
      const foreignLeadId = randomUUID();
      await database.pool.query('INSERT INTO users (id, email) VALUES ($1, $2), ($3, $4)', [
        ownerId,
        `${ownerId}@example.test`,
        otherOwnerId,
        `${otherOwnerId}@example.test`,
      ]);
      const job = (fingerprint: string) => ({
        fingerprint,
        title: 'Synthetic Engineer',
        company: 'Synthetic Company',
        location: 'Remote',
        description: 'Synthetic role for integration tests.',
        source: 'remoteok',
        sourceUrl: 'https://jobs.example.test/role',
        applyUrl: 'https://jobs.example.test/apply',
        postedAt: null,
        match: null,
      });
      const evidence = {
        method: 'Employer website',
        appliedAt: '2026-10-20T12:00:00.000Z',
        confirmation: 'unknown',
        source: '',
        confidence: 'unknown',
      };
      await database.pool.query(
        `INSERT INTO saved_leads
           (id, owner_id, fingerprint, data, status, application_evidence)
         VALUES
           ($1, $2, $3, $4::jsonb, 'applied', $5::jsonb),
           ($6, $2, $7, $8::jsonb, 'saved', NULL),
           ($9, $10, $11, $12::jsonb, 'applied', $5::jsonb)`,
        [
          appliedLeadId,
          ownerId,
          `ack-${appliedLeadId}`,
          JSON.stringify(job(`ack-${appliedLeadId}`)),
          JSON.stringify(evidence),
          savedLeadId,
          `ack-${savedLeadId}`,
          JSON.stringify(job(`ack-${savedLeadId}`)),
          foreignLeadId,
          otherOwnerId,
          `ack-${foreignLeadId}`,
          JSON.stringify(job(`ack-${foreignLeadId}`)),
        ],
      );

      const auth = new Auth(database);
      const cookieFor = async (id: string) => {
        const credentials = await auth.loginWithVerifiedEmail(`${id}@example.test`);
        assert.ok(credentials);
        return {
          cookie: `${sessionCookie}=${credentials.accessToken}; ${refreshCookie}=${credentials.refreshToken}`,
          'x-csrf-token': auth.csrfForAccessToken(credentials.accessToken),
        };
      };
      const ownerCookie = await cookieFor(ownerId);
      const otherCookie = await cookieFor(otherOwnerId);
      app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
      });
      const call = (
        method: 'GET' | 'POST' | 'DELETE',
        url: string,
        headers: { cookie: string; 'x-csrf-token': string },
        payload?: Record<string, unknown>,
      ): Promise<LightMyRequestResponse> =>
        app!.inject({ method, url, headers: { origin, ...headers }, payload });

      // 9.09: record, read back, newest wins; status/evidence untouched.
      const receivedAt = new Date(Date.now() - 3_600_000).toISOString();
      const recorded = await call(
        'POST',
        `/api/leads/${appliedLeadId}/acknowledgement`,
        ownerCookie,
        { receivedAt, source: 'Employer confirmation email', reference: 'synthetic-ref-9' },
      );
      assert.equal(recorded.statusCode, 200, recorded.body);
      assert.equal(recorded.json().status, 'applied');
      assert.equal(recorded.json().employerAcknowledgement.source, 'Employer confirmation email');
      assert.equal(recorded.json().employerAcknowledgement.reference, 'synthetic-ref-9');
      assert.equal(
        Date.parse(recorded.json().employerAcknowledgement.receivedAt),
        Date.parse(receivedAt),
      );
      const newer = await call('POST', `/api/leads/${appliedLeadId}/acknowledgement`, ownerCookie, {
        receivedAt: new Date(Date.now() - 1_800_000).toISOString(),
        source: 'ATS portal message',
        reference: null,
      });
      assert.equal(newer.statusCode, 200, newer.body);
      assert.equal(newer.json().employerAcknowledgement.source, 'ATS portal message');
      assert.equal(newer.json().employerAcknowledgement.reference, null);
      const readBack = await call('GET', `/api/leads/${appliedLeadId}`, ownerCookie);
      assert.equal(readBack.json().employerAcknowledgement.source, 'ATS portal message');
      // Saved lead: no application to acknowledge. Foreign lead: 404.
      const savedAttempt = await call(
        'POST',
        `/api/leads/${savedLeadId}/acknowledgement`,
        ownerCookie,
        { receivedAt, source: 'Employer confirmation email', reference: null },
      );
      assert.equal(savedAttempt.statusCode, 409);
      assert.equal(savedAttempt.json().code, 'ACKNOWLEDGEMENT_REQUIRES_APPLICATION');
      assert.equal(
        (
          await call('POST', `/api/leads/${foreignLeadId}/acknowledgement`, ownerCookie, {
            receivedAt,
            source: 'Employer confirmation email',
            reference: null,
          })
        ).statusCode,
        404,
      );
      assert.equal(
        (
          await call('POST', `/api/leads/${appliedLeadId}/acknowledgement`, otherCookie, {
            receivedAt,
            source: 'Employer confirmation email',
            reference: null,
          })
        ).statusCode,
        404,
      );
      // Future receipt and empty source are refused.
      assert.equal(
        (
          await call('POST', `/api/leads/${appliedLeadId}/acknowledgement`, ownerCookie, {
            receivedAt: new Date(Date.now() + 3_600_000).toISOString(),
            source: 'Employer confirmation email',
            reference: null,
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await call('POST', `/api/leads/${appliedLeadId}/acknowledgement`, ownerCookie, {
            receivedAt,
            source: '   ',
            reference: null,
          })
        ).statusCode,
        400,
      );

      // 8.05: settled delete, active refusal, clear keeps active + foreign.
      const makeRun = async (owner: string, key: string, status: string) => {
        const run = await database.createSearch(owner, key, {
          query: 'Synthetic engineer',
          sources: ['remoteok'],
        });
        await database.pool.query('UPDATE search_runs SET status = $2 WHERE id = $1', [
          run.id,
          status,
        ]);
        if (status !== 'running')
          await database.pool.query(
            `UPDATE outbox_events SET published_at = now()
             WHERE command->>'aggregateId' = $1`,
            [run.id],
          );
        return run.id;
      };
      const completedId = await makeRun(ownerId, 'history-completed', 'completed');
      const runningId = await makeRun(ownerId, 'history-running', 'running');
      const failedId = await makeRun(ownerId, 'history-failed', 'failed');
      const cancelledId = await makeRun(ownerId, 'history-cancelled', 'cancelled');
      const foreignRunId = await makeRun(otherOwnerId, 'history-foreign', 'completed');
      const searchJobId = randomUUID();
      await database.pool.query(
        `INSERT INTO search_jobs (id, owner_id, run_id, fingerprint, data)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [
          searchJobId,
          ownerId,
          completedId,
          `history-${searchJobId}`,
          JSON.stringify(job(`history-${searchJobId}`)),
        ],
      );
      await database.pool.query(
        `INSERT INTO job_feedback (id, owner_id, job_id, reason) VALUES ($1, $2, $3, 'irrelevant')`,
        [randomUUID(), ownerId, searchJobId],
      );
      await database.pool.query(
        `INSERT INTO run_events (id, run_id, owner_id, type) VALUES ($1, $2, $3, 'SearchCompleted')`,
        [randomUUID(), completedId, ownerId],
      );

      const activeAttempt = await call('DELETE', `/api/searches/${runningId}`, ownerCookie);
      assert.equal(activeAttempt.statusCode, 409);
      assert.equal(activeAttempt.json().code, 'SEARCH_STILL_ACTIVE');
      assert.equal(
        (await call('DELETE', `/api/searches/${foreignRunId}`, ownerCookie)).statusCode,
        404,
      );
      assert.equal(
        (await call('DELETE', `/api/searches/${completedId}`, ownerCookie)).statusCode,
        204,
      );
      const children = await database.pool.query(
        `SELECT
           (SELECT count(*) FROM search_jobs WHERE run_id = $1) AS jobs,
           (SELECT count(*) FROM run_events WHERE run_id = $1) AS events,
           (SELECT count(*) FROM job_feedback WHERE job_id = $2) AS feedback,
           (SELECT count(*) FROM saved_leads WHERE id = $3) AS leads`,
        [completedId, searchJobId, appliedLeadId],
      );
      assert.equal(Number(children.rows[0].jobs), 0);
      assert.equal(Number(children.rows[0].events), 0);
      assert.equal(Number(children.rows[0].feedback), 0);
      assert.equal(Number(children.rows[0].leads), 1, 'saved lead snapshot is kept');
      assert.equal(
        (await call('GET', `/api/searches/${completedId}`, ownerCookie)).statusCode,
        404,
      );

      const cleared = await call('DELETE', '/api/searches', ownerCookie);
      assert.equal(cleared.statusCode, 200, cleared.body);
      assert.equal(cleared.json().deleted, 2, 'failed + cancelled only');
      const remaining = await call('GET', '/api/searches', ownerCookie);
      assert.deepEqual(
        (remaining.json().items as Array<{ id: string }>).map((item) => item.id),
        [runningId],
      );
      const foreignRemaining = await call('GET', '/api/searches', otherCookie);
      assert.deepEqual(
        (foreignRemaining.json().items as Array<{ id: string }>).map((item) => item.id),
        [foreignRunId],
      );
      assert.ok(failedId && cancelledId);
    } finally {
      await app?.close();
      await database.close();
      await admin.pool.query(`DROP DATABASE "${name}"`);
      await admin.close();
    }
  },
);
