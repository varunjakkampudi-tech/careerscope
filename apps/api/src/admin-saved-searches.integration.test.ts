import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import {
  Auth,
  Database,
  generateSavedSearchAlerts,
  refreshCookie,
  sessionCookie,
} from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Stage 16 + 12 against real PostgreSQL: moderation hide/restore effect,
 * saved-search CRUD and alert generation, and the DSAR access/export path
 * with its audit trail. Runs only in the CI services job (isolated database).
 */
test(
  'moderation hides and restores subjects, saved searches alert once, DSAR export is audited',
  { timeout: 60_000 },
  async () => {
    const configuredDatabase = process.env.DATABASE_URL;
    assert.ok(configuredDatabase, 'integration test requires an isolated DATABASE_URL');
    const databaseUrl = new URL(configuredDatabase);
    assert.ok(['127.0.0.1', 'localhost'].includes(databaseUrl.hostname));
    const admin = new Database(configuredDatabase);
    const name = `test_${randomUUID().replaceAll('-', '')}`;
    await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
    databaseUrl.pathname = `/${name}`;
    const database = new Database(databaseUrl.href);
    const origin = 'https://careerscope.test';
    let app: FastifyInstance | undefined;

    try {
      await migrate(database.db, {
        migrationsFolder: fileURLToPath(new URL('../../../migrations', import.meta.url)),
      });
      const candidateId = randomUUID();
      const moderatorId = randomUUID();
      const adminId = randomUUID();
      await database.pool.query(
        `INSERT INTO users (id, email, role, totp_enabled_at) VALUES
           ($1, $2, 'candidate', NULL),
           ($3, $4, 'moderator', now()),
           ($5, $6, 'admin', now())`,
        [
          candidateId,
          `${candidateId}@example.test`,
          moderatorId,
          `${moderatorId}@example.test`,
          adminId,
          `${adminId}@example.test`,
        ],
      );
      const fingerprint = 'synthetic-moderated-posting';
      await database.pool.query(
        `INSERT INTO job_sightings (owner_id, fingerprint, title, company, repost_count)
         VALUES ($1, $2, 'React Engineer', 'Synthetic Company', 2)`,
        [candidateId, fingerprint],
      );
      const search = await database.createSearch(candidateId, 'saved-search-fixture', {
        query: 'React engineer',
        sources: ['remoteok'],
      });
      await database.pool.query("UPDATE search_runs SET status = 'completed' WHERE id = $1", [
        search.id,
      ]);
      const job = {
        fingerprint,
        sourceJobId: fingerprint,
        title: 'React Engineer',
        company: 'Synthetic Company',
        location: 'Remote',
        description: 'Synthetic React role for integration tests.',
        source: 'remoteok',
        sourceUrl: 'https://remoteok.com/remote-jobs/fixture',
        applyUrl: 'https://example.test/apply',
        postedAt: null,
        match: null,
      };
      await database.pool.query(
        `INSERT INTO search_jobs (id, owner_id, run_id, fingerprint, data)
         VALUES ($1, $2, $3, $4, $5::jsonb)`,
        [randomUUID(), candidateId, search.id, fingerprint, JSON.stringify(job)],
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
      const candidateCookie = await cookieFor(candidateId);
      const moderatorCookie = await cookieFor(moderatorId);
      const adminCookie = await cookieFor(adminId);
      app = await createApp(database, origin, async () => true, {
        testAccess: { mode: 'disabled' },
      });
      const call = (
        method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
        url: string,
        headers: { cookie: string; 'x-csrf-token': string },
        payload?: Record<string, unknown>,
      ): Promise<LightMyRequestResponse> =>
        app!.inject({ method, url, headers: { origin, ...headers }, payload });

      // Visible before moderation.
      assert.equal(
        (await call('GET', `/api/market/postings/${fingerprint}`, candidateCookie)).statusCode,
        200,
      );
      // Candidate reports; candidate cannot decide their own case.
      const report = await call('POST', '/api/moderation/reports', candidateCookie, {
        subjectType: 'job',
        subjectId: fingerprint,
        reason: 'scam',
        details: 'Synthetic report',
      });
      assert.equal(report.statusCode, 201);
      const caseId = report.json().id as string;
      assert.equal(
        (
          await call('POST', `/api/admin/moderation/${caseId}/decision`, candidateCookie, {
            action: 'start_review',
          })
        ).statusCode,
        403,
      );
      // Moderator actions the case: subject hidden everywhere candidate-facing.
      await call('POST', `/api/admin/moderation/${caseId}/decision`, moderatorCookie, {
        action: 'start_review',
      });
      const actioned = await call(
        'POST',
        `/api/admin/moderation/${caseId}/decision`,
        moderatorCookie,
        { action: 'action', note: 'Confirmed synthetic scam' },
      );
      assert.equal(actioned.statusCode, 200);
      assert.equal(actioned.json().subjectHidden, true);
      assert.equal(
        (await call('GET', `/api/market/postings/${fingerprint}`, candidateCookie)).statusCode,
        404,
      );
      // Reporter appeals; dismissal on reopen restores visibility.
      assert.equal(
        (
          await call('POST', `/api/moderation/reports/${caseId}/appeal`, candidateCookie, {
            reason: 'Please look again',
          })
        ).statusCode,
        200,
      );
      await call('POST', `/api/admin/moderation/${caseId}/decision`, moderatorCookie, {
        action: 'reopen',
      });
      const dismissed = await call(
        'POST',
        `/api/admin/moderation/${caseId}/decision`,
        moderatorCookie,
        { action: 'dismiss' },
      );
      assert.equal(dismissed.json().subjectHidden, false);
      assert.equal(
        (await call('GET', `/api/market/postings/${fingerprint}`, candidateCookie)).statusCode,
        200,
      );

      // Saved searches: create, duplicate name refused, owner-scoped.
      const created = await call('POST', '/api/saved-searches', candidateCookie, {
        name: 'React remote',
        query: 'react remote',
        schedule: 'daily',
      });
      assert.equal(created.statusCode, 201);
      const savedSearchId = created.json().id as string;
      assert.equal(
        (
          await call('POST', '/api/saved-searches', candidateCookie, {
            name: 'react REMOTE',
            query: 'react',
          })
        ).statusCode,
        409,
      );
      assert.equal(
        (await call('DELETE', `/api/saved-searches/${savedSearchId}`, moderatorCookie)).statusCode,
        404,
      );
      // Due pass alerts once on the matching collected result; repeat is silent.
      await database.pool.query(
        "UPDATE saved_searches SET created_at = now() - interval '2 days' WHERE id = $1",
        [savedSearchId],
      );
      assert.equal(await generateSavedSearchAlerts(database), 1);
      assert.equal(await generateSavedSearchAlerts(database), 0);
      const feed = await call('GET', '/api/notifications', candidateCookie);
      assert.equal(feed.statusCode, 200);
      assert.ok(
        (feed.json().items as Array<{ payload: Record<string, string> }>).some(
          (item) => item.payload.savedSearchId === savedSearchId,
        ),
      );

      // Resume builder versions save/load/delete and insights/admin surfaces
      // against the real database (10.02/15.12/16.03 route proof).
      const savedDoc = await call('POST', '/api/resume-builder/documents', candidateCookie, {
        document: { fullName: 'Candidate Example', skills: ['React'] },
        templateId: 'classic',
      });
      assert.equal(savedDoc.statusCode, 201);
      const docId = savedDoc.json().id as string;
      const loadedDoc = await call(
        'GET',
        `/api/resume-builder/documents/${docId}`,
        candidateCookie,
      );
      assert.equal(loadedDoc.statusCode, 200);
      assert.equal(loadedDoc.json().document.fullName, 'Candidate Example');
      assert.equal(
        (await call('GET', `/api/resume-builder/documents/${docId}`, moderatorCookie)).statusCode,
        404,
      );
      assert.equal(
        (await call('DELETE', `/api/resume-builder/documents/${docId}`, candidateCookie))
          .statusCode,
        204,
      );
      assert.equal((await call('GET', '/api/insights', candidateCookie)).statusCode, 200);
      const me = await call('GET', '/api/admin/me', adminCookie);
      assert.equal(me.statusCode, 200);
      assert.equal(me.json().role, 'admin');
      assert.ok(me.json().permissions.includes('privacy:decide'));

      // User management (16.04) on the real database: list, suspend (live
      // session dies, sign-in refused), reinstate, credential reset guards.
      const users = await call('GET', '/api/admin/users', adminCookie);
      assert.equal(users.statusCode, 200);
      assert.ok(
        (users.json().items as Array<{ id: string; suspended: boolean }>).some(
          (item) => item.id === candidateId && item.suspended === false,
        ),
      );
      const suspended = await call('POST', `/api/admin/users/${candidateId}/suspend`, adminCookie, {
        suspended: true,
      });
      assert.equal(suspended.statusCode, 200);
      assert.ok(suspended.json().sessionsRevoked >= 1);
      assert.equal((await call('GET', '/api/insights', candidateCookie)).statusCode, 401);
      assert.equal(await auth.loginWithVerifiedEmail(`${candidateId}@example.test`), null);
      const reinstated = await call(
        'POST',
        `/api/admin/users/${candidateId}/suspend`,
        adminCookie,
        { suspended: false },
      );
      assert.equal(reinstated.statusCode, 200);
      const candidateCookie2 = await cookieFor(candidateId);
      assert.equal((await call('GET', '/api/insights', candidateCookie2)).statusCode, 200);
      // An admin cannot reset a privileged (moderator) account.
      assert.equal(
        (
          await call('POST', `/api/admin/users/${moderatorId}/reset-credentials`, adminCookie, {
            confirm: true,
          })
        ).statusCode,
        403,
      );
      const reset = await call(
        'POST',
        `/api/admin/users/${candidateId}/reset-credentials`,
        adminCookie,
        { confirm: true },
      );
      assert.equal(reset.statusCode, 200);
      assert.equal((await call('GET', '/api/insights', candidateCookie2)).statusCode, 401);

      const candidateCookie3 = await cookieFor(candidateId);
      // Offers (11.14/15.08): capture, breakdown, compare, owner scope,
      // cross-currency refusal; calendar export (11.13) is a download.
      const offerA = await call('POST', '/api/offers', candidateCookie3, {
        label: 'Offer A',
        currency: 'INR',
        components: { baseSalary: 900000, variablePay: 100000 },
      });
      assert.equal(offerA.statusCode, 201);
      assert.equal(offerA.json().breakdown.totalCtc, 1000000);
      const offerB = await call('POST', '/api/offers', candidateCookie3, {
        label: 'Offer B',
        currency: 'INR',
        components: { baseSalary: 1100000, variablePay: 100000 },
      });
      assert.equal(offerB.statusCode, 201);
      const compared = await call(
        'GET',
        `/api/offers/compare?a=${offerA.json().id}&b=${offerB.json().id}`,
        candidateCookie3,
      );
      assert.equal(compared.statusCode, 200);
      assert.equal(compared.json().comparison.ctcDelta, 200000);
      assert.equal(
        (
          await call(
            'GET',
            `/api/offers/compare?a=${offerA.json().id}&b=${offerB.json().id}`,
            moderatorCookie,
          )
        ).statusCode,
        404,
      );
      const offerUsd = await call('POST', '/api/offers', candidateCookie3, {
        label: 'Offer USD',
        currency: 'USD',
        components: { baseSalary: 50000 },
      });
      assert.equal(
        (
          await call(
            'GET',
            `/api/offers/compare?a=${offerA.json().id}&b=${offerUsd.json().id}`,
            candidateCookie3,
          )
        ).statusCode,
        422,
      );
      const calendar = await call('GET', '/api/interviews/calendar.ics', candidateCookie3);
      assert.equal(calendar.statusCode, 200);
      assert.match(calendar.headers['content-type'] as string, /text\/calendar/);
      assert.match(calendar.body, /BEGIN:VCALENDAR/);

      // DSAR access: request, admin completes, export carries saved searches.
      const privacy = await call('POST', '/api/account/privacy-requests', candidateCookie3, {
        type: 'access',
      });
      assert.equal(privacy.statusCode, 201);
      const privacyId = privacy.json().id as string;
      await call('POST', `/api/admin/privacy-requests/${privacyId}/decision`, adminCookie, {
        action: 'start',
      });
      const completed = await call(
        'POST',
        `/api/admin/privacy-requests/${privacyId}/decision`,
        adminCookie,
        { action: 'complete' },
      );
      assert.equal(completed.statusCode, 200);
      const exported = await call('GET', '/api/account/privacy-export', candidateCookie3);
      assert.equal(exported.statusCode, 200);
      assert.equal(exported.json().savedSearches.length, 1);
      assert.equal(exported.json().offers.length, 3);
      // Audit trail exists and is append-only in the real database.
      const audit = await database.pool.query(
        "SELECT action FROM audit_logs WHERE action IN ('moderation.decision', 'privacy.decide')",
      );
      assert.ok((audit.rowCount ?? 0) >= 5);
      await assert.rejects(database.pool.query("UPDATE audit_logs SET action = 'tampered'"));
    } finally {
      await app?.close();
      await database.close();
      await admin.pool.query(`DROP DATABASE "${name}"`);
      await admin.close();
    }
  },
);
