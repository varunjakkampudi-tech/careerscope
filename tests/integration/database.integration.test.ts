import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { channel } from 'node:diagnostics_channel';
import { runInNewContext } from 'node:vm';
import type { FastifyInstance, FastifySchema } from 'fastify';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { z } from 'zod';
import {
  Database,
  Conflict,
  collectedJobSchema,
  ResumeUploadCancelled as PublishedResumeUploadCancelled,
  users,
  LeadRepository,
  SkillStudyPlanRepository,
  skillStudyPlanCreateSchema,
  NetworkContactRepository,
  networkContactCreateSchema,
  ProfileRepository,
  MarketRepository,
  sessionCookie,
  writableProfileSchema,
  logger,
} from '@careerscope/core';
import { matchBreakdownSchema, type DerivedResume } from '@careerscope/shared';
import { buildCandidateContext, scoreJob } from '@careerscope/matching';
import { LocalQueue } from '../../packages/core/src/queue.js';
import { executeBullCommand } from '../../packages/core/src/bull-queue.js';
import {
  consumeMessage,
  publishPending,
  reconcileDeadLetter,
} from '../../packages/core/src/dispatch.js';
import { Auth, expiredSessionSweepBatch, passwordHash } from '../../packages/core/src/auth.js';
import { Conflict as ResumeConflict } from '../../packages/core/src/errors.js';
import { PrivateFileResumeStorage } from '../../packages/core/src/file-storage.js';
import {
  ResumeStorageLimit,
  ResumeUploadCoordinator,
  ResumeUploadRepository,
  resumeParseHandler,
} from '../../packages/core/src/resumes.js';
import JSZip from 'jszip';
import { createApp as createApiApp } from '../../apps/api/src/app.js';
import type { SourceOutcome } from '../../packages/core/src/jobs.js';
import { searchHandler } from '../../apps/workers/search/src/collect.js';
import { resumeRecomputeHandler } from '../../apps/workers/search/src/recompute.js';
import {
  createRemoteOkProvider,
  createHimalayasProvider,
  normalizeJob,
} from '@careerscope/providers';
import { createSearchSchema } from '../../packages/core/src/commands.js';

// These legacy HTTP contract fixtures intentionally exercise password/session
// behavior. Keep that compatibility path explicit and test-scoped; the API
// factory itself now fails closed unless a runtime auth mode is configured.
function createApp(
  database: Database,
  origin: string,
  rateLimit: Parameters<typeof createApiApp>[2],
  options: NonNullable<Parameters<typeof createApiApp>[3]> = {},
) {
  return createApiApp(database, origin, rateLimit, {
    ...options,
    testHarnessPasswordLogin: true,
  });
}

function assertOpenApiRequiredDeclarations(document: unknown): void {
  assert.ok(document && typeof document === 'object' && !Array.isArray(document));
  const spec = document as Record<string, unknown>;
  assert.equal(spec.openapi, '3.0.3');
  assert.ok(spec.paths && typeof spec.paths === 'object' && !Array.isArray(spec.paths));
  assert.ok(Object.keys(spec.paths).length > 0);
  // A `properties` map's keys are property names, not schema keywords: a
  // property literally named `required` (e.g. credential.required) is a
  // schema, not the `required` declaration of its parent object.
  const visit = (value: unknown, path: string, isPropertiesMap = false): void => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((entry, index) => visit(entry, `${path}/${index}`));
      return;
    }
    const node = value as Record<string, unknown>;
    if (!isPropertiesMap && Object.hasOwn(node, 'required')) {
      const required = node.required;
      if (typeof required !== 'boolean' || 'type' in node || 'properties' in node) {
        assert.ok(Array.isArray(required), `${path}/required must be an array`);
        assert.ok(required.length > 0, `${path}/required must not be empty`);
        assert.ok(
          required.every((entry) => typeof entry === 'string'),
          `${path}/required must contain strings`,
        );
        assert.equal(new Set(required).size, required.length, `${path}/required must be unique`);
      }
    }
    for (const [key, entry] of Object.entries(node))
      visit(entry, `${path}/${key}`, key === 'properties');
  };
  visit(spec, '#');
}

test('Swagger required-declaration check rejects empty and malformed input', () => {
  for (const document of [undefined, null, '', '{', [], {}, { openapi: '3.0.3', paths: {} }])
    assert.throws(() => assertOpenApiRequiredDeclarations(document));
  const document = (required: unknown) => ({
    openapi: '3.0.3',
    paths: {
      '/example': {
        post: {
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { type: 'object', properties: { name: { type: 'string' } }, required },
              },
            },
          },
        },
      },
    },
  });
  assert.doesNotThrow(() => assertOpenApiRequiredDeclarations(document(['name'])));
  // A property named `required` is not the schema `required` declaration.
  const propertyNamedRequired = {
    openapi: '3.0.3',
    paths: {
      '/example': {
        get: {
          responses: {
            '200': {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      credential: {
                        type: 'object',
                        properties: { required: { type: 'boolean' } },
                        required: ['required'],
                      },
                    },
                    required: ['credential'],
                  },
                },
              },
            },
          },
        },
      },
    },
  };
  assert.doesNotThrow(() => assertOpenApiRequiredDeclarations(propertyNamedRequired));
  for (const required of [[], null, undefined, 'name', {}, true, false, [123], ['name', 'name']])
    assert.throws(() => assertOpenApiRequiredDeclarations(document(required)), /required/);
});

test('Swagger documents every runtime route without changing validation and protects Try It Out', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  const origin = 'http://localhost:5280';
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const auth = new Auth(database);
    const password = randomUUID();
    await auth.register('swagger@example.test', password);
    const token = await auth.login('swagger@example.test', password);
    assert.ok(token);
    const session = await auth.session(token);
    assert.ok(session);
    const cookie = `careerscope_v2_session=${token}`;
    const headers = { cookie, origin, 'x-csrf-token': session.csrf };
    const otherPassword = randomUUID();
    await auth.register('photo-other-owner@example.test', otherPassword);
    const otherToken = await auth.login('photo-other-owner@example.test', otherPassword);
    assert.ok(otherToken);
    const otherSession = await auth.session(otherToken);
    assert.ok(otherSession);
    const otherHeaders = {
      cookie: `careerscope_v2_session=${otherToken}`,
      origin,
      'x-csrf-token': otherSession.csrf,
    };
    for (const capability of ['disabled', 'storage', 'cancellation'] as const) {
      const routes = new Map<string, FastifySchema | undefined>();
      const observe = (message: unknown) => {
        const { fastify } = message as { fastify: FastifyInstance };
        fastify.addHook('onRoute', (route) => {
          for (const method of [route.method].flat()) {
            if (method !== 'HEAD' && !route.url.startsWith('/api/docs'))
              routes.set(
                `${method.toLowerCase()} ${route.url.replace(/:([a-zA-Z]+)/g, '{$1}')}`,
                route.schema,
              );
          }
        });
      };
      const initialization = channel('fastify.initialization');
      initialization.subscribe(observe);
      let app: Awaited<ReturnType<typeof createApp>>;
      const unexpectedStorage = async (): Promise<never> => {
        throw new Error('No object IO expected');
      };
      try {
        app = await createApp(database, origin, async () => true, {
          registrationEnabled: capability === 'cancellation',
          ...(capability === 'disabled'
            ? {}
            : {
                resumeStorage: {
                  bucket: 'synthetic-swagger',
                  initialize: unexpectedStorage,
                  put: unexpectedStorage,
                  get: unexpectedStorage,
                  recoverVersion: unexpectedStorage,
                  delete: unexpectedStorage,
                  ...(capability === 'cancellation' ? { cancelUpload: unexpectedStorage } : {}),
                },
              }),
        });
        await app.ready();
      } finally {
        initialization.unsubscribe(observe);
      }
      try {
        for (const url of [
          '/api/docs',
          '/api/docs/',
          '/api/docs/json',
          '/api/docs/yaml',
          '/api/docs/static/index.html',
          '/api/docs/static/swagger-initializer.js',
          '/api/docs/static/swagger-ui.css',
          '/api/docs/static/swagger-ui-bundle.js',
          '/api/docs/static/swagger-ui-standalone-preset.js',
          '/api/docs/static/oauth2-redirect.html',
          '/api/docs/static/missing.js',
          '/api/docs/static/%2e%2e/package.json',
        ]) {
          for (const method of ['GET', 'HEAD'] as const) {
            assert.equal((await app.inject({ method, url })).statusCode, 401, `${method} ${url}`);
            assert.equal(
              (
                await app.inject({
                  method,
                  url,
                  headers: { cookie: 'careerscope_v2_session=invalid' },
                })
              ).statusCode,
              401,
            );
          }
        }
        const result = await app.inject({ url: '/api/docs/json', headers: { cookie } });
        assert.equal(result.statusCode, 200);
        assert.equal(result.headers['cache-control'], 'no-store');
        const spec = result.json();
        assertOpenApiRequiredDeclarations(spec);
        const malformedSpec = structuredClone(spec);
        malformedSpec.paths['/api/profile'].put.requestBody.content[
          'application/json'
        ].schema.properties.profile.properties.application.required = [];
        assert.throws(() => assertOpenApiRequiredDeclarations(malformedSpec), /required/);
        assert.equal(spec.openapi, '3.0.3');
        assert.equal(
          spec.paths['/api/profile/photo'].put.requestBody.content['image/png'].schema.format,
          'binary',
        );
        // /api/health deliberately reports no version, so compare with the API package version it is read from.
        const apiPackage = JSON.parse(
          readFileSync(new URL('../../apps/api/package.json', import.meta.url), 'utf8'),
        ) as { version: string };
        assert.equal(spec.info.version, apiPackage.version);
        assert.equal('version' in (await app.inject('/api/health')).json(), false);
        assert.deepEqual(spec.servers, [{ url: '/' }]);
        assert.equal(spec.components.securitySchemes.session.name, 'careerscope_v2_session');
        const scoringVersion =
          spec.paths['/api/leads'].get.responses['200'].content['application/json'].schema
            .properties.items.items.properties.data.properties.match.properties.scoringVersion;
        assert.equal(scoringVersion.type, 'string');
        assert.equal(scoringVersion.nullable, true);
        assert.ok(
          spec.paths['/api/leads'].get.responses['200'].content[
            'application/json'
          ].schema.properties.items.items.properties.data.properties.match.required.includes(
            'scoringVersion',
          ),
        );
        const documented = Object.entries(spec.paths).flatMap(([url, methods]) =>
          Object.keys(methods as object).map((method) => `${method} ${url}`),
        );
        assert.ok(routes.size >= 30);
        assert.deepEqual(documented.sort(), [...routes.keys()].sort());
        for (const [route, schema] of routes) {
          assert.equal(schema?.body, undefined, route);
          assert.equal(schema?.response, undefined, route);
          assert.equal(schema?.params, undefined, route);
          assert.equal(schema?.querystring, undefined, route);
        }
        for (const methods of Object.values(spec.paths)) {
          for (const operation of Object.values(
            methods as Record<string, { summary: string; responses: Record<string, unknown> }>,
          )) {
            assert.ok(operation.summary.length > 5);
            assert.ok(operation.responses['500']);
            // Redirect-only authentication routes
            // truthfully document 302 rather than inventing a JSON 200. A
            // 2xx response is required for ordinary operations; a documented
            // 3xx is the successful terminal response for redirect routes.
            assert.ok(
              Object.keys(operation.responses).some(
                (code) => code.startsWith('2') || code.startsWith('3'),
              ),
            );
          }
        }
        assert.deepEqual(spec.paths['/api/health'].get.security, []);
        assert.deepEqual(spec.paths['/api/profile'].put.security, [{ session: [], csrf: [] }]);
        assert.ok(
          spec.paths['/api/searches/{id}/events'].get.responses['200'].content['text/event-stream'],
        );
        assert.ok(spec.paths['/api/resumes'].post.requestBody.content['application/octet-stream']);
        assert.equal(spec.paths['/api/resumes/{id}/cancel'].post.requestBody.required, false);
        assert.ok(spec.paths['/api/resumes'].post.responses['507']);
        assert.deepEqual(
          spec.paths['/api/resumes/{id}'].get.responses['200'].content['application/json'].schema
            .properties.result.oneOf[0],
          { type: 'object', nullable: true, enum: [null] },
        );
        assert.ok(
          spec.paths['/api/searches'].post.parameters.some(
            (parameter: { name: string; required: boolean }) =>
              parameter.name === 'idempotency-key' && parameter.required,
          ),
        );
        assert.deepEqual(
          spec.paths['/api/leads/{id}'].put.requestBody.content['application/json'].schema
            .properties.status.enum,
          ['saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn', 'archived'],
        );
        assert.match(
          spec.paths['/api/resumes'].post.description,
          capability === 'disabled' ? /Uploads disabled/ : /Uploads enabled/,
        );
        assert.match(
          spec.paths['/api/resumes/{id}/cancel'].post.description,
          capability === 'cancellation' ? /Cancellation enabled/ : /Cancellation disabled/,
        );
        assert.equal(spec.paths['/api/register'], undefined);
        for (const secret of [token, session.csrf, password, 'swagger@example.test'])
          assert.equal(result.body.includes(secret), false);

        const ui = await app.inject({ url: '/api/docs/', headers: { cookie } });
        assert.equal(ui.statusCode, 200);
        assert.match(ui.body, /swagger-ui/);
        const csp = String(ui.headers['content-security-policy']);
        assert.match(csp, /connect-src 'self'/);
        assert.match(csp, /script-src 'self';/);
        assert.match(csp, /frame-ancestors 'none'/);
        assert.doesNotMatch(csp, /unsafe-eval|validator\.swagger|https:/);
        for (const url of [
          '/api/docs/static/swagger-ui.css',
          '/api/docs/static/swagger-ui-bundle.js',
          '/api/docs/static/swagger-ui-standalone-preset.js',
        ]) {
          const asset = await app.inject({ url, headers: { cookie } });
          assert.equal(asset.statusCode, 200, url);
          assert.equal(asset.headers['cache-control'], 'no-store', url);
        }
        assert.equal(
          (await app.inject({ url: '/api/docs/yaml', headers: { cookie } })).statusCode,
          200,
        );
        const profile = await app.inject({ url: '/api/profile', headers: { cookie } });
        assert.match(String(profile.headers['content-security-policy']), /default-src 'none'/);
        assert.doesNotMatch(
          String(profile.headers['content-security-policy']),
          /connect-src|style-src-attr/,
        );
        assert.deepEqual(profile.json(), {
          revision: 0,
          profile: null,
          updatedAt: null,
          scheduledDiscoveryEnabled: false,
        });
        assert.equal((await app.inject({ url: '/api/profile/photo' })).statusCode, 401);
        assert.equal(
          (
            await app.inject({
              method: 'PUT',
              url: '/api/profile/photo',
              headers: { origin, 'content-type': 'image/png' },
              payload: Buffer.from('unauthenticated'),
            })
          ).statusCode,
          401,
        );
        assert.equal(
          (await app.inject({ method: 'DELETE', url: '/api/profile/photo', headers: { origin } }))
            .statusCode,
          401,
        );
        assert.equal(
          (
            await app.inject({
              method: 'PUT',
              url: '/api/profile/photo',
              headers: { cookie, origin, 'content-type': 'image/png' },
              payload: Buffer.from('denied'),
            })
          ).statusCode,
          403,
        );
        assert.equal(
          (
            await app.inject({
              method: 'PUT',
              url: '/api/profile/photo',
              headers: { ...headers, 'content-type': 'image/svg+xml' },
              payload: Buffer.from('<svg/>'),
            })
          ).statusCode,
          415,
        );
        const invalidPhoto = await app.inject({
          method: 'PUT',
          url: '/api/profile/photo',
          headers: { ...headers, 'content-type': 'image/png' },
          payload: Buffer.from('not an image'),
        });
        assert.equal(invalidPhoto.statusCode, 400);
        assert.equal((await app.inject({ url: '/api/profile/photo', headers })).statusCode, 204);
        const picture = Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==',
          'base64',
        );
        const uploadPhoto = await app.inject({
          method: 'PUT',
          url: '/api/profile/photo',
          headers: { ...headers, 'content-type': 'image/png' },
          payload: picture,
        });
        assert.equal(uploadPhoto.statusCode, 204);
        const photo = await app.inject({ url: '/api/profile/photo', headers });
        assert.equal(photo.statusCode, 200);
        assert.equal(photo.headers['content-type'], 'image/webp');
        assert.equal(photo.headers['x-content-type-options'], 'nosniff');
        assert.equal(photo.headers['cache-control'], 'no-store');
        assert.ok(photo.rawPayload.subarray(0, 4).equals(Buffer.from('RIFF')));
        const originalImage = Buffer.from(photo.rawPayload);
        assert.equal(
          (await app.inject({ url: '/api/profile/photo', headers: otherHeaders })).statusCode,
          204,
        );
        const otherPicture = await sharp({
          create: {
            width: 2,
            height: 2,
            channels: 3,
            background: { r: 220, g: 20, b: 30 },
          },
        })
          .png()
          .toBuffer();
        assert.equal(
          (
            await app.inject({
              method: 'PUT',
              url: '/api/profile/photo',
              headers: { ...otherHeaders, 'content-type': 'image/png' },
              payload: otherPicture,
            })
          ).statusCode,
          204,
        );
        const otherPhoto = await app.inject({ url: '/api/profile/photo', headers: otherHeaders });
        assert.equal(otherPhoto.statusCode, 200);
        assert.notDeepEqual(otherPhoto.rawPayload, originalImage);
        assert.deepEqual(
          (await app.inject({ url: '/api/profile/photo', headers })).rawPayload,
          originalImage,
          'owner B upload must not replace owner A picture',
        );
        assert.equal(
          (await app.inject({ method: 'DELETE', url: '/api/profile/photo', headers: otherHeaders }))
            .statusCode,
          204,
        );
        assert.equal(
          (await app.inject({ url: '/api/profile/photo', headers: otherHeaders })).statusCode,
          204,
        );
        assert.deepEqual(
          (await app.inject({ url: '/api/profile/photo', headers })).rawPayload,
          originalImage,
          'owner B delete must not remove owner A picture',
        );
        const profileAfterPhoto = await app.inject({ url: '/api/profile', headers });
        assert.deepEqual(profileAfterPhoto.json(), profile.json());
        assert.equal(
          (await app.inject({ method: 'DELETE', url: '/api/profile/photo', headers })).statusCode,
          204,
        );
        assert.equal((await app.inject({ url: '/api/profile/photo', headers })).statusCode, 204);

        const initializer = await app.inject({
          url: '/api/docs/static/swagger-initializer.js',
          headers: { cookie },
        });
        let config:
          | {
              requestInterceptor: (
                request: Record<string, unknown>,
              ) => Promise<{ headers: Record<string, string>; credentials: string }>;
              persistAuthorization: boolean;
              validatorUrl: unknown;
              queryConfigEnabled: boolean;
              showMutatedRequest: boolean;
            }
          | undefined;
        const bundle = Object.assign(
          (value: typeof config) => {
            config = value;
            return { initOAuth() {} };
          },
          { presets: { apis: {} }, plugins: { DownloadUrl: {} } },
        );
        let sessionBody: unknown = { authenticated: true, csrf: session.csrf };
        let fetchCount = 0;
        const browser = {
          window: { location: { origin, href: `${origin}/api/docs/` }, onload: () => {} },
          URL,
          document: { createElement: () => ({ href: '' }) },
          SwaggerUIBundle: bundle,
          SwaggerUIStandalonePreset: {},
          fetch: async (
            url: string,
            options: { credentials: string; cache: string; redirect: string },
          ) => {
            assert.equal(url, '/api/session');
            assert.equal(options.credentials, 'same-origin');
            assert.equal(options.cache, 'no-store');
            assert.equal(options.redirect, 'error');
            fetchCount++;
            return { ok: true, json: async () => sessionBody };
          },
        };
        runInNewContext(initializer.body, browser);
        browser.window.onload();
        assert.ok(config);
        assert.equal(config.persistAuthorization, false);
        assert.equal(config.validatorUrl, null);
        assert.equal(config.queryConfigEnabled, false);
        assert.equal(config.showMutatedRequest, false);
        const request = await config.requestInterceptor({
          url: '/api/account/sessions/revoke-others',
          method: 'POST',
          headers: {},
        });
        assert.equal(request.credentials, 'same-origin');
        assert.equal(request.headers['x-csrf-token'], session.csrf);
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/account/sessions/revoke-others',
              headers: { cookie, origin, ...request.headers },
              payload: {},
            })
          ).statusCode,
          204,
        );
        const readsBefore = fetchCount;
        await config.requestInterceptor({ url: '/api/profile', method: 'GET', headers: {} });
        await config.requestInterceptor({ url: '/api/login', method: 'POST', headers: {} });
        assert.equal(fetchCount, readsBefore);
        await assert.rejects(
          config.requestInterceptor({
            url: 'https://other.example/api/profile',
            method: 'POST',
            headers: {},
          }),
          /same-origin/,
        );
        await assert.rejects(
          config.requestInterceptor({ url: '/outside', method: 'POST', headers: {} }),
          /same-origin/,
        );
        for (const malformed of [
          { authenticated: false },
          { authenticated: true },
          { authenticated: true, csrf: 123 },
          { authenticated: true, csrf: '' },
        ]) {
          sessionBody = malformed;
          await assert.rejects(
            config.requestInterceptor({ url: '/api/logout', method: 'POST', headers: {} }),
            /Sign in again/,
          );
        }
        for (const invalidHeaders of [
          { cookie, origin },
          { cookie, origin, 'x-csrf-token': 'wrong' },
          { cookie, 'x-csrf-token': session.csrf },
          { cookie, origin: 'https://other.example', 'x-csrf-token': session.csrf },
        ]) {
          assert.equal(
            (
              await app.inject({
                method: 'POST',
                url: '/api/account/sessions/revoke-others',
                headers: invalidHeaders,
                payload: {},
              })
            ).statusCode,
            403,
          );
        }
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/account/sessions/revoke-others',
              headers,
              payload: { extra: true },
            })
          ).statusCode,
          400,
        );
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: '/api/account/sessions/revoke-others',
              headers: { ...headers, 'content-type': 'application/json' },
              payload: '{',
            })
          ).statusCode,
          400,
        );
        const resumes = await app.inject({ url: '/api/resumes', headers });
        assert.equal(resumes.statusCode, 200);
        assert.equal(resumes.json().enabled, capability !== 'disabled');
        const missingId = randomUUID();
        assert.equal(
          (await app.inject({ url: `/api/resumes/${missingId}`, headers })).statusCode,
          capability === 'disabled' ? 503 : 404,
        );
        assert.equal(
          (
            await app.inject({
              method: 'POST',
              url: `/api/resumes/${missingId}/cancel`,
              headers,
              payload: {},
            })
          ).statusCode,
          capability === 'cancellation' ? 404 : 503,
        );
      } finally {
        await app.close();
      }
    }
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('market and pipeline HTTP routes preserve evidence, query bounds and owner isolation', async (context) => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  const origin = 'http://localhost:5280';
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const ownerId = randomUUID();
    const otherOwnerId = randomUUID();
    const password = randomUUID();
    const hash = await passwordHash(password);
    await database.db.insert(users).values(
      [ownerId, otherOwnerId].map((id) => ({
        id,
        email: `${id}@example.test`,
        passwordHash: hash,
      })),
    );
    const app = await createApp(database, origin, async () => true);
    try {
      const login = async (id: string) => {
        const response = await app.inject({
          method: 'POST',
          url: '/api/login',
          headers: { origin },
          payload: { email: `${id}@example.test`, password },
        });
        assert.equal(response.statusCode, 200);
        const cookie = response.cookies.find((entry) => entry.name === 'careerscope_v2_session');
        assert.ok(cookie);
        return { [cookie.name]: cookie.value };
      };
      const cookies = await login(ownerId);
      const otherCookies = await login(otherOwnerId);
      const get = async (url: string, sessionCookies = cookies) => {
        const response = await app.inject({ method: 'GET', url, cookies: sessionCookies });
        assert.equal(response.statusCode, 200, url);
        assert.equal(response.headers['cache-control'], 'no-store');
        return response.json();
      };
      const denied = async (url: string) => {
        // Annotated, not inferred: `[{}, { careerscope_v2_session: 'invalid' }]`
        // infers as a union that Fastify's inject options reject, and the
        // resulting error cascaded into `response` typing as the un-awaited
        // Chain — which is why statusCode/json/headers below were all errors
        // rather than checked. The assertions ran; nothing type-checked them.
        const variants: Record<string, string>[] = [{}, { careerscope_v2_session: 'invalid' }];
        for (const sessionCookies of variants) {
          const response = await app.inject({ url, cookies: sessionCookies });
          assert.equal(response.statusCode, 401, url);
          assert.equal(response.json().message, 'Authentication required');
          assert.equal(typeof response.json().requestId, 'string');
          assert.equal(response.headers['cache-control'], 'no-store');
        }
      };
      for (const url of ['/api/market/postings', '/api/market/companies', '/api/pipeline/stalled'])
        assert.deepEqual(await get(url), { entries: [] });
      assert.deepEqual(await get('/api/pipeline'), { stages: [], stalledActive: 0 });

      const clock = (await database.pool.query<{ now: Date }>('SELECT now() AS now')).rows[0]!;
      const ago = (days: number) =>
        new Date(clock.now.getTime() - (days + 0.5) * 86_400_000).toISOString();
      const longOpen = {
        fingerprint: 'shared-posting',
        title: 'Backend Engineer',
        company: 'Synthetic Acme',
        sightings: 4,
        repostCount: 0,
        firstSeenAt: ago(35),
        lastSeenAt: ago(0),
        firstPostedAt: ago(90),
        daysOpen: 90,
        daysTracked: 35,
        signals: ['long_open', 'persistent'],
      };
      const reposted = {
        ...longOpen,
        fingerprint: 'reposted',
        sightings: 2,
        repostCount: 1,
        firstSeenAt: ago(5),
        firstPostedAt: ago(10),
        daysOpen: 10,
        daysTracked: 5,
        signals: ['reposted'],
      };
      const fresh = {
        ...longOpen,
        fingerprint: 'fresh',
        sightings: 1,
        firstSeenAt: ago(0),
        firstPostedAt: ago(1),
        daysOpen: 1,
        daysTracked: 0,
        signals: ['recently_posted', 'first_sighting'],
      };
      const undated = {
        ...fresh,
        fingerprint: 'undated',
        company: 'Synthetic Other',
        firstPostedAt: null,
        daysOpen: null,
        signals: ['first_sighting'],
      };
      const foreign = {
        ...longOpen,
        company: 'Foreign Company',
        title: 'Foreign Role',
        sightings: 9,
        repostCount: 3,
        signals: ['reposted', 'long_open', 'persistent'],
      };
      const foreignOnly = { ...foreign, fingerprint: 'foreign-only' };
      for (const [id, evidence] of [
        ...[longOpen, reposted, fresh, undated, { ...undated, fingerprint: 'undated-second' }].map(
          (entry) => [ownerId, entry] as const,
        ),
        [otherOwnerId, foreign] as const,
        [otherOwnerId, foreignOnly] as const,
      ]) {
        await database.pool.query(
          `INSERT INTO job_sightings
            (owner_id, fingerprint, title, company, sightings, repost_count,
             first_seen_at, last_seen_at, first_posted_at, last_posted_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)`,
          [
            id,
            evidence.fingerprint,
            evidence.title,
            evidence.company,
            evidence.sightings,
            evidence.repostCount,
            evidence.firstSeenAt,
            evidence.lastSeenAt,
            evidence.firstPostedAt,
          ],
        );
      }
      const lead = async (
        id: string,
        fingerprint: string,
        status: string,
        days: number,
        notes = '',
      ) => {
        const entry = {
          id: randomUUID(),
          fingerprint,
          status,
          hasNotes: notes !== '',
          statusChangedAt: ago(days),
          daysSinceChange: days,
          title: 'Synthetic Engineer',
          company: id === ownerId ? 'Synthetic Acme' : 'Foreign Company',
        };
        await database.pool.query(
          `INSERT INTO saved_leads
            (id, owner_id, fingerprint, data, status, status_changed_at, notes)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
          [
            entry.id,
            id,
            fingerprint,
            JSON.stringify({ title: entry.title, company: entry.company }),
            status,
            entry.statusChangedAt,
            notes,
          ],
        );
        return entry;
      };
      const applied = await lead(
        ownerId,
        'shared-posting',
        'applied',
        40,
        'Private synthetic note',
      );
      const interviewing = await lead(ownerId, 'interview', 'interviewing', 30);
      const saved = await lead(ownerId, 'fresh-lead', 'saved', 2);
      const oldest = await lead(ownerId, 'old-lead', 'saved', 400);
      await lead(ownerId, 'rejected', 'rejected', 90);
      await lead(ownerId, 'archived', 'archived', 90);
      const foreignLead = await lead(
        otherOwnerId,
        'shared-posting',
        'applied',
        120,
        'Foreign note',
      );

      await context.test(
        'GET /api/market/postings filters, limits and isolates evidence',
        async () => {
          const url = '/api/market/postings';
          await denied(url);
          const expected = { entries: [longOpen, reposted] };
          assert.deepEqual(await get(url), expected);
          assert.deepEqual(await get(`${url}?limit=1`), { entries: [longOpen] });
          assert.deepEqual(await get(`${url}?limit=1.9`), { entries: [longOpen] });
          for (const limit of ['nonsense', '0', '-1', 'Infinity', '1&limit=2'])
            assert.deepEqual(await get(`${url}?limit=${limit}`), expected);
          assert.deepEqual(await get(`${url}?ownerId=${otherOwnerId}`), expected);
          const other = await get(url, otherCookies);
          assert.deepEqual(
            other.entries.sort((left: { fingerprint: string }, right: { fingerprint: string }) =>
              left.fingerprint.localeCompare(right.fingerprint),
            ),
            [foreignOnly, foreign],
          );
        },
      );

      await context.test(
        'GET /api/market/postings/:fingerprint validates and isolates lookup',
        async () => {
          const url = '/api/market/postings/shared-posting';
          await denied(url);
          assert.deepEqual(await get(url), longOpen);
          assert.deepEqual(await get(url, otherCookies), foreign);
          assert.deepEqual(await get(`${url}?ownerId=${otherOwnerId}`), longOpen);
          assert.deepEqual(await get('/api/market/postings/fresh'), fresh);
          assert.deepEqual(await get('/api/market/postings/undated'), undated);
          assert.deepEqual(
            await get('/api/market/postings/foreign-only', otherCookies),
            foreignOnly,
          );
          const missing = await app.inject({ url: '/api/market/postings/missing', cookies });
          const hidden = await app.inject({ url: '/api/market/postings/foreign-only', cookies });
          for (const response of [missing, hidden]) {
            assert.equal(response.statusCode, 404);
            assert.equal(response.json().message, 'No sightings recorded for this posting');
          }
          const invalid = await app.inject({ url: '/api/market/postings/%E0%A4%A', cookies });
          assert.equal(invalid.statusCode, 400);
        },
      );

      await context.test(
        'GET /api/market/companies aggregates only the session owner',
        async () => {
          const url = '/api/market/companies';
          await denied(url);
          const entries = [
            {
              company: 'Synthetic Acme',
              postings: 3,
              reposts: 1,
              mostSightings: 4,
              averageDaysOpen: 34,
              lastSeenAt: ago(0),
            },
            {
              company: 'Synthetic Other',
              postings: 2,
              reposts: 0,
              mostSightings: 1,
              averageDaysOpen: null,
              lastSeenAt: ago(0),
            },
          ];
          assert.deepEqual(await get(url), { entries });
          assert.deepEqual(await get(`${url}?limit=1`), { entries: entries.slice(0, 1) });
          for (const limit of ['nonsense', '0', '-1', 'Infinity', '1&limit=2'])
            assert.deepEqual(await get(`${url}?limit=${limit}`), { entries });
          assert.deepEqual(await get(`${url}?ownerId=${otherOwnerId}`), { entries });
          assert.deepEqual(await get(url, otherCookies), {
            entries: [
              {
                company: 'Foreign Company',
                postings: 2,
                reposts: 6,
                mostSightings: 9,
                averageDaysOpen: 90,
                lastSeenAt: ago(0),
              },
            ],
          });
        },
      );

      await context.test(
        'GET /api/pipeline counts stages without treating finished work as active',
        async () => {
          const url = '/api/pipeline';
          await denied(url);
          const expected = {
            stages: [
              { status: 'applied', count: 1, oldestDays: 40, stalled: 1 },
              { status: 'archived', count: 1, oldestDays: 90, stalled: 1 },
              { status: 'interviewing', count: 1, oldestDays: 30, stalled: 1 },
              { status: 'rejected', count: 1, oldestDays: 90, stalled: 1 },
              { status: 'saved', count: 2, oldestDays: 400, stalled: 1 },
            ],
            stalledActive: 3,
          };
          assert.deepEqual(await get(url), expected);
          assert.deepEqual(await get(`${url}?ownerId=${otherOwnerId}&days=nonsense`), expected);
          assert.deepEqual(await get(url, otherCookies), {
            stages: [{ status: 'applied', count: 1, oldestDays: 120, stalled: 1 }],
            stalledActive: 1,
          });
        },
      );

      await context.test(
        'GET /api/pipeline/stalled bounds queries and omits private notes',
        async () => {
          const url = '/api/pipeline/stalled';
          await denied(url);
          const expected = { entries: [oldest, applied, interviewing] };
          assert.deepEqual(await get(url), expected);
          assert.deepEqual(await get(`${url}?limit=1`), { entries: [oldest] });
          assert.deepEqual(await get(`${url}?days=35`), { entries: [oldest, applied] });
          assert.deepEqual(await get(`${url}?days=365`), { entries: [oldest] });
          assert.deepEqual(await get(`${url}?days=9999`), { entries: [oldest] });
          assert.deepEqual(await get(`${url}?days=-1`), {
            entries: [oldest, applied, interviewing, saved],
          });
          for (const days of ['nonsense', '0', '1&days=2'])
            assert.deepEqual(await get(`${url}?days=${days}`), expected);
          for (const limit of ['nonsense', '0', '-1', 'Infinity', '1&limit=2'])
            assert.deepEqual(await get(`${url}?limit=${limit}`), expected);
          assert.deepEqual(await get(`${url}?ownerId=${otherOwnerId}`), expected);
          assert.deepEqual(await get(url, otherCookies), { entries: [foreignLead] });
        },
      );
    } finally {
      await app.close();
    }
  } finally {
    await database.pool.end();
    await admin.pool.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.pool.end();
  }
});

test('global resume reservation budgets serialize across owners and preserve retries', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const owners = [randomUUID(), randomUUID(), randomUUID()];
    for (const owner of owners) {
      await database.pool.query(
        'INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)',
        [owner, `${owner}@example.test`, 'synthetic-not-a-login'],
      );
    }
    const uploads = new ResumeUploadRepository(database);
    const metadata = { sha256: 'a'.repeat(64), bytes: 100, contentType: 'application/pdf' };
    const seed = (count: number, bytes: number) =>
      database.pool.query(
        `
      WITH rows AS (
        SELECT gen_random_uuid() AS id, series FROM generate_series(1, $4) AS series
      )
      INSERT INTO resume_uploads
        (id, owner_id, idempotency_key, bucket, sha256, bytes, content_type, version_group_id)
      SELECT id, $1, 'synthetic-budget-' || series, 'synthetic-resumes', $2, $3, 'application/pdf', id
      FROM rows`,
        [owners[0], metadata.sha256, bytes, count],
      );
    await seed(999, 100);
    const countRace = await Promise.allSettled(
      owners
        .slice(1)
        .map((owner) => uploads.reserve(owner!, 'count-boundary', 'synthetic-resumes', metadata)),
    );
    assert.equal(countRace.filter((result) => result.status === 'fulfilled').length, 1);
    const countRejection = countRace.find((result) => result.status === 'rejected');
    assert.ok(countRejection?.status === 'rejected');
    assert.ok(countRejection.reason instanceof ResumeStorageLimit);
    const winner = countRace.find((result) => result.status === 'fulfilled');
    assert.ok(winner?.status === 'fulfilled');
    assert.equal(
      (await uploads.reserve(winner.value.ownerId, 'count-boundary', 'synthetic-resumes', metadata))
        .id,
      winner.value.id,
    );
    assert.equal(
      (await database.pool.query('SELECT count(*) FROM resume_uploads')).rows[0].count,
      '1000',
    );
    const auth = new Auth(database);
    const password = randomUUID();
    await auth.register('capacity@example.test', password);
    const token = await auth.login('capacity@example.test', password);
    assert.ok(token);
    const session = await auth.session(token);
    assert.ok(session);
    let storageCalls = 0;
    const unexpectedStorage = async (): Promise<never> => {
      storageCalls += 1;
      throw new Error('Capacity must reject before storage IO');
    };
    const origin = 'http://localhost:5280';
    const app = await createApp(database, origin, async () => true, {
      resumeStorage: {
        bucket: 'synthetic-resumes',
        initialize: unexpectedStorage,
        put: unexpectedStorage,
        get: unexpectedStorage,
        recoverVersion: unexpectedStorage,
        delete: unexpectedStorage,
      },
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/resumes',
        headers: {
          origin,
          cookie: `careerscope_v2_session=${token}`,
          'x-csrf-token': session.csrf,
          'content-type': 'application/octet-stream',
          'idempotency-key': 'capacity-denied',
        },
        payload: Buffer.from('%PDF-1.7 synthetic capacity document'),
      });
      assert.equal(response.statusCode, 507);
      assert.equal(response.json().message, 'Resume storage capacity reached');
      assert.equal(storageCalls, 0);
      assert.equal(
        (await database.pool.query('SELECT count(*) FROM resume_uploads')).rows[0].count,
        '1000',
      );
    } finally {
      await app.close();
    }
    await assert.rejects(
      uploads.reserve(winner.value.ownerId, 'count-boundary', 'synthetic-resumes', {
        ...metadata,
        bytes: 101,
      }),
      ResumeConflict,
    );
    await database.pool.query(
      "DELETE FROM resume_uploads WHERE idempotency_key LIKE 'synthetic-budget-%'",
    );
    await uploads.reserve(owners[1]!, 'capacity-released', 'synthetic-resumes', metadata);
    await database.pool.query('DELETE FROM resume_uploads');
    await seed(204, 5 * 1024 * 1024);
    const bytesRace = await Promise.allSettled(
      owners.slice(1).map((owner) =>
        uploads.reserve(owner!, 'bytes-boundary', 'synthetic-resumes', {
          ...metadata,
          bytes: 3 * 1024 * 1024,
        }),
      ),
    );
    assert.equal(bytesRace.filter((result) => result.status === 'fulfilled').length, 1);
    const bytesRejection = bytesRace.find((result) => result.status === 'rejected');
    assert.ok(bytesRejection?.status === 'rejected');
    assert.ok(bytesRejection.reason instanceof ResumeStorageLimit);
    assert.equal(
      Number(
        (await database.pool.query('SELECT sum(bytes) AS bytes FROM resume_uploads')).rows[0].bytes,
      ),
      1023 * 1024 * 1024,
    );
    const exactMetadata = { ...metadata, bytes: 1024 * 1024 };
    const exact = await uploads.reserve(
      owners[1]!,
      'exact-byte-ceiling',
      'synthetic-resumes',
      exactMetadata,
    );
    assert.equal(
      Number(
        (await database.pool.query('SELECT sum(bytes) AS bytes FROM resume_uploads')).rows[0].bytes,
      ),
      1024 * 1024 * 1024,
    );
    assert.equal(
      (await uploads.reserve(owners[1]!, 'exact-byte-ceiling', 'synthetic-resumes', exactMetadata))
        .id,
      exact.id,
    );
    await assert.rejects(
      uploads.reserve(owners[2]!, 'one-byte-over', 'synthetic-resumes', { ...metadata, bytes: 1 }),
      ResumeStorageLimit,
    );
    await database.pool.query('DELETE FROM resume_uploads WHERE id = $1', [exact.id]);
    await uploads.reserve(owners[2]!, 'one-byte-over', 'synthetic-resumes', {
      ...metadata,
      bytes: 1,
    });
    assert.equal(
      Number(
        (await database.pool.query('SELECT sum(bytes) AS bytes FROM resume_uploads')).rows[0].bytes,
      ),
      1023 * 1024 * 1024 + 1,
    );
    assert.equal(
      (await database.pool.query('SELECT count(*) FROM outbox_events')).rows[0].count,
      '0',
    );
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('revoke-others serializes with login and enforces CSRF, origin and rate limits', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const auth = new Auth(database);
    const password = randomUUID();
    await auth.register('security@example.test', password);
    await auth.register('other@example.test', password);
    const original = await auth.login('security@example.test', password);
    const other = await auth.login('other@example.test', password);
    assert.ok(original);
    assert.ok(other);
    assert.ok(await auth.session(original));
    const activePassword = password;
    const activeToken = original;
    let admission: 'allow' | 'deny' | 'offline' = 'allow';
    const origin = 'http://localhost:5280';
    const app = await createApp(database, origin, async () => {
      if (admission === 'offline') throw new Error('Synthetic throttle failure');
      return admission === 'allow';
    });
    try {
      const current = await auth.session(activeToken);
      assert.ok(current);
      const headers = {
        origin,
        cookie: `careerscope_v2_session=${activeToken}`,
        'x-csrf-token': current.csrf,
      };
      const secondToken = await auth.login('security@example.test', activePassword);
      assert.ok(secondToken);
      const revoke = (overrides = {}) =>
        app.inject({
          method: 'POST',
          url: '/api/account/sessions/revoke-others',
          headers,
          payload: {},
          ...overrides,
        });
      assert.equal((await revoke({ headers: { origin } })).statusCode, 401);
      assert.equal(
        (await revoke({ headers: { ...headers, origin: 'https://foreign.example.test' } }))
          .statusCode,
        403,
      );
      assert.equal((await revoke({ headers: { ...headers, 'x-csrf-token': '' } })).statusCode, 403);
      assert.equal((await revoke({ payload: { ownerId: randomUUID() } })).statusCode, 400);
      admission = 'deny';
      assert.equal((await revoke()).statusCode, 429);
      admission = 'offline';
      assert.equal((await revoke()).statusCode, 503);
      assert.ok(await auth.session(secondToken));
      admission = 'allow';
      assert.equal(await auth.revokeOtherSessions(randomUUID(), activeToken), false);
      assert.equal((await revoke()).statusCode, 204);
      assert.ok(await auth.session(activeToken));
      assert.ok(await auth.session(other));
      assert.equal(await auth.session(secondToken), null);
      assert.equal(await auth.revokeOtherSessions(current.ownerId, secondToken), false);
      assert.equal((await revoke()).statusCode, 204);
      for (const firstOperation of ['revoke', 'login'] as const) {
        const older = await auth.login('security@example.test', activePassword);
        assert.ok(older);
        const gate = await database.pool.connect();
        const operations: Promise<unknown>[] = [];
        const waitFor = async (query: string, parameters: unknown[] = []) => {
          // Generous deadline: the barrier state is deterministic once both
          // operations are in flight, but a loaded CI runner can take longer
          // than a few seconds to schedule them (CI #1197 integration flake).
          const deadline = Date.now() + 30_000;
          while (Date.now() < deadline) {
            if ((await database.pool.query<{ ready: boolean }>(query, parameters)).rows[0]?.ready)
              return;
            await delay(25);
          }
          assert.fail('Auth concurrency barrier was not reached');
        };
        await database.pool.query(`
          CREATE FUNCTION test_session_barrier() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN PERFORM pg_advisory_xact_lock(7654322);
            RETURN NEW;
          END $$;
          CREATE TRIGGER test_session_barrier BEFORE ${firstOperation === 'revoke' ? 'UPDATE OF revoked_at' : 'INSERT'} ON sessions
          FOR EACH ROW EXECUTE FUNCTION test_session_barrier();
        `);
        try {
          await gate.query('SELECT pg_advisory_lock(7654322)');
          // Annotated because the conditional's two branches return different
          // promise types and TypeScript could not close the inference, leaving
          // these `any`. The runtime assertions below always ran — `any`
          // disables type checking, not execution — but nothing verified that
          // `firstResult` can be a boolean while `loginToken` must be a string,
          // which is the whole point of the interleaving being tested.
          const first: Promise<boolean | string | null> =
            firstOperation === 'revoke'
              ? auth.revokeOtherSessions(current.ownerId, activeToken)
              : auth.login('security@example.test', activePassword);
          operations.push(first);
          await waitFor(
            "SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype='advisory' AND objid=7654322 AND NOT granted) AS ready",
          );
          const second: Promise<boolean | string | null> =
            firstOperation === 'revoke'
              ? auth.login('security@example.test', activePassword)
              : auth.revokeOtherSessions(current.ownerId, activeToken);
          operations.push(second);
          await waitFor(
            'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND query=$1 AND cardinality(pg_blocking_pids(pid))>0) AS ready',
            [
              firstOperation === 'revoke'
                ? 'SELECT password_hash, suspended_at FROM users WHERE id = $1 FOR UPDATE'
                : 'SELECT id FROM users WHERE id = $1 FOR UPDATE',
            ],
          );
          await gate.query('SELECT pg_advisory_unlock(7654322)');
          const [firstResult, secondResult] = await Promise.all([first, second]);
          const loginToken = firstOperation === 'revoke' ? secondResult : firstResult;
          assert.equal(firstOperation === 'revoke' ? firstResult : secondResult, true);
          assert.equal(typeof loginToken, 'string');
          assert.equal(
            Boolean(await auth.session(loginToken as string)),
            firstOperation === 'revoke',
          );
          assert.ok(await auth.session(activeToken));
          assert.ok(await auth.session(other));
          assert.equal(await auth.session(older), null);
        } finally {
          await gate.query('SELECT pg_advisory_unlock_all()');
          gate.release();
          await Promise.allSettled(operations);
          await database.pool.query(
            'DROP TRIGGER test_session_barrier ON sessions; DROP FUNCTION test_session_barrier()',
          );
        }
      }
    } finally {
      await app.close();
    }
  } finally {
    await database.close();
    // Do not let cleanup manufacture an uncaught client failure that replaces
    // the assertion which brought us here. pool.end() must prove this test owns
    // no remaining connection; a plain DROP fails diagnostically if it does.
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('password account compatibility is atomic while executable API registration stays OTP-only', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const auth = new Auth(database);
    const password = randomUUID();
    await Promise.all([
      auth.register(' First@Example.test ', password),
      auth.register('first@example.test', password),
    ]);
    await auth.register('first@example.test', 'another-synthetic-password');
    await auth.register('second@example.test', password);
    assert.equal((await database.pool.query('SELECT id FROM users')).rowCount, 2);
    assert.equal(await auth.login('first@example.test', 'another-synthetic-password'), null);
    const firstToken = await auth.login('first@example.test', password);
    const secondToken = await auth.login('second@example.test', password);
    assert.ok(firstToken);
    assert.ok(secondToken);
    const first = await auth.session(firstToken);
    const second = await auth.session(secondToken);
    assert.ok(first);
    assert.ok(second);
    assert.notEqual(first.ownerId, second.ownerId);
    const run = await database.createSearch(first.ownerId, 'isolated-account-search', {
      query: 'Synthetic',
      sources: ['remoteok'],
    });
    assert.equal(await database.getSearch(second.ownerId, run.id), undefined);
    await assert.rejects(auth.register('invalid', password));
    await assert.rejects(auth.register('third@example.test', 'short'));
    await assert.rejects(auth.createOwner('third@example.test', password), /already configured/);
    const origin = 'http://localhost:5280';
    const disabled = await createApp(database, origin, async () => true);
    try {
      const response = await disabled.inject({
        method: 'POST',
        url: '/api/register',
        headers: { origin },
        payload: { email: 'third@example.test', password },
      });
      // The retired password-registration route is gone, so an anonymous caller is simply unauthenticated.
      assert.equal(response.statusCode, 401);
      assert.equal((await disabled.inject('/api/session')).json().registrationEnabled, false);
    } finally {
      await disabled.close();
    }
    const configuredWithoutOtp = await createApp(database, origin, async () => true, {
      registrationEnabled: true,
    });
    try {
      assert.equal(
        (await configuredWithoutOtp.inject('/api/session')).json().registrationEnabled,
        false,
        'the registration flag alone cannot activate an incomplete OTP/legal flow',
      );
      const payload = { email: 'third@example.test', password };
      assert.equal(
        (
          await configuredWithoutOtp.inject({
            method: 'POST',
            url: '/api/register',
            headers: { origin },
            payload,
          })
        ).statusCode,
        401,
      );
      assert.equal(
        (
          await configuredWithoutOtp.inject({
            method: 'POST',
            url: '/api/otp/request',
            headers: { origin },
            payload: { email: 'third@example.test', intent: 'sign-up' },
          })
        ).statusCode,
        404,
      );
      assert.equal(
        (await database.pool.query('SELECT id FROM users')).rowCount,
        2,
        'disabled API signup cannot create an account',
      );
    } finally {
      await configuredWithoutOtp.close();
    }
    const directory = await mkdtemp(join(tmpdir(), 'careerscope-upload-api-'));
    const storage = new PrivateFileResumeStorage({ directory, encryptionKey: 'a'.repeat(64) });
    const uploadApp = await createApp(database, origin, async () => true, {
      resumeStorage: storage,
    });
    try {
      await storage.initialize();
      const headers = {
        origin,
        cookie: `careerscope_v2_session=${firstToken}`,
        'x-csrf-token': first.csrf,
        'idempotency-key': 'synthetic-upload-api',
        'content-type': 'application/octet-stream',
      };
      const archive = new JSZip();
      archive.file(
        '[Content_Types].xml',
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      );
      archive.file(
        'word/document.xml',
        '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Synthetic Candidate, React and TypeScript developer with experience building accessible web applications.</w:t></w:r></w:p></w:body></w:document>',
      );
      const payload = await archive.generateAsync({ type: 'nodebuffer' });
      assert.equal(
        (
          await uploadApp.inject({
            method: 'POST',
            url: '/api/resumes',
            headers: { origin, 'content-type': 'application/octet-stream' },
            payload,
          })
        ).statusCode,
        401,
      );
      assert.equal(
        (
          await uploadApp.inject({
            method: 'POST',
            url: '/api/resumes',
            headers: { ...headers, 'x-csrf-token': '' },
            payload,
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await uploadApp.inject({
            method: 'POST',
            url: '/api/resumes',
            headers,
            payload: Buffer.from('invalid'),
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await uploadApp.inject({
            method: 'POST',
            url: '/api/resumes',
            headers,
            payload: Buffer.alloc(5 * 1024 * 1024 + 1),
          })
        ).statusCode,
        413,
      );
      await database.pool
        .query(`CREATE FUNCTION reject_upload_publication() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'synthetic publication failure'; END $$`);
      await database.pool
        .query(`CREATE TRIGGER reject_upload_publication BEFORE INSERT ON outbox_events
        FOR EACH ROW EXECUTE FUNCTION reject_upload_publication()`);
      assert.equal(
        (await uploadApp.inject({ method: 'POST', url: '/api/resumes', headers, payload }))
          .statusCode,
        500,
      );
      await database.pool.query('DROP TRIGGER reject_upload_publication ON outbox_events');
      const interruptedList = (await uploadApp.inject({ url: '/api/resumes', headers })).json();
      assert.equal(interruptedList.items.length, 1);
      assert.equal(interruptedList.items[0].status, 'uploading');
      const recoveryUrl = `/api/resumes/${interruptedList.items[0].id}/recover`;
      assert.equal(
        (await uploadApp.inject({ method: 'POST', url: recoveryUrl, headers: { origin } }))
          .statusCode,
        401,
      );
      assert.equal(
        (
          await uploadApp.inject({
            method: 'POST',
            url: recoveryUrl,
            headers: { ...headers, 'x-csrf-token': '' },
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await uploadApp.inject({
            method: 'POST',
            url: recoveryUrl,
            headers: {
              ...headers,
              cookie: `careerscope_v2_session=${secondToken}`,
              'x-csrf-token': second.csrf,
            },
          })
        ).statusCode,
        404,
      );
      const recovered = await uploadApp.inject({ method: 'POST', url: recoveryUrl, headers });
      assert.equal(recovered.statusCode, 200);
      assert.equal(recovered.json().status, 'queued');
      assert.deepEqual(
        (await uploadApp.inject({ method: 'POST', url: recoveryUrl, headers })).json(),
        recovered.json(),
      );
      const accepted = await uploadApp.inject({
        method: 'POST',
        url: '/api/resumes',
        headers,
        payload,
      });
      assert.equal(accepted.statusCode, 202);
      const uploadId = accepted.json().id;
      assert.equal(
        (await uploadApp.inject({ method: 'DELETE', url: `/api/resumes/${uploadId}`, headers }))
          .statusCode,
        409,
      );
      assert.deepEqual(
        (await uploadApp.inject({ method: 'POST', url: '/api/resumes', headers, payload })).json(),
        accepted.json(),
      );
      assert.equal(
        (
          await uploadApp.inject({
            url: `/api/resumes/${uploadId}`,
            headers: { cookie: `careerscope_v2_session=${secondToken}` },
          })
        ).statusCode,
        404,
      );
      const record = await new ResumeUploadRepository(database).get(first.ownerId, uploadId);
      assert.ok(record?.commandId);
      const command = await database.command(record.commandId);
      assert.ok(command);
      const fence = await database.claim(command.id);
      assert.ok(fence);
      assert.equal(
        await resumeParseHandler(database, storage)(command, fence, new AbortController().signal),
        true,
      );
      const detail = (await uploadApp.inject({ url: `/api/resumes/${uploadId}`, headers })).json();
      assert.equal(detail.status, 'parsed');
      assert.ok(detail.result.parsed.derived.techStack.includes('React'));
      const list = (await uploadApp.inject({ url: '/api/resumes', headers })).json();
      assert.equal(list.items.length, 1);
      assert.equal(list.items[0].status, 'parsed');
      assert.equal(JSON.stringify(list).includes(storage.bucket), false);
      assert.equal(
        (
          await database.pool.query('SELECT owner_id FROM candidate_profiles WHERE owner_id = $1', [
            first.ownerId,
          ])
        ).rowCount,
        0,
      );
      const repository = new ResumeUploadRepository(database);
      for (const phase of ['before-write', 'after-write']) {
        const entered = Promise.withResolvers<string>();
        const release = Promise.withResolvers<void>();
        const paused = new ResumeUploadCoordinator(repository, {
          bucket: storage.bucket,
          initialize: storage.initialize.bind(storage),
          get: storage.get.bind(storage),
          recoverVersion: storage.recoverVersion.bind(storage),
          put: async (object, body, signal) => {
            if (phase === 'before-write') {
              entered.resolve(object.resumeId);
              await release.promise;
              return storage.put(object, body, signal);
            }
            const version = await storage.put(object, body, signal);
            entered.resolve(object.resumeId);
            await release.promise;
            return version;
          },
        });
        const attempt = paused.upload(first.ownerId, `cancel-${phase}`, payload);
        const settledAttempt = attempt.then(
          () => null,
          (error: unknown) => error,
        );
        const id = await entered.promise;
        const url = `/api/resumes/${id}/cancel`;
        // Annotated: `first` is narrowed by an assertion function two scopes
        // up, and deriving this object from that narrowing left it `any` —
        // which meant the header set sent to a CSRF-protected cancel route was
        // not type-checked at all, in the test whose subject is that route's
        // auth behaviour. The assertions ran; the headers were unchecked.
        const cancelHeaders: Record<string, string> = {
          origin,
          cookie: headers.cookie,
          'x-csrf-token': first.csrf,
        };
        try {
          assert.equal(
            (await uploadApp.inject({ method: 'POST', url, headers: { origin } })).statusCode,
            401,
          );
          assert.equal(
            (
              await uploadApp.inject({
                method: 'POST',
                url,
                headers: { ...headers, 'x-csrf-token': '' },
              })
            ).statusCode,
            403,
          );
          assert.equal(
            (
              await uploadApp.inject({
                method: 'POST',
                url,
                headers: { ...headers, origin: 'https://foreign.example' },
              })
            ).statusCode,
            403,
          );
          assert.equal(
            (
              await uploadApp.inject({
                method: 'POST',
                url,
                headers: {
                  ...cancelHeaders,
                  cookie: `careerscope_v2_session=${secondToken}`,
                  'x-csrf-token': second.csrf,
                },
              })
            ).statusCode,
            404,
          );
          assert.equal((await repository.get(first.ownerId, id))?.status, 'uploading');
          const cancellation = await uploadApp.inject({
            method: 'POST',
            url,
            headers: cancelHeaders,
          });
          assert.equal(cancellation.statusCode, 200);
          assert.equal(cancellation.json().status, 'cancelled');
          assert.equal(
            (await uploadApp.inject({ method: 'POST', url, headers: cancelHeaders })).json().status,
            'cancelled',
          );
          assert.equal(
            (
              await uploadApp.inject({ method: 'POST', url: `/api/resumes/${id}/recover`, headers })
            ).json().status,
            'cancelled',
          );
          assert.equal(
            (
              await database.pool.query(
                "SELECT id FROM outbox_events WHERE command->>'aggregateId' = $1",
                [id],
              )
            ).rowCount,
            0,
          );
        } finally {
          release.resolve();
          await settledAttempt;
        }
        assert.ok((await settledAttempt) instanceof ResumeConflict);
        assert.equal((await repository.get(first.ownerId, id))?.status, 'cancelled');
      }
      assert.ok(new PublishedResumeUploadCancelled('synthetic boundary check') instanceof Conflict);
      assert.equal(
        (
          await uploadApp.inject({
            method: 'POST',
            url: `/api/resumes/${uploadId}/cancel`,
            headers: { origin, cookie: headers.cookie, 'x-csrf-token': first.csrf },
          })
        ).statusCode,
        409,
      );
      await assert.rejects(
        repository.deleteSettled(first.ownerId, uploadId, async () => {
          throw new Error('Synthetic delete failure');
        }),
      );
      assert.ok(await repository.result(first.ownerId, uploadId));
      assert.equal(
        (
          await uploadApp.inject({
            method: 'DELETE',
            url: `/api/resumes/${uploadId}`,
            headers: {
              ...headers,
              cookie: `careerscope_v2_session=${secondToken}`,
              'x-csrf-token': second.csrf,
            },
          })
        ).statusCode,
        404,
      );
      assert.ok(await repository.get(first.ownerId, uploadId));
      assert.equal(
        (await uploadApp.inject({ method: 'DELETE', url: `/api/resumes/${uploadId}`, headers }))
          .statusCode,
        204,
      );
      assert.equal(
        (await uploadApp.inject({ method: 'DELETE', url: `/api/resumes/${uploadId}`, headers }))
          .statusCode,
        404,
      );
      assert.equal(await repository.get(first.ownerId, uploadId), null);
      assert.equal(await repository.result(first.ownerId, uploadId), null);
      assert.equal(
        await storage.recoverVersion({
          ownerId: first.ownerId,
          resumeId: uploadId,
          bytes: record.bytes,
          sha256: record.sha256,
          contentType: record.contentType,
        }),
        null,
      );
      const stored = Promise.withResolvers<string>();
      const releaseUpload = Promise.withResolvers<void>();
      const racing = new ResumeUploadCoordinator(repository, {
        bucket: storage.bucket,
        initialize: storage.initialize.bind(storage),
        get: storage.get.bind(storage),
        recoverVersion: storage.recoverVersion.bind(storage),
        put: async (object, body, signal) => {
          const version = await storage.put(object, body, signal);
          stored.resolve(object.resumeId);
          await releaseUpload.promise;
          return version;
        },
      });
      const racingUpload = racing.upload(first.ownerId, 'racing-recovery-upload', payload);
      let racingId: string;
      try {
        racingId = await stored.promise;
        const response = await uploadApp.inject({
          method: 'POST',
          url: `/api/resumes/${racingId}/recover`,
          headers,
        });
        assert.equal(response.statusCode, 200);
        assert.equal(response.json().status, 'queued');
      } finally {
        releaseUpload.resolve();
      }
      const completedUpload = await racingUpload;
      assert.equal(completedUpload?.id, racingId);
      assert.equal(
        (
          await database.pool.query(
            "SELECT id FROM outbox_events WHERE command->>'aggregateId' = $1",
            [racingId],
          )
        ).rowCount,
        1,
      );
      const racingCommand = await database.command(completedUpload!.commandId!);
      assert.ok(racingCommand);
      const racingFence = await database.claim(racingCommand.id);
      assert.ok(racingFence);
      assert.equal(
        await resumeParseHandler(database, storage)(
          racingCommand,
          racingFence,
          new AbortController().signal,
        ),
        true,
      );
      assert.equal((await repository.result(first.ownerId, racingId))?.status, 'parsed');

      const waiting = await repository.reserve(
        first.ownerId,
        'aborted-recovery-upload',
        storage.bucket,
        {
          sha256: 'c'.repeat(64),
          bytes: 100,
          contentType: 'application/pdf',
        },
      );
      const enteredRecovery = Promise.withResolvers<void>();
      const abortedRecovery = Promise.withResolvers<void>();
      const abortApp = await createApp(database, origin, async () => true, {
        resumeStorage: {
          bucket: storage.bucket,
          initialize: storage.initialize.bind(storage),
          get: storage.get.bind(storage),
          put: storage.put.bind(storage),
          delete: storage.delete.bind(storage),
          recoverVersion: async (_object, signal) => {
            enteredRecovery.resolve();
            await new Promise<void>((_resolve, reject) => {
              const abort = () => {
                abortedRecovery.resolve();
                reject(signal!.reason);
              };
              if (signal!.aborted) abort();
              else signal!.addEventListener('abort', abort, { once: true });
            });
            return null;
          },
        },
      });
      const requestAbort = new AbortController();
      try {
        const address = await abortApp.listen({ host: '127.0.0.1', port: 0 });
        const request = fetch(`${address}/api/resumes/${waiting.id}/recover`, {
          method: 'POST',
          headers,
          signal: requestAbort.signal,
        });
        const failedRequest = assert.rejects(request);
        await enteredRecovery.promise;
        requestAbort.abort();
        await failedRequest;
        await abortedRecovery.promise;
        assert.equal((await repository.get(first.ownerId, waiting.id))?.status, 'uploading');
        assert.equal(
          (
            await database.pool.query(
              "SELECT id FROM outbox_events WHERE command->>'aggregateId' = $1",
              [waiting.id],
            )
          ).rowCount,
          0,
        );
      } finally {
        requestAbort.abort();
        await abortApp.close();
      }
      const metadata = { sha256: 'b'.repeat(64), bytes: 100, contentType: 'application/pdf' };
      for (let index = 0; index < 49; index += 1)
        await repository.reserve(
          second.ownerId,
          `quota-fixture-${index}`,
          storage.bucket,
          metadata,
        );
      const competing = await Promise.allSettled(
        Array.from({ length: 3 }, (_, index) =>
          repository.reserve(second.ownerId, `quota-final-${index}`, storage.bucket, metadata),
        ),
      );
      assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1);
      assert.equal(
        (
          await database.pool.query('SELECT id FROM resume_uploads WHERE owner_id = $1', [
            second.ownerId,
          ])
        ).rowCount,
        50,
      );
      assert.ok(
        await repository.reserve(second.ownerId, 'quota-fixture-0', storage.bucket, metadata),
      );
    } finally {
      await uploadApp.close();
      storage.close();
      await rm(directory, { recursive: true, force: true });
    }
  } finally {
    await database.close();
    try {
      await admin.pool.query(`DROP DATABASE "${name}"`);
    } finally {
      await admin.close();
    }
  }
});

test('market response timestamps match the persisted first and repeat sightings', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const ownerId = randomUUID();
    const email = `${ownerId}@example.test`;
    const password = randomUUID();
    await database.db
      .insert(users)
      .values({ id: ownerId, email, passwordHash: await passwordHash(password) });

    const fingerprint = 'synthetic-timestamp-contract';
    const job = {
      fingerprint,
      sourceJobId: fingerprint,
      title: 'React Engineer',
      company: 'Synthetic',
      location: 'Remote',
      description: 'Synthetic sighting timestamp contract',
      source: 'remoteok' as const,
      sourceUrl: 'https://remoteok.com/remote-jobs/synthetic',
      applyUrl: 'https://example.test/apply',
      postedAt: null,
    };
    const outcomes: SourceOutcome[] = [
      { source: 'remoteok', status: 'completed', accepted: 1, limited: false, errorCode: null },
      {
        source: 'himalayas',
        status: 'failed',
        accepted: 0,
        limited: false,
        errorCode: 'source_failed',
      },
    ];
    const settle = async () => {
      const run = await database.createSearch(ownerId, randomUUID(), {
        query: 'React',
        sources: ['remoteok', 'himalayas'],
      });
      const item = (await database.unpublished()).find(
        (entry) => entry.command.aggregateId === run.id,
      );
      assert.ok(item);
      const fence = await database.claim(item.command.id);
      assert.ok(fence);
      assert.equal(await database.startSearch(item.command, fence), true);
      assert.equal(await database.completeCollection(item.command, fence, [job], outcomes), true);
      assert.equal((await database.getSearch(ownerId, run.id))?.status, 'partial');
      return run.id;
    };

    const origin = 'http://localhost:5280';
    const app = await createApp(database, origin, async () => true);
    try {
      const login = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        payload: { email, password },
      });
      assert.equal(login.statusCode, 200);
      const session = login.cookies[0];
      assert.ok(session);
      const cookies = { [session.name]: session.value };
      const readPair = async () => {
        const observed = await database.pool.query<{
          firstSeenAt: Date;
          lastSeenAt: Date;
          sightings: number;
          lastRunId: string;
        }>(
          `SELECT first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt", sightings,
                  last_run_id AS "lastRunId"
           FROM job_sightings WHERE owner_id = $1 AND fingerprint = $2`,
          [ownerId, fingerprint],
        );
        assert.equal(observed.rowCount, 1);
        const row = observed.rows[0]!;
        const response = await app.inject({ url: `/api/market/postings/${fingerprint}`, cookies });
        assert.equal(response.statusCode, 200);
        const body = response.json();
        assert.equal(body.fingerprint, fingerprint);
        assert.equal(body.firstSeenAt, row.firstSeenAt.toISOString());
        assert.equal(body.lastSeenAt, row.lastSeenAt.toISOString());
        assert.equal(body.sightings, row.sightings);
        return row;
      };

      const firstRun = await settle();
      const first = await readPair();
      assert.equal(first.sightings, 1);
      assert.equal(first.lastRunId, firstRun);
      assert.equal(first.firstSeenAt.valueOf(), first.lastSeenAt.valueOf());

      // Age only this synthetic row relative to the database clock, to make
      // the comparison independent of how much time the second run takes.
      const aged = await database.pool.query<{ firstSeenAt: Date; lastSeenAt: Date }>(
        `UPDATE job_sightings SET first_seen_at = now() - interval '2 days',
                                 last_seen_at = now() - interval '1 day'
         WHERE owner_id = $1 AND fingerprint = $2
         RETURNING first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt"`,
        [ownerId, fingerprint],
      );
      assert.equal(aged.rowCount, 1);
      const repeatRun = await settle();
      const repeat = await readPair();
      assert.equal(repeat.sightings, 2);
      assert.equal(repeat.lastRunId, repeatRun);
      assert.equal(repeat.firstSeenAt.valueOf(), aged.rows[0]!.firstSeenAt.valueOf());
      assert.ok(repeat.lastSeenAt.valueOf() > aged.rows[0]!.lastSeenAt.valueOf());
    } finally {
      await app.close();
    }
  } finally {
    await database.pool.end();
    await admin.pool.query(`DROP DATABASE IF EXISTS "${name}"`);
    await admin.pool.end();
  }
});

test('search history returns validated recent outcomes only for the signed-in owner', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const owner = randomUUID();
    const other = randomUUID();
    const password = randomUUID();
    const hash = await passwordHash(password);
    const emails = new Map([owner, other].map((id) => [id, `${id}@example.test`]));
    await database.db
      .insert(users)
      .values([owner, other].map((id) => ({ id, email: emails.get(id)!, passwordHash: hash })));

    const outcomes: SourceOutcome[] = [
      { source: 'remoteok', status: 'completed', accepted: 3, limited: false, errorCode: null },
    ];
    const insert = async (ownerId: string, createdAt: string, results: unknown) => {
      const id = randomUUID();
      await database.pool.query(
        `INSERT INTO search_runs
           (id, owner_id, request, request_hash, idempotency_key, status, created_at, source_outcomes)
         VALUES ($1::uuid, $2, $3::jsonb, 'synthetic', $1::uuid::text, 'completed', $4, $5::jsonb)`,
        [
          id,
          ownerId,
          JSON.stringify({ query: 'React', sources: ['remoteok'] }),
          createdAt,
          results === null ? null : JSON.stringify(results),
        ],
      );
      return id;
    };
    const legacyId = await insert(owner, '2026-10-01T00:00:00Z', null);
    const unknownId = await insert(owner, '2026-10-02T00:00:00Z', [
      { ...outcomes[0], internalNote: 'synthetic fixture' },
    ]);
    const currentId = await insert(owner, '2026-10-03T00:00:00Z', outcomes);
    const otherId = await insert(other, '2026-10-04T00:00:00Z', outcomes);
    const timed = [{ ...outcomes[0], durationMs: 0 }];
    const timedId = await insert(owner, '2026-10-05T00:00:00Z', timed);
    const invalidTimedId = await insert(owner, '2026-10-06T00:00:00Z', [
      { ...outcomes[0], durationMs: 120_001 },
    ]);
    const deniedTimedId = await insert(owner, '2026-10-07T00:00:00Z', [
      {
        ...outcomes[0],
        status: 'failed',
        accepted: 0,
        errorCode: 'source_permission_pending',
        durationMs: 5,
      },
    ]);
    const app = await createApp(database, 'http://localhost:5280', async () => true);
    try {
      const auth = new Auth(database);
      const ownerToken = await auth.login(emails.get(owner)!, password);
      const otherToken = await auth.login(emails.get(other)!, password);
      assert.ok(ownerToken);
      assert.ok(otherToken);
      const url = '/api/searches';
      assert.equal((await app.inject(url)).statusCode, 401);
      const ownerResponse = await app.inject({ url, cookies: { [sessionCookie]: ownerToken } });
      assert.equal(ownerResponse.statusCode, 200);
      const project = (res: typeof ownerResponse) =>
        res.json().items.map(({ id, sourceOutcomes }: { id: string; sourceOutcomes: unknown }) => ({
          id,
          sourceOutcomes,
        }));
      assert.deepEqual(project(ownerResponse), [
        { id: deniedTimedId, sourceOutcomes: null },
        { id: invalidTimedId, sourceOutcomes: null },
        { id: timedId, sourceOutcomes: timed },
        { id: currentId, sourceOutcomes: outcomes },
        { id: unknownId, sourceOutcomes: null },
        { id: legacyId, sourceOutcomes: null },
      ]);
      const otherResponse = await app.inject({ url, cookies: { [sessionCookie]: otherToken } });
      assert.equal(otherResponse.statusCode, 200);
      assert.deepEqual(project(otherResponse), [{ id: otherId, sourceOutcomes: outcomes }]);
      for (const suffix of ['', '/export']) {
        const route = `${url}/${timedId}${suffix}`;
        const ownerDetail: typeof ownerResponse = await app.inject({
          url: route,
          cookies: { [sessionCookie]: ownerToken },
        });
        assert.equal(ownerDetail.statusCode, 200);
        assert.deepEqual(ownerDetail.json().sourceOutcomes, timed);
        assert.equal(
          (await app.inject({ url: route, cookies: { [sessionCookie]: otherToken } })).statusCode,
          404,
        );
      }
    } finally {
      await app.close();
    }
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('partial search outcomes are atomic, owner-scoped, terminal and usable through the API', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured);
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname));
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    const migrationsFolder = fileURLToPath(new URL('../../migrations', import.meta.url));
    await migrate(database.db, { migrationsFolder });
    const historicalOwner = randomUUID();
    const historicalRun = randomUUID();
    await database.pool.query('INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)', [
      historicalOwner,
      `${historicalOwner}@example.test`,
      'synthetic',
    ]);
    await database.pool.query(
      `INSERT INTO search_runs (id, owner_id, request, request_hash, idempotency_key, status)
      VALUES ($1, $2, $3::jsonb, 'synthetic', 'historical', 'completed')`,
      [historicalRun, historicalOwner, JSON.stringify({ query: 'React', sources: ['remoteok'] })],
    );
    await migrate(database.db, { migrationsFolder });
    await migrate(database.db, { migrationsFolder });
    const historical = await database.getSearch(historicalOwner, historicalRun);
    assert.equal(historical?.status, 'completed');
    assert.equal(historical?.sourceOutcomes, null);
    const ownerId = randomUUID();
    const otherOwner = randomUUID();
    const password = randomUUID();
    const hash = await passwordHash(password);
    await database.db.insert(users).values(
      [ownerId, otherOwner].map((id) => ({
        id,
        email: `${id}@example.test`,
        passwordHash: hash,
      })),
    );
    const request = {
      query: 'React',
      sources: ['remoteok', 'himalayas'] as ['remoteok', 'himalayas'],
    };
    const search = await database.createSearch(ownerId, 'partial-result-test', request);
    const command = (await database.unpublished())[0]!.command;
    const first = await database.claim(command.id);
    assert.ok(first);
    await database.release(command.id, first);
    const fence = await database.claim(command.id);
    assert.ok(fence);
    const job = {
      fingerprint: 'partial-test',
      sourceJobId: 'partial-test',
      title: 'React Engineer',
      company: 'Synthetic',
      location: 'Remote',
      description: 'Validated partial result',
      source: 'remoteok' as const,
      sourceUrl: 'https://remoteok.com/remote-jobs/synthetic',
      applyUrl: 'https://example.test/apply',
      postedAt: null,
      matchingInput: normalizeJob(
        {
          source: 'remoteok',
          sourceJobId: 'partial-test',
          title: 'React Engineer',
          companyName: 'Synthetic',
          location: 'Remote',
          isRemote: true,
          hasFullDescription: true,
          description: 'Validated partial result',
          sourceUrl: 'https://remoteok.com/remote-jobs/synthetic',
          applyUrl: 'https://example.test/apply',
        },
        { now: search.createdAt.getTime() },
      ),
    };
    const market = new MarketRepository(database.pool);
    const outcomes: SourceOutcome[] = [
      { source: 'remoteok', status: 'completed', accepted: 1, limited: false, errorCode: null },
      {
        source: 'himalayas',
        status: 'failed',
        accepted: 0,
        limited: false,
        errorCode: 'source_failed',
      },
    ];
    assert.equal(await database.completeCollection(command, first, [job], outcomes), false);
    assert.equal(await database.startSearch(command, first), false);
    assert.equal(await database.startSearch({ ...command, ownerId: otherOwner }, fence), false);
    assert.equal(await database.startSearch(command, fence), true);
    assert.equal(await database.startSearch(command, fence), true);
    await assert.rejects(
      database.completeCollection(
        command,
        fence,
        [
          {
            ...job,
            sourceLinks: [{ source: 'lever', url: 'https://jobs.lever.co/synthetic/123' }],
          },
        ],
        outcomes,
      ),
      Conflict,
    );
    assert.equal(
      await database.completeCollection(
        { ...command, ownerId: otherOwner },
        fence,
        [job],
        outcomes,
      ),
      false,
    );
    await assert.rejects(
      database.completeCollection(command, fence, [job], outcomes.slice(0, 1)),
      Conflict,
    );
    await assert.rejects(
      database.completeCollection(
        command,
        fence,
        [job, { ...job, fingerprint: 'second' }],
        [outcomes[0]!, { ...outcomes[1]!, accepted: 1 }],
      ),
      Conflict,
    );
    await assert.rejects(
      database.completeCollection(command, fence, [job], [outcomes[0]!, outcomes[0]!]),
      /./,
    );
    await database.pool
      .query(`CREATE FUNCTION reject_partial_event() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.type = 'SearchPartial' THEN RAISE EXCEPTION 'synthetic rollback'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER reject_partial_event BEFORE INSERT ON run_events FOR EACH ROW EXECUTE FUNCTION reject_partial_event()`);
    await assert.rejects(
      database.completeCollection(command, fence, [job], outcomes),
      /synthetic rollback/,
    );
    assert.equal((await database.getSearch(ownerId, search.id))?.status, 'running');
    assert.equal((await database.getSearch(ownerId, search.id))?.sourceOutcomes, null);
    assert.equal(
      (await database.pool.query('SELECT id FROM search_jobs WHERE run_id = $1', [search.id]))
        .rowCount,
      0,
    );
    assert.equal(await database.executionStatus(command.id), 'running');
    assert.equal(
      await market.posting(ownerId, job.fingerprint),
      null,
      'an aborted partial settlement must not leave a market sighting',
    );
    await database.pool.query(
      'DROP TRIGGER reject_partial_event ON run_events; DROP FUNCTION reject_partial_event()',
    );
    assert.equal(await database.completeCollection(command, fence, [job], outcomes), true);
    assert.equal(await database.executionStatus(command.id), 'completed');
    assert.deepEqual((await database.getSearch(ownerId, search.id))?.sourceOutcomes, outcomes);
    const firstSighting = await market.posting(ownerId, job.fingerprint);
    assert.ok(firstSighting);
    assert.equal(firstSighting.sightings, 1);
    assert.equal(
      new Date(firstSighting.firstSeenAt).getTime(),
      new Date(firstSighting.lastSeenAt).getTime(),
    );
    assert.equal(await market.posting(otherOwner, job.fingerprint), null);
    // Move only the synthetic clock fixture into the past; no sleep or timing race.
    const agedSighting = await database.pool.query<{ firstSeenAt: Date; lastSeenAt: Date }>(
      `UPDATE job_sightings SET first_seen_at = now() - interval '2 days',
        last_seen_at = now() - interval '1 day'
        WHERE owner_id = $1 AND fingerprint = $2
        RETURNING first_seen_at AS "firstSeenAt", last_seen_at AS "lastSeenAt"`,
      [ownerId, job.fingerprint],
    );
    const aged = agedSighting.rows[0];
    assert.ok(aged);
    for (const count of [3, 4, 5]) {
      const sources = (['remoteok', 'himalayas', 'greenhouse', 'lever', 'workable'] as const).slice(
        0,
        count,
      );
      const expanded = await database.createSearch(ownerId, `expanded-sources-${count}`, {
        query: 'React',
        sources,
      });
      const expandedCommand = (await database.unpublished()).find(
        (entry) => entry.command.aggregateId === expanded.id,
      )!.command;
      const expandedFence = await database.claim(expandedCommand.id);
      assert.ok(expandedFence);
      const expandedOutcomes: SourceOutcome[] = sources.map((source) => ({
        source,
        status: 'completed',
        accepted: source === 'remoteok' ? 1 : 0,
        limited: false,
        errorCode: null,
      }));
      assert.equal(
        await database.completeCollection(expandedCommand, expandedFence, [job], expandedOutcomes),
        true,
      );
      assert.deepEqual(
        (await database.getSearch(ownerId, expanded.id))?.sourceOutcomes,
        expandedOutcomes,
      );
      assert.equal(await database.getSearch(otherOwner, expanded.id), undefined);
      assert.equal(
        await database.completeCollection(expandedCommand, expandedFence, [job], expandedOutcomes),
        false,
      );
      const repeatSighting = await market.posting(ownerId, job.fingerprint);
      assert.ok(repeatSighting);
      assert.equal(repeatSighting.sightings, count - 1, 'replay does not count as a distinct run');
      assert.equal(new Date(repeatSighting.firstSeenAt).getTime(), aged.firstSeenAt.getTime());
      assert.ok(new Date(repeatSighting.lastSeenAt).getTime() > aged.lastSeenAt.getTime());
    }
    assert.equal((await database.cancelSearch(ownerId, search.id))?.status, 'partial');
    assert.equal(await database.fail(command, fence), false);
    assert.equal(await database.claim(command.id), null);
    const terminal = await database.pool.query(
      "SELECT type FROM run_events WHERE run_id = $1 AND type <> 'SearchQueued'",
      [search.id],
    );
    assert.deepEqual(terminal.rows, [{ type: 'SearchStarted' }, { type: 'SearchPartial' }]);
    const origin = 'http://localhost:5280';
    const app = await createApp(database, origin, async () => true);
    try {
      const otherToken = await new Auth(database).login(`${otherOwner}@example.test`, password);
      assert.ok(otherToken);
      const login = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        payload: { email: `${ownerId}@example.test`, password },
      });
      const sessionCookie = login.cookies[0]!;
      const cookies = { [sessionCookie.name]: sessionCookie.value };
      const detail = await app.inject({ url: `/api/searches/${search.id}`, cookies });
      assert.equal(detail.statusCode, 200);
      assert.equal(detail.json().status, 'partial');
      assert.deepEqual(detail.json().sourceOutcomes, outcomes);
      const exported = await app.inject({ url: `/api/searches/${search.id}/export`, cookies });
      assert.equal(exported.statusCode, 200);
      assert.equal(exported.json().status, 'partial');
      assert.deepEqual(exported.json().sourceOutcomes, outcomes);
      assert.equal(exported.json().jobs.length, 1);
      for (const suffix of ['', '/export']) {
        const url = `/api/searches/${search.id}${suffix}`;
        assert.equal((await app.inject(url)).statusCode, 401);
        assert.equal(
          (await app.inject({ url, cookies: { [sessionCookie.name]: otherToken } })).statusCode,
          404,
        );
      }
      const jobId = detail.json().jobs[0].id;
      const persisted = await database.pool.query('SELECT data FROM search_jobs WHERE id = $1', [
        jobId,
      ]);
      assert.ok(persisted.rows[0].data.matchingInput);
      assert.equal(Object.hasOwn(detail.json().jobs[0].data, 'matchingInput'), false);
      assert.equal(Object.hasOwn(exported.json().jobs[0], 'matchingInput'), false);
      const leads = new LeadRepository(database);
      const savedLead = await leads.save(ownerId, { jobId });
      assert.ok(savedLead);
      const leadDetail = await app.inject({ url: `/api/leads/${savedLead.id}`, cookies });
      assert.equal(leadDetail.statusCode, 200);
      assert.doesNotMatch(JSON.stringify(leadDetail.json()), /"matchingInput"/);
      assert.equal(await leads.save(otherOwner, { jobId }), null);

      // CS-33 (Security review, 2026-09-24): every read surface over stored
      // job/lead facts must independently enforce the shared, validated
      // projection - not merely trust that only settle()/save() ever wrote
      // this column. Simulate writes that bypass both settle() and save()
      // (direct SQL updates, standing in for a future migration, backfill
      // or admin tool) and confirm every one of the three read routes over
      // that same data handles it safely - an unrecognized extra field is
      // silently stripped (collectedJobSchema's .strip() mode, by design,
      // not an error condition), while a genuinely broken required field
      // fails loudly with no field content leaked, exactly like the
      // already-existing export route.
      await database.pool.query(
        `UPDATE search_jobs SET data = data || '{"unexpectedField": "should never reach a client"}'::jsonb WHERE id = $1`,
        [jobId],
      );
      for (const url of [`/api/searches/${search.id}`, `/api/searches/${search.id}/export`]) {
        const stripped = await app.inject({ url, cookies });
        assert.equal(stripped.statusCode, 200);
        assert.ok(!JSON.stringify(stripped.json()).includes('unexpectedField'));
      }
      await database.pool.query(`UPDATE search_jobs SET data = data - 'title' WHERE id = $1`, [
        jobId,
      ]);
      for (const url of [`/api/searches/${search.id}`, `/api/searches/${search.id}/export`]) {
        const malformed = await app.inject({ url, cookies });
        assert.equal(malformed.statusCode, 400);
        assert.deepEqual(Object.keys(malformed.json()), [
          'code',
          'message',
          'requestId',
          'details',
        ]);
      }
      await database.pool.query(
        `UPDATE saved_leads SET data = data || '{"unexpectedField": "should never reach a client"}'::jsonb WHERE id = $1`,
        [savedLead!.id],
      );
      const strippedLead = await app.inject({ url: `/api/leads/${savedLead!.id}`, cookies });
      assert.equal(strippedLead.statusCode, 200);
      assert.ok(!JSON.stringify(strippedLead.json()).includes('unexpectedField'));
      await database.pool.query(`UPDATE saved_leads SET data = data - 'title' WHERE id = $1`, [
        savedLead!.id,
      ]);
      const malformedLead = await app.inject({ url: `/api/leads/${savedLead!.id}`, cookies });
      assert.equal(malformedLead.statusCode, 400);
      assert.deepEqual(Object.keys(malformedLead.json()), [
        'code',
        'message',
        'requestId',
        'details',
      ]);
      // Restore both rows to their real, valid shape so nothing downstream
      // of this point (list/history assertions elsewhere, if any were to be
      // added later) inherits a deliberately-corrupted fixture.
      await database.pool.query(
        `UPDATE search_jobs SET data = (data - 'unexpectedField') || $2::jsonb WHERE id = $1`,
        [jobId, JSON.stringify({ title: detail.json().jobs[0].data.title })],
      );
      await database.pool.query(
        `UPDATE saved_leads SET data = (data - 'unexpectedField') || $2::jsonb WHERE id = $1`,
        [savedLead!.id, JSON.stringify({ title: savedLead!.data.title })],
      );

      const address = await app.listen({ host: '127.0.0.1', port: 0 });
      const eventUrl = `${address}/api/searches/${search.id}/events`;
      const eventHeaders = { cookie: `${sessionCookie.name}=${sessionCookie.value}` };
      const stream = await fetch(eventUrl, {
        headers: eventHeaders,
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(stream.status, 200);
      assert.match(stream.headers.get('content-type')!, /^text\/event-stream/);
      assert.equal(stream.headers.get('x-accel-buffering'), 'no');
      const replay = await stream.text();
      assert.match(replay, /SearchQueued/);
      assert.match(replay, /SearchPartial/);
      assert.match(replay, /event: settled/);
      assert.doesNotMatch(replay, /Validated partial result|example\.test|sourceOutcomes/);
      // Run-level events carry no per-source detail: unknown, not invented.
      assert.match(replay, /"sourceProgress":null/);
      assert.ok(
        detail
          .json()
          .events.every((event: { sourceProgress: unknown }) => event.sourceProgress === null),
      );
      const queuedCursor = detail.json().events[0].cursor;
      const terminalCursor = detail.json().events.at(-1).cursor;
      const resumed = await fetch(`${eventUrl}?after=0`, {
        headers: { ...eventHeaders, 'Last-Event-ID': queuedCursor },
        signal: AbortSignal.timeout(5000),
      });
      const resumedText = await resumed.text();
      assert.doesNotMatch(resumedText, /SearchQueued/);
      assert.match(resumedText, /SearchPartial/);
      const caughtUp = await fetch(`${eventUrl}?after=${terminalCursor}`, {
        headers: eventHeaders,
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(await caughtUp.text(), 'retry: 2000\n\nevent: settled\ndata: {}\n\n');
      for (const invalid of ['-1', '9223372036854775808', '99999999', '1e2']) {
        assert.equal(
          (await app.inject({ url: `/api/searches/${search.id}/events?after=${invalid}`, cookies }))
            .statusCode,
          400,
        );
      }
      // A cursor older than the retained window must resynchronise, not fail.
      await database.pool.query(
        'DELETE FROM run_events WHERE owner_id = $1 AND run_id = $2 AND sequence = $3::bigint',
        [ownerId, search.id, queuedCursor],
      );
      const expired = await fetch(`${eventUrl}?after=${queuedCursor}`, {
        headers: eventHeaders,
        signal: AbortSignal.timeout(5000),
      });
      const expiredText = await expired.text();
      assert.equal(expired.status, 200);
      assert.match(expiredText, /event: reset\ndata: \{"reason":"cursor-expired"\}/);
      assert.match(expiredText, /SearchPartial/);
      assert.equal(
        (
          await app.inject({
            url: `/api/searches/${search.id}/events`,
            cookies: { [sessionCookie.name]: otherToken },
          })
        ).statusCode,
        404,
      );
      assert.equal((await app.inject(`/api/searches/${search.id}/events`)).statusCode, 401);
      const live = await database.createSearch(ownerId, 'live-stream-revocation', request);
      const liveUrl = `${address}/api/searches/${live.id}/events`;
      const concurrentStreams = await Promise.all(
        Array.from({ length: 3 }, () =>
          fetch(liveUrl, { headers: eventHeaders, signal: AbortSignal.timeout(5000) }),
        ),
      );
      assert.deepEqual(
        concurrentStreams.map((response) => response.status).sort(),
        [200, 200, 429],
      );
      const liveStreams = concurrentStreams.filter((response) => response.status === 200);
      await concurrentStreams.find((response) => response.status === 429)!.text();
      assert.ok(liveStreams.every((response) => response.status === 200));
      const denied = await fetch(liveUrl, {
        headers: eventHeaders,
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(denied.status, 429);
      await denied.text();
      await new Auth(database).logout(sessionCookie.value);
      for (const response of liveStreams)
        assert.match(await response.text(), /event: session-expired/);
    } finally {
      await app.close();
    }
    const failed = await database.createSearch(ownerId, 'all-failed-result', request);
    const failedCommand = (await database.unpublished()).find(
      (entry) => entry.command.aggregateId === failed.id,
    )!.command;
    const failedFence = await database.claim(failedCommand.id);
    assert.ok(failedFence);
    const failedOutcomes: SourceOutcome[] = outcomes.map((outcome) => ({
      ...outcome,
      status: 'failed',
      accepted: 0,
      errorCode: 'source_failed',
    }));
    assert.equal(
      await database.completeCollection(failedCommand, failedFence, [], failedOutcomes),
      true,
    );
    assert.equal((await database.getSearch(ownerId, failed.id))?.status, 'failed');
    assert.equal(await database.executionStatus(failedCommand.id), 'completed');
    const cancelled = await database.createSearch(ownerId, 'partial-cancelled', request);
    const cancelledCommand = (await database.unpublished()).find(
      (entry) => entry.command.aggregateId === cancelled.id,
    )!.command;
    const cancelledFence = await database.claim(cancelledCommand.id);
    assert.ok(cancelledFence);
    await database.cancelSearch(ownerId, cancelled.id);
    assert.equal(
      await database.completeCollection(cancelledCommand, cancelledFence, [job], outcomes),
      false,
    );
    assert.equal((await database.getSearch(ownerId, cancelled.id))?.sourceOutcomes, null);
    const handler = searchHandler(
      database,
      [
        {
          ...createRemoteOkProvider(),
          async *search() {
            yield {
              source: 'remoteok' as const,
              sourceJobId: 'queue-partial',
              title: job.title,
              companyName: job.company,
              location: job.location,
              description: job.description,
              sourceUrl: job.sourceUrl,
              applyUrl: job.applyUrl,
              // REQUIRED by RawJob and it was missing, so this synthetic job was
              // not a RawJob at all — invisible until v2 test files were first
              // type-checked. It is not inert: `collect.ts` uses it to decide
              // whether to fetch detail, `normalize.ts` folds it into the
              // description and into dedup ranking, and a missing value read as
              // `undefined`, i.e. falsy.
              //
              // `false` is deliberate, not a placeholder. It reproduces exactly
              // the branch this test has always taken; `true` would change what
              // the test exercises under cover of a type fix. If a full
              // description was ever intended here, that is a separate,
              // deliberate change — asserted below to make no difference to this
              // test's subject either way.
              hasFullDescription: false,
            };
          },
        },
        {
          ...createHimalayasProvider(),
          async *search() {
            yield* [];
            throw new Error('Synthetic provider outage; must not reach events');
          },
        },
      ],
      () => true,
    );
    const queue = new LocalQueue(process.env.QUEUE_REDIS_URL!);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const racing = await database.createSearch(ownerId, `event-order-${attempt}`, request);
      const racingCommand = (await database.unpublished()).find(
        (entry) => entry.command.aggregateId === racing.id,
      )!.command;
      const racingFence = await database.claim(racingCommand.id);
      assert.ok(racingFence);
      await Promise.all([
        database.startSearch(racingCommand, racingFence),
        database.completeCollection(racingCommand, racingFence, [job], outcomes),
      ]);
      const ordered = await database.pool.query(
        'SELECT type FROM run_events WHERE owner_id = $1 AND run_id = $2 ORDER BY sequence',
        [ownerId, racing.id],
      );
      assert.equal(ordered.rows[0].type, 'SearchQueued');
      assert.equal(ordered.rows.at(-1).type, 'SearchPartial');
      assert.ok(ordered.rowCount === 2 || ordered.rowCount === 3);
      if (ordered.rowCount === 3) assert.equal(ordered.rows[1].type, 'SearchStarted');
    }
    // The synthetic settlements above record five consecutive Himalayas
    // failures (the all-failed run plus the four event-order runs), which
    // correctly suspends the source under the 5.15 health policy - the
    // handler would then skip it and record `source_suspended` instead of
    // running the failing provider. This test's subject is transport-level
    // partial settlement, not suspension (covered by the collect/source-health
    // suites), so break the streak with one completed run first; the four
    // transport runs below then exercise real `source_failed` outcomes and
    // stay under the suspension threshold.
    const healthReset = await database.createSearch(ownerId, 'source-health-reset', request);
    const healthResetCommand = (await database.unpublished()).find(
      (entry) => entry.command.aggregateId === healthReset.id,
    )!.command;
    const healthResetFence = await database.claim(healthResetCommand.id);
    assert.ok(healthResetFence);
    assert.equal(
      await database.completeCollection(
        healthResetCommand,
        healthResetFence,
        [],
        [
          { source: 'remoteok', status: 'completed', accepted: 0, limited: false, errorCode: null },
          {
            source: 'himalayas',
            status: 'completed',
            accepted: 0,
            limited: false,
            errorCode: null,
          },
        ],
      ),
      true,
    );
    try {
      await queue.initialize(`test-partial-${randomUUID()}`);
      for (const [transport, allFailed] of [
        ['redis', false],
        ['bullmq', false],
        ['redis', true],
        ['bullmq', true],
      ] as const) {
        const execute = allFailed
          ? searchHandler(
              database,
              [createRemoteOkProvider(), createHimalayasProvider()].map((provider) => ({
                ...provider,
                async *search() {
                  yield* [];
                  throw new Error('Synthetic total source outage');
                },
              })),
              () => true,
            )
          : handler;
        const queued = await database.createSearch(
          ownerId,
          `partial-${transport}-${allFailed}`,
          request,
        );
        const queuedCommand = (await database.unpublished()).find(
          (entry) => entry.command.aggregateId === queued.id,
        )!.command;
        if (transport === 'redis') {
          await queue.send(queuedCommand);
          const message = await queue.receive(undefined, 1);
          assert.ok(message);
          assert.equal(
            await consumeMessage(
              database,
              queue,
              message,
              'search.collect',
              execute,
              new AbortController().signal,
            ),
            'completed',
          );
        } else {
          assert.equal(
            await executeBullCommand(
              database,
              queuedCommand,
              execute,
              new AbortController().signal,
            ),
            'completed',
          );
        }
        const result = await database.getSearch(ownerId, queued.id);
        assert.equal(result?.status, allFailed ? 'failed' : 'partial');
        assert.deepEqual(
          result?.sourceOutcomes?.map(({ durationMs: _durationMs, ...rest }) => rest),
          allFailed ? failedOutcomes : outcomes,
        );
        // Per-source progress (8.06): each source that ran has a started
        // event and a finished event carrying its state and accepted count,
        // in run order; run-level events carry no detail.
        const progressEvents = await database.pool.query(
          `SELECT type, detail FROM run_events
           WHERE owner_id = $1 AND run_id = $2 AND type LIKE 'SearchSource%'
           ORDER BY sequence`,
          [ownerId, queued.id],
        );
        assert.deepEqual(
          progressEvents.rows.map(
            (row: { type: string; detail: { source: string; state: string } }) => [
              row.type,
              row.detail.source,
              row.detail.state,
            ],
          ),
          [
            ['SearchSourceStarted', 'remoteok', 'started'],
            ['SearchSourceCompleted', 'remoteok', allFailed ? 'failed' : 'completed'],
            ['SearchSourceStarted', 'himalayas', 'started'],
            ['SearchSourceCompleted', 'himalayas', 'failed'],
          ],
        );
        assert.equal(progressEvents.rows[1].detail.accepted, allFailed ? 0 : outcomes[0]!.accepted);
        assert.equal(await database.executionStatus(queuedCommand.id), 'completed');
        assert.equal(
          await executeBullCommand(database, queuedCommand, execute, new AbortController().signal),
          'duplicate',
        );
      }
    } finally {
      await queue.destroy();
      await queue.close();
    }
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('PostgreSQL atomic outbox, owner isolation and stale-worker fencing', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const ownerId = randomUUID();
    await database.db.insert(users).values({
      id: ownerId,
      email: `${ownerId}@example.test`,
      passwordHash: 'synthetic-not-a-login',
    });
    const request = { query: 'React', sources: ['remoteok'] as ['remoteok'] };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => database.createSearch(ownerId, 'same-key', request)),
    );
    assert.equal(new Set(results.map((result) => result.id)).size, 1);
    assert.equal((await database.unpublished()).length, 1);
    await assert.rejects(
      database.createSearch(ownerId, 'same-key', { ...request, query: 'Python' }),
      Conflict,
    );
    assert.equal(await database.getSearch(randomUUID(), results[0]!.id), undefined);
    const record = (await database.unpublished())[0]!;
    const { command } = record;
    assert.equal(await database.claim(randomUUID()), null);
    const claims = await Promise.all(Array.from({ length: 8 }, () => database.claim(command.id)));
    assert.equal(claims.filter((value) => value !== null).length, 1);
    assert.equal(await database.complete({ ...command, ownerId: randomUUID() }, 1), false);
    assert.equal(await database.renew(command.id, 99), false);
    assert.equal(await database.renew(command.id, 1), true);
    await database.pool.query(
      "UPDATE command_executions SET lease_until = now() - interval '1 second' WHERE id = $1",
      [command.id],
    );
    const newFence = await database.claim(command.id);
    assert.equal(newFence, 2);
    assert.equal(await database.renew(command.id, 1), false);
    assert.equal(await database.complete(command, 1), false);
    assert.equal(await database.complete(command, newFence!), true);
    assert.equal(await database.claim(command.id), null);
    assert.equal(await database.complete(command, newFence!), false);
    assert.equal((await database.getSearch(ownerId, command.aggregateId))?.status, 'completed');
    assert.equal(
      (await database.pool.query("SELECT * FROM run_events WHERE type = 'SearchCompleted'"))
        .rowCount,
      1,
    );
    await assert.rejects(database.createSearch(randomUUID(), 'invalid-owner', request));
    assert.equal((await database.unpublished()).length, 1);
    const queue = new LocalQueue(process.env.QUEUE_REDIS_URL!);
    try {
      await queue.initialize(`test-${randomUUID()}`);
      await queue.send(command);
      assert.equal(await publishPending(database, { 'search.collect': queue }), 1);
      assert.equal(await publishPending(database, { 'search.collect': queue }), 0);
      // Idempotent send (job id = command id) collapses the manual send and
      // the publisher send onto one waiting job.
      assert.equal((await queue.depth()).ready, 1);
      const shutdown = new AbortController();
      const unexpectedHandler = async () => {
        throw new Error('Completed command must not execute again');
      };
      for (let delivery = 0; delivery < 2; delivery += 1) {
        // Re-send after the first duplicate was acknowledged: the terminal
        // job is retried, producing the second duplicate delivery.
        if (delivery === 1) await queue.send(command);
        const duplicate = await queue.receive(undefined, 1);
        assert.ok(duplicate);
        assert.equal(
          await consumeMessage(
            database,
            queue,
            duplicate,
            'search.collect',
            unexpectedHandler,
            shutdown.signal,
          ),
          'duplicate',
        );
      }
      const pending = await database.createSearch(ownerId, 'worker-test', request);
      const queuedBacklog = await database.backlog();
      assert.equal(queuedBacklog.unpublished, 1);
      assert.ok((queuedBacklog.oldestUnpublishedSeconds ?? -1) >= 0);
      assert.equal(await publishPending(database, { 'search.collect': queue }), 1);
      assert.equal((await database.backlog()).unpublished, 0);
      const next = await queue.receive(undefined, 1);
      assert.ok(next?.ReceiptHandle);
      await assert.rejects(
        consumeMessage(
          database,
          queue,
          next,
          'search.collect',
          async () => {
            throw new Error('Synthetic provider unavailable');
          },
          shutdown.signal,
        ),
        /Synthetic provider unavailable/,
      );
      assert.equal((await database.getSearch(ownerId, pending.id))?.status, 'queued');
      assert.ok((await database.backlog()).running >= 1);
      await queue.visibility(next.ReceiptHandle, 0);
      const retry = await queue.receive(undefined, 1);
      assert.ok(retry);
      const job = {
        fingerprint: 'synthetic-job',
        sourceJobId: 'synthetic-job',
        title: 'React engineer',
        company: 'Example',
        location: 'Remote',
        description: 'Synthetic integration fixture',
        source: 'remoteok' as const,
        sourceUrl: 'https://remoteok.com/remote-jobs/synthetic',
        applyUrl: 'https://example.test/apply',
        postedAt: null,
      };
      assert.equal(
        await consumeMessage(
          database,
          queue,
          retry,
          'search.collect',
          (retryCommand, retryFence) => database.complete(retryCommand, retryFence, [job, job]),
          shutdown.signal,
        ),
        'completed',
      );
      assert.equal((await database.getSearch(ownerId, pending.id))?.status, 'completed');
      assert.equal(
        (await database.pool.query('SELECT * FROM search_jobs WHERE run_id = $1', [pending.id]))
          .rowCount,
        1,
      );
      await assert.rejects(
        consumeMessage(
          database,
          queue,
          {
            ...retry,
            Body: JSON.stringify({ ...JSON.parse(retry.Body!), ownerId: randomUUID() }),
          },
          'search.collect',
          unexpectedHandler,
          shutdown.signal,
        ),
        /does not match/,
      );
      const exhausted = await database.createSearch(ownerId, 'exhausted-retries', request);
      const exhaustedCommand = (await database.unpublished())[0]!.command;
      await publishPending(database, { 'search.collect': queue });
      await database.pool.query(
        `INSERT INTO command_executions (id, status, fence, attempts, lease_until)
        VALUES ($1, 'running', 4, 4, now() - interval '1 second')`,
        [exhaustedCommand.id],
      );
      const lastTry = await queue.receive(undefined, 1);
      assert.ok(lastTry?.ReceiptHandle);
      await assert.rejects(
        consumeMessage(
          database,
          queue,
          lastTry,
          'search.collect',
          unexpectedHandler,
          shutdown.signal,
        ),
      );
      assert.equal((await database.getSearch(ownerId, exhausted.id))?.status, 'failed');
      assert.equal(await database.claim(exhaustedCommand.id), null);
      const abandoned = await database.createSearch(ownerId, 'abandoned-queue', request);
      const abandonedCommand = (await database.unpublished())[0]!.command;
      await database.published(abandonedCommand.id);
      await database.pool.query(
        "UPDATE outbox_events SET published_at = now() - interval '3 minutes' WHERE id = $1",
        [abandonedCommand.id],
      );
      assert.equal((await database.unpublished())[0]!.command.id, abandonedCommand.id);
      assert.equal(
        await reconcileDeadLetter(database, { Body: JSON.stringify(abandonedCommand) }),
        true,
      );
      assert.equal((await database.getSearch(ownerId, abandoned.id))?.status, 'failed');
      assert.equal((await database.unpublished()).length, 0);
      assert.equal(
        await reconcileDeadLetter(database, { Body: JSON.stringify(abandonedCommand) }),
        false,
      );
    } finally {
      await queue.destroy();
      await queue.close();
    }
    for (const active of [false, true]) {
      const cancellable = await database.createSearch(ownerId, `cancel-${active}`, request);
      const cancellationCommand = (await database.unpublished()).find(
        (entry) => entry.command.aggregateId === cancellable.id,
      )!.command;
      const fence = active ? await database.claim(cancellationCommand.id) : null;
      assert.equal(await database.cancelSearch(randomUUID(), cancellable.id), undefined);
      const cancellations = await Promise.all(
        Array.from({ length: 4 }, () => database.cancelSearch(ownerId, cancellable.id)),
      );
      assert.ok(cancellations.every((search) => search?.status === 'cancelled'));
      assert.equal(await database.claim(cancellationCommand.id), null);
      if (fence !== null) {
        assert.equal(await database.renew(cancellationCommand.id, fence), false);
        assert.equal(await database.complete(cancellationCommand, fence), false);
        assert.equal(await database.fail(cancellationCommand, fence), false);
      }
      const terminal = await database.pool.query(
        "SELECT type FROM run_events WHERE run_id = $1 AND type <> 'SearchQueued'",
        [cancellable.id],
      );
      assert.deepEqual(terminal.rows, [{ type: 'SearchCancelled' }]);
      const neverRun = async () => {
        throw new Error('Cancelled work must not run');
      };
      assert.equal(
        await executeBullCommand(
          database,
          cancellationCommand,
          neverRun,
          new AbortController().signal,
        ),
        'duplicate',
      );
      const cancelledQueue = new LocalQueue(process.env.QUEUE_REDIS_URL!);
      try {
        await cancelledQueue.initialize(`test-cancel-${randomUUID()}`);
        await cancelledQueue.send(cancellationCommand);
        const message = await cancelledQueue.receive(undefined, 1);
        assert.ok(message);
        assert.equal(
          await consumeMessage(
            database,
            cancelledQueue,
            message,
            'search.collect',
            neverRun,
            new AbortController().signal,
          ),
          'duplicate',
        );
      } finally {
        await cancelledQueue.destroy();
        await cancelledQueue.close();
      }
    }
    assert.equal((await database.cancelSearch(ownerId, command.aggregateId))?.status, 'completed');
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const racing = await database.createSearch(ownerId, `cancel-race-${attempt}`, request);
      const racingCommand = (await database.unpublished()).find(
        (entry) => entry.command.aggregateId === racing.id,
      )!.command;
      const fence = await database.claim(racingCommand.id);
      await Promise.all([
        database.complete(racingCommand, fence!),
        database.cancelSearch(ownerId, racing.id),
      ]);
      const terminal = await database.pool.query(
        "SELECT type FROM run_events WHERE run_id = $1 AND type <> 'SearchQueued'",
        [racing.id],
      );
      assert.equal(terminal.rowCount, 1);
      const state = await database.getSearch(ownerId, racing.id);
      assert.equal(
        terminal.rows[0].type,
        state?.status === 'completed' ? 'SearchCompleted' : 'SearchCancelled',
      );
    }
    await assert.rejects(
      new Auth(database).createOwner('replacement@example.test', randomUUID()),
      /already configured/,
    );
    assert.equal(new Auth(database).validCsrf('a'.repeat(64), '\u00e9'.repeat(64)), false);
    const password = randomUUID();
    await database.pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
      await passwordHash(password),
      ownerId,
    ]);
    let allowRequest = true;
    const origin = 'http://localhost:5280';
    // Logout has its own budget keyed by token hash; exhausting every other budget (login, writes)
    // must not stop a user from signing out, which is what the final logout assertion checks.
    const app = await createApp(
      database,
      origin,
      async (key) => allowRequest || key.startsWith('logout:'),
      {
        // This API fixture verifies persistence/ownership with synthetic jobs;
        // source rights policy has separate default-deny coverage.
        sourcePermitted: () => true,
      },
    );
    try {
      assert.equal((await app.inject('/api/searches')).statusCode, 401);
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/login',
            payload: { email: `${ownerId}@example.test`, password },
          })
        ).statusCode,
        403,
      );
      const login = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        payload: { email: `${ownerId}@example.test`, password },
      });
      assert.equal(login.statusCode, 200);
      const cookieValue = login.cookies[0]!;
      assert.equal(cookieValue.httpOnly, true);
      const cookies = { [cookieValue.name]: cookieValue.value };
      const session = (await app.inject({ url: '/api/session', cookies })).json();
      const headers = { origin, 'x-csrf-token': session.csrf, 'idempotency-key': 'api-regression' };
      assert.equal((await app.inject('/api/profile')).statusCode, 401);
      const emptyProfile = await app.inject({ url: '/api/profile', cookies });
      assert.deepEqual(emptyProfile.json(), {
        revision: 0,
        profile: null,
        updatedAt: null,
        scheduledDiscoveryEnabled: false,
      });
      assert.equal(emptyProfile.headers['cache-control'], 'no-store');
      assert.equal((await app.inject('/api/preparation')).statusCode, 401);
      assert.equal(
        (await app.inject({ url: '/api/preparation', cookies })).json().status,
        'profile-required',
      );
      const profile = {
        candidate: {
          fullName: 'Example Candidate',
          email: 'candidate@example.test',
          location: 'Hyderabad',
        },
        preferences: { titles: ['React Engineer'], techStack: ['React', 'TypeScript'] },
        application: { yearsOfExperience: 4 },
      };
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: '/api/profile',
            cookies,
            headers: { origin },
            payload: { revision: 0, profile },
          })
        ).statusCode,
        403,
      );
      const competingSaves = await Promise.all(
        Array.from({ length: 2 }, () =>
          app.inject({
            method: 'PUT',
            url: '/api/profile',
            cookies,
            headers,
            payload: { revision: 0, profile },
          }),
        ),
      );
      assert.deepEqual(competingSaves.map((response) => response.statusCode).sort(), [200, 409]);
      assert.equal((await app.inject({ url: '/api/profile', cookies })).json().revision, 1);
      const updatedProfile = await app.inject({
        method: 'PUT',
        url: '/api/profile',
        cookies,
        headers,
        payload: {
          revision: 1,
          profile: {
            ...profile,
            application: { yearsOfExperience: 5 },
            accessibility: { reducedMotion: true },
          },
        },
      });
      assert.equal(updatedProfile.statusCode, 200);
      assert.equal(updatedProfile.json().revision, 2);
      assert.deepEqual(updatedProfile.json().profile.accessibility, { reducedMotion: true });
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: '/api/profile',
            cookies,
            headers,
            payload: { revision: 1, profile },
          })
        ).statusCode,
        409,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: '/api/profile',
            cookies,
            headers,
            payload: { revision: 2, ownerId: randomUUID(), profile },
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: '/api/profile',
            cookies,
            headers,
            payload: {
              revision: 2,
              profile: { ...profile, application: { yearsOfExperience: -1 } },
            },
          })
        ).statusCode,
        400,
      );
      const otherOwner = randomUUID();
      const otherEmail = `${otherOwner}@example.test`;
      await database.db
        .insert(users)
        .values({ id: otherOwner, email: otherEmail, passwordHash: await passwordHash(password) });
      const otherToken = await new Auth(database).login(otherEmail, password);
      assert.ok(otherToken);
      assert.equal(
        (
          await app.inject({ url: '/api/profile', cookies: { [cookieValue.name]: otherToken } })
        ).json().profile,
        null,
      );
      const persistedProfile = (await app.inject({ url: '/api/profile', cookies })).json();
      assert.equal(persistedProfile.profile.application.yearsOfExperience, 5);
      assert.deepEqual(persistedProfile.profile.accessibility, { reducedMotion: true });
      assert.equal(persistedProfile.revision, 2);
      const preparation = await app.inject({ url: '/api/preparation', cookies });
      assert.equal(preparation.statusCode, 200);
      assert.equal(preparation.headers['cache-control'], 'no-store');
      assert.equal(preparation.json().profileRevision, 2);
      assert.equal(preparation.json().method, 'rules-v1');
      assert.ok(!preparation.body.includes(profile.candidate.email));
      assert.equal(
        (
          await app.inject({ url: '/api/preparation', cookies: { [cookieValue.name]: otherToken } })
        ).json().status,
        'profile-required',
      );
      assert.equal(
        (await app.inject({ url: `/api/preparation?ownerId=${otherOwner}`, cookies })).statusCode,
        400,
      );
      allowRequest = false;
      assert.equal((await app.inject({ url: '/api/preparation', cookies })).statusCode, 429);
      allowRequest = true;
      assert.deepEqual(
        (await app.inject({ url: '/api/profile', cookies })).json(),
        persistedProfile,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/searches',
            cookies,
            headers: { origin },
            payload: request,
          })
        ).statusCode,
        403,
      );
      const created = await app.inject({
        method: 'POST',
        url: '/api/searches',
        cookies,
        headers,
        payload: request,
      });
      assert.equal(created.statusCode, 202);
      const pendingExportUrl = `/api/searches/${created.json().runId}/export`;
      assert.equal((await app.inject({ url: pendingExportUrl, cookies })).statusCode, 409);
      const exportUrl = `/api/searches/${command.aggregateId}/export`;
      assert.equal((await app.inject(exportUrl)).statusCode, 401);
      assert.equal(
        (await app.inject({ url: exportUrl, cookies: { [cookieValue.name]: otherToken } }))
          .statusCode,
        404,
      );
      assert.equal(
        (await app.inject({ url: '/api/searches/invalid/export', cookies })).statusCode,
        400,
      );
      assert.equal(
        (await app.inject({ url: `/api/searches/${randomUUID()}/export`, cookies })).statusCode,
        404,
      );
      const emptyExport = await app.inject({ url: exportUrl, cookies });
      assert.equal(emptyExport.statusCode, 200);
      assert.deepEqual(emptyExport.json(), {
        schemaVersion: 1,
        runId: command.aggregateId,
        status: 'completed',
        sourceOutcomes: null,
        // CS-26: the export route re-parses the stored request through the
        // current createSearchSchema (app.ts), so a historical row saved
        // before `origin` existed still comes back with the schema's
        // default applied - this is the export endpoint's own existing,
        // intentional normalization behavior, not something CS-26 changed.
        request: { ...request, origin: 'manual' },
        jobs: [],
      });
      assert.equal(emptyExport.headers['cache-control'], 'no-store');
      assert.equal(
        emptyExport.headers['content-disposition'],
        `attachment; filename="careerscope-search-${command.aggregateId}.json"`,
      );
      assert.match(String(emptyExport.headers['content-type']), /^application\/json/);
      const populatedRun = await database.createSearch(ownerId, 'export-fixture', request);
      const populatedCommand = (await database.unpublished()).find(
        (entry) => entry.command.aggregateId === populatedRun.id,
      )!.command;
      const populatedFence = await database.claim(populatedCommand.id);
      assert.ok(populatedFence);
      await database.complete(populatedCommand, populatedFence, [
        {
          fingerprint: 'export-synthetic',
          sourceJobId: 'export-synthetic',
          title: '=Synthetic "React" Engineer',
          company: 'Example',
          location: 'Remote',
          description: 'First line\nSecond line <script>untrusted</script>',
          source: 'himalayas',
          sourceUrl: 'https://himalayas.app/jobs/synthetic',
          applyUrl: 'https://example.test/apply',
          postedAt: null,
        },
      ]);
      await database.pool.query(
        'UPDATE search_jobs SET data = data || $1::jsonb WHERE run_id = $2',
        [JSON.stringify({ privateNotes: 'must-not-export' }), populatedRun.id],
      );
      const populatedExport = await app.inject({
        url: `/api/searches/${populatedRun.id}/export`,
        cookies,
      });
      assert.equal(populatedExport.statusCode, 200);
      assert.equal(populatedExport.json().jobs.length, 1);
      assert.equal(populatedExport.json().jobs[0].title, '=Synthetic "React" Engineer');
      assert.equal(
        populatedExport.json().jobs[0].description,
        'First line\nSecond line <script>untrusted</script>',
      );
      assert.equal(populatedExport.json().jobs[0].source, 'himalayas');
      assert.equal(populatedExport.json().jobs[0].match, null);
      assert.doesNotMatch(
        populatedExport.body,
        /must-not-export|candidate@example.test|passwordHash|matchingProfile|ownerId/,
      );
      const snapshot = await database.getSearch(ownerId, created.json().runId);
      const jobId = (
        await database.pool.query('SELECT id FROM search_jobs WHERE run_id = $1', [populatedRun.id])
      ).rows[0].id;
      assert.equal((await app.inject('/api/leads')).statusCode, 401);
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/leads',
            cookies,
            headers: { origin },
            payload: { jobId },
          })
        ).statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/leads',
            cookies,
            headers,
            payload: { jobId, ownerId: otherOwner },
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/leads',
            cookies,
            headers,
            payload: { jobId: randomUUID() },
          })
        ).statusCode,
        404,
      );
      const leadRepository = new LeadRepository(database);
      assert.equal(await leadRepository.save(otherOwner, { jobId }), null);
      const saves = await Promise.all(
        Array.from({ length: 6 }, () =>
          app.inject({ method: 'POST', url: '/api/leads', cookies, headers, payload: { jobId } }),
        ),
      );
      assert.ok(saves.every((response) => response.statusCode === 200));
      assert.equal(new Set(saves.map((response) => response.json().id)).size, 1);
      const lead = saves[0]!.json();
      const leadUrl = `/api/leads/${lead.id}`;
      const hydrated = await app.inject({ url: `/api/leads/by-job/${jobId}`, cookies });
      assert.equal(hydrated.statusCode, 200);
      assert.equal(hydrated.json().lead.id, lead.id);
      assert.equal(
        (
          await app.inject({
            url: `/api/leads/by-job/${jobId}`,
            cookies: { [cookieValue.name]: otherToken },
          })
        ).json().lead,
        null,
      );
      assert.equal(
        (await app.inject({ url: `/api/leads/by-job/${randomUUID()}`, cookies })).json().lead,
        null,
      );
      assert.equal(
        (await app.inject({ url: '/api/leads/by-job/not-a-uuid', cookies })).statusCode,
        400,
      );
      assert.equal(lead.revision, 1);
      assert.equal(lead.status, 'saved');
      assert.doesNotMatch(saves[0]!.body, /must-not-export/);
      for (const suffix of ['', '/history']) {
        assert.equal(
          (await app.inject({ url: leadUrl + suffix, cookies: { [cookieValue.name]: otherToken } }))
            .statusCode,
          404,
        );
      }
      assert.equal(
        (
          await app.inject({ url: '/api/leads', cookies: { [cookieValue.name]: otherToken } })
        ).json().items.length,
        0,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: leadUrl,
            cookies: { [cookieValue.name]: otherToken },
            headers: {
              origin,
              'x-csrf-token': (
                await app.inject({
                  url: '/api/session',
                  cookies: { [cookieValue.name]: otherToken },
                })
              ).json().csrf,
            },
            payload: { revision: 1, notes: 'not mine', status: 'saved', tags: ['not mine'] },
          })
        ).statusCode,
        404,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: leadUrl,
            cookies,
            headers: { origin },
            payload: { revision: 1, notes: '', status: 'saved' },
          })
        ).statusCode,
        403,
      );
      for (const invalid of [
        // 'applied' became a real pipeline stage; 'hired' is still not one, so
        // this keeps asserting that an unknown status is refused.
        { revision: 1, notes: '', status: 'hired' },
        { revision: 1, notes: '', status: 'applied' },
        { revision: 0, notes: '', status: 'saved' },
        { revision: 1, notes: 'x'.repeat(10001), status: 'saved' },
        { revision: 1, notes: '', status: 'saved', ownerId },
        { revision: 1, notes: '', status: 'saved', tags: ['Frontend', ' frontend '] },
        { revision: 1, notes: '', status: 'saved', tags: [''] },
        { revision: 1, notes: '', status: 'saved', tags: ['Remote, hybrid'] },
        { revision: 1, notes: '', status: 'saved', tags: ['x'.repeat(33)] },
        {
          revision: 1,
          notes: '',
          status: 'saved',
          tags: Array.from({ length: 13 }, (_, i) => `tag-${i}`),
        },
        { revision: 1, notes: '', status: 'saved', tags: ['with\nnewline'] },
        {
          revision: 1,
          notes: '',
          status: 'applied',
          applicationEvidence: {
            method: 'Employer website',
            appliedAt: new Date(Date.now() + 60_000).toISOString(),
            confirmation: 'unknown',
            source: '',
            confidence: 'unknown',
          },
        },
      ])
        assert.equal(
          (await app.inject({ method: 'PUT', url: leadUrl, cookies, headers, payload: invalid }))
            .statusCode,
          400,
        );
      const updates = await Promise.all(
        Array.from({ length: 2 }, (_, index) =>
          app.inject({
            method: 'PUT',
            url: leadUrl,
            cookies,
            headers,
            payload: { revision: 1, notes: `Private note ${index}`, status: 'saved' },
          }),
        ),
      );
      assert.deepEqual(updates.map((response) => response.statusCode).sort(), [200, 409]);
      const revised = updates.find((response) => response.statusCode === 200)!.json();
      const archived = await app.inject({
        method: 'PUT',
        url: leadUrl,
        cookies,
        headers,
        payload: { revision: revised.revision, notes: revised.notes, status: 'archived' },
      });
      assert.equal(archived.statusCode, 200);
      assert.equal((await app.inject({ url: '/api/leads', cookies })).json().items.length, 0);
      assert.equal(
        (await app.inject({ url: '/api/leads?status=archived', cookies })).json().items[0].id,
        lead.id,
      );
      const duplicate = (
        await app.inject({
          method: 'POST',
          url: '/api/leads',
          cookies,
          headers,
          payload: { jobId },
        })
      ).json();
      assert.equal(duplicate.status, 'archived');
      assert.equal(duplicate.notes, revised.notes);
      assert.equal(duplicate.revision, 3);
      const restored = await app.inject({
        method: 'PUT',
        url: leadUrl,
        cookies,
        headers,
        payload: { revision: 3, notes: revised.notes, status: 'saved' },
      });
      assert.equal(restored.json().revision, 4);
      const tagged = await app.inject({
        method: 'PUT',
        url: leadUrl,
        cookies,
        headers,
        payload: {
          revision: 4,
          notes: revised.notes,
          status: 'saved',
          tags: ['  Frontend ', 'Remote'],
        },
      });
      assert.equal(tagged.statusCode, 200, tagged.body);
      assert.equal(tagged.json().revision, 5);
      assert.deepEqual(tagged.json().tags, ['Frontend', 'Remote']);
      for (const invalidTags of [
        [null],
        ['   '],
        ['Remote, hybrid'],
        ['x'.repeat(33)],
        [' Remote'],
        ['with\nnewline'],
        ['Frontend', 'frontend'],
        Array.from({ length: 13 }, (_, index) => `tag-${index}`),
      ]) {
        await assert.rejects(
          database.pool.query(
            'UPDATE saved_leads SET tags = $1::text[] WHERE owner_id = $2 AND id = $3',
            [invalidTags, ownerId, lead.id],
          ),
          (error: { code?: string }) => error.code === '23514',
          `the database rejects invalid saved-job tags ${String(invalidTags)}`,
        );
        await assert.rejects(
          database.pool.query(
            'UPDATE lead_history SET tags = $1::text[] WHERE owner_id = $2 AND lead_id = $3 AND revision = 5',
            [invalidTags, ownerId, lead.id],
          ),
          (error: { code?: string }) => error.code === '23514',
          `the database rejects invalid saved-job tag history ${String(invalidTags)}`,
        );
      }
      const noop = await app.inject({
        method: 'PUT',
        url: leadUrl,
        cookies,
        headers,
        payload: { revision: 5, notes: revised.notes, status: 'saved' },
      });
      assert.equal(noop.json().revision, 5);
      const audit = await app.inject({ url: `${leadUrl}/history`, cookies });
      assert.deepEqual(
        audit.json().items.map((entry: { revision: number }) => entry.revision),
        [5, 4, 3, 2, 1],
      );
      assert.deepEqual(
        audit.json().items.map((entry: { notesChanged: boolean }) => entry.notesChanged),
        [false, false, false, true, false],
      );
      assert.deepEqual(
        audit.json().items.map((entry: { tagsChanged: boolean }) => entry.tagsChanged),
        [true, false, false, false, false],
      );
      assert.deepEqual(audit.json().items[0].tags, ['Frontend', 'Remote']);
      assert.doesNotMatch(audit.body, /Private note/);
      assert.equal(audit.headers['cache-control'], 'no-store');
      assert.equal((await app.inject({ url: '/api/leads?limit=51', cookies })).statusCode, 400);
      assert.equal(
        // Same reason as above: 'applied' is now a real stage, 'hired' is not.
        (await app.inject({ url: '/api/leads?status=hired', cookies })).statusCode,
        400,
      );
      assert.equal(
        (await app.inject({ url: `${leadUrl}/history?before=invalid`, cookies })).statusCode,
        400,
      );
      assert.equal(
        (await app.inject({ url: `${leadUrl}/history?before=3`, cookies })).json().items.length,
        2,
      );
      for (let revision = 5; revision < 30; revision += 1) {
        await leadRepository.update(ownerId, lead.id, {
          revision,
          status: 'saved',
          notes: `History fixture ${revision}`,
        });
      }
      const firstHistory = await leadRepository.history(ownerId, lead.id, {});
      assert.equal(firstHistory?.items.length, 25);
      assert.equal(firstHistory?.nextCursor, 6);
      assert.equal(
        (await leadRepository.history(ownerId, lead.id, { before: firstHistory?.nextCursor }))
          ?.items.length,
        5,
      );
      const secondJob = (
        await database.pool.query(
          'SELECT id FROM search_jobs WHERE owner_id = $1 AND run_id <> $2 LIMIT 1',
          [ownerId, populatedRun.id],
        )
      ).rows[0].id;
      const secondLead = await leadRepository.save(ownerId, { jobId: secondJob });
      assert.ok(secondLead);
      const appliedWithoutEvidence = await app.inject({
        method: 'PUT',
        url: `/api/leads/${secondLead.id}`,
        cookies,
        headers,
        payload: { revision: 1, notes: '', status: 'applied' },
      });
      assert.equal(appliedWithoutEvidence.statusCode, 400);
      assert.equal((await leadRepository.get(ownerId, secondLead.id))?.status, 'saved');
      assert.equal((await leadRepository.get(ownerId, secondLead.id))?.revision, 1);

      const candidateClaim = {
        method: 'Employer website',
        appliedAt: new Date(Date.now() - 60_000).toISOString(),
        confirmation: 'received',
        source: 'Candidate reported confirmation email',
        confidence: 'medium',
      };
      const applied = await app.inject({
        method: 'PUT',
        url: `/api/leads/${secondLead.id}`,
        cookies,
        headers,
        payload: {
          revision: 1,
          notes: '',
          status: 'applied',
          applicationEvidence: candidateClaim,
        },
      });
      assert.equal(applied.statusCode, 200, applied.body);
      assert.equal(applied.json().status, 'applied');
      assert.deepEqual(applied.json().applicationEvidence, candidateClaim);
      assert.equal(applied.json().revision, 2);
      const duplicateClaim = await app.inject({
        method: 'PUT',
        url: `/api/leads/${secondLead.id}`,
        cookies,
        headers,
        payload: {
          revision: 2,
          notes: '',
          status: 'applied',
          // Property order intentionally differs from the first request: the
          // persisted value is PostgreSQL jsonb, whose object order is not an
          // API-level semantic difference.
          applicationEvidence: {
            confidence: candidateClaim.confidence,
            source: candidateClaim.source,
            method: candidateClaim.method,
            confirmation: candidateClaim.confirmation,
            appliedAt: candidateClaim.appliedAt,
          },
        },
      });
      assert.equal(duplicateClaim.statusCode, 200, duplicateClaim.body);
      assert.equal(duplicateClaim.json().revision, 2);
      for (const path of [`/api/leads/${secondLead.id}`, `/api/leads/${secondLead.id}/history`]) {
        const foreignRead: { statusCode: number; body: string } = await app.inject({
          url: path,
          cookies: { [cookieValue.name]: otherToken },
        });
        assert.equal(foreignRead.statusCode, 404);
        assert.doesNotMatch(foreignRead.body, /Candidate reported confirmation|Employer website/);
      }
      await assert.rejects(
        database.pool.query(
          `UPDATE saved_leads SET application_evidence = $1::jsonb WHERE owner_id = $2 AND id = $3`,
          [JSON.stringify({ ...candidateClaim, unrecognized: true }), ownerId, secondLead.id],
        ),
      );
      const applicationHistory = await app.inject({
        url: `/api/leads/${secondLead.id}/history`,
        cookies,
      });
      assert.equal(applicationHistory.statusCode, 200);
      const claimEntry = applicationHistory.json().items[0];
      assert.equal(claimEntry.revision, 2);
      assert.equal(claimEntry.previousStatus, 'saved');
      assert.equal(claimEntry.status, 'applied');
      assert.equal(claimEntry.notesChanged, false);
      assert.equal(claimEntry.applicationEvidenceChanged, true);
      assert.deepEqual(claimEntry.applicationEvidence, candidateClaim);
      const removedClaim = await app.inject({
        method: 'PUT',
        url: `/api/leads/${secondLead.id}`,
        cookies,
        headers,
        payload: {
          revision: 2,
          notes: '',
          status: 'applied',
          applicationEvidence: null,
        },
      });
      assert.equal(removedClaim.statusCode, 400);
      assert.deepEqual(
        (await leadRepository.get(ownerId, secondLead.id))?.applicationEvidence,
        candidateClaim,
      );
      const archivedApplication = await app.inject({
        method: 'PUT',
        url: `/api/leads/${secondLead.id}`,
        cookies,
        headers,
        payload: { revision: 2, notes: '', status: 'archived' },
      });
      assert.equal(archivedApplication.statusCode, 200, archivedApplication.body);
      assert.equal(archivedApplication.json().status, 'archived');
      assert.deepEqual(archivedApplication.json().applicationEvidence, candidateClaim);
      const restoredApplication = await app.inject({
        method: 'PUT',
        url: `/api/leads/${secondLead.id}`,
        cookies,
        headers,
        payload: { revision: 3, notes: '', status: 'saved' },
      });
      assert.equal(restoredApplication.statusCode, 200, restoredApplication.body);
      assert.equal(restoredApplication.json().status, 'saved');
      assert.deepEqual(restoredApplication.json().applicationEvidence, candidateClaim);
      const restoredHistory = await app.inject({
        url: `/api/leads/${secondLead.id}/history`,
        cookies,
      });
      assert.deepEqual(
        restoredHistory
          .json()
          .items.slice(0, 2)
          .map((entry: { status: string }) => entry.status),
        ['saved', 'archived'],
      );
      assert.equal(restoredHistory.json().items[0].applicationEvidenceChanged, false);
      await database.pool.query('UPDATE saved_leads SET created_at = $1 WHERE owner_id = $2', [
        '2026-09-14T00:00:00.123456Z',
        ownerId,
      ]);
      const firstPage = await leadRepository.list(ownerId, { limit: 1 });
      assert.ok(firstPage.nextCursor);
      const secondPage = await leadRepository.list(ownerId, {
        limit: 1,
        before: firstPage.nextCursor,
      });
      assert.equal(secondPage.items.length, 1);
      assert.notEqual(firstPage.items[0]!.id, secondPage.items[0]!.id);
      assert.equal(secondPage.nextCursor, null);
      await assert.rejects(
        database.pool.query(
          "INSERT INTO lead_history (id, owner_id, lead_id, revision, status, notes_changed) VALUES ($1, $2, $3, 100, 'saved', 0)",
          [randomUUID(), otherOwner, lead.id],
        ),
      );
      await assert.rejects(
        // The database, not just the API, refuses a status outside the pipeline.
        // 'applied' is now a real stage, so 'hired' carries the original intent.
        database.pool.query("UPDATE saved_leads SET status = 'hired' WHERE id = $1", [lead.id]),
      );
      assert.equal(snapshot?.profileRevision, 2);
      assert.equal(snapshot?.matchingProfile?.application.yearsOfExperience, 5);
      assert.deepEqual(Object.keys(snapshot!.matchingProfile!.candidate), [
        'location',
        'educationLevel',
      ]);
      assert.equal(snapshot!.matchingProfile!.candidate.educationLevel, null);
      const profileRequest = { ...request, useProfileTitles: true };
      const profileDiscovery = await database.createSearch(
        ownerId,
        'saved-role-discovery',
        profileRequest,
      );
      assert.equal(profileDiscovery.request.useProfileTitles, true);
      assert.equal(profileDiscovery.profileRevision, 2);
      assert.deepEqual(
        profileDiscovery.matchingProfile?.preferences.titles,
        profile.preferences.titles,
      );
      assert.equal(await database.getSearch(otherOwner, profileDiscovery.id), undefined);
      const beforeRejected = (
        await database.pool.query('SELECT count(*)::int AS count FROM outbox_events')
      ).rows[0].count;
      await assert.rejects(
        database.createSearch(otherOwner, 'missing-profile-discovery', profileRequest),
        Conflict,
      );
      assert.equal(
        (await database.pool.query('SELECT count(*)::int AS count FROM outbox_events')).rows[0]
          .count,
        beforeRejected,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: '/api/profile',
            cookies,
            headers,
            payload: {
              revision: 2,
              profile: {
                ...profile,
                preferences: {
                  ...profile.preferences,
                  titles: ['Python Developer', 'FastAPI Engineer'],
                },
                application: { yearsOfExperience: 6 },
              },
            },
          })
        ).statusCode,
        200,
      );
      const replayed = await app.inject({
        method: 'POST',
        url: '/api/searches',
        cookies,
        headers,
        payload: request,
      });
      assert.equal(replayed.json().runId, created.json().runId);
      const profileReplay = await database.createSearch(
        ownerId,
        'saved-role-discovery',
        profileRequest,
      );
      assert.equal(profileReplay.id, profileDiscovery.id);
      assert.equal(profileReplay.profileRevision, 2);
      assert.deepEqual(profileReplay.matchingProfile, profileDiscovery.matchingProfile);
      assert.equal(
        (await database.getSearch(ownerId, replayed.json().runId))?.matchingProfile?.application
          .yearsOfExperience,
        5,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/searches',
            cookies,
            headers,
            payload: { ...request, query: 'Python' },
          })
        ).statusCode,
        409,
      );
      assert.equal(
        (await app.inject({ url: `/api/searches/${created.json().runId}`, cookies })).statusCode,
        200,
      );
      assert.equal(
        (await app.inject({ url: `/api/searches/${randomUUID()}`, cookies })).statusCode,
        404,
      );
      const cancelUrl = `/api/searches/${created.json().runId}/cancel`;
      assert.equal(
        (await app.inject({ method: 'POST', url: cancelUrl, headers: { origin } })).statusCode,
        401,
      );
      assert.equal(
        (await app.inject({ method: 'POST', url: cancelUrl, cookies, headers: { origin } }))
          .statusCode,
        403,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/searches/invalid/cancel',
            cookies,
            headers,
          })
        ).statusCode,
        400,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: `/api/searches/${randomUUID()}/cancel`,
            cookies,
            headers,
          })
        ).statusCode,
        404,
      );
      const cancelled = await app.inject({ method: 'POST', url: cancelUrl, cookies, headers });
      assert.equal(cancelled.statusCode, 200);
      assert.equal(cancelled.json().status, 'cancelled');
      assert.deepEqual(
        (await app.inject({ method: 'POST', url: cancelUrl, cookies, headers })).json(),
        cancelled.json(),
      );
      allowRequest = false;
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/leads',
            cookies,
            headers,
            payload: { jobId },
          })
        ).statusCode,
        429,
      );
      assert.equal(
        (
          await app.inject({
            method: 'PUT',
            url: leadUrl,
            cookies,
            headers,
            payload: { revision: 30, notes: '', status: 'saved' },
          })
        ).statusCode,
        429,
      );
      assert.equal((await app.inject({ url: exportUrl, cookies })).statusCode, 429);
      assert.equal(
        (await app.inject({ method: 'POST', url: cancelUrl, cookies, headers })).statusCode,
        429,
      );
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/login',
            headers: { origin },
            payload: { email: `${ownerId}@example.test`, password },
          })
        ).statusCode,
        429,
      );
      assert.equal(
        (await app.inject({ method: 'POST', url: '/api/logout', cookies, headers })).statusCode,
        200,
      );
      assert.equal((await app.inject({ url: '/api/searches', cookies })).statusCode, 401);
    } finally {
      await app.close();
    }
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

// CS-22: the parsed resume never reached matching - collect.ts hardcoded
// derived: null regardless of what the owner had actually uploaded. This
// proves createSearch snapshots the most recent successfully-parsed resume's
// derived skills/titles/years onto matchingProfile, distinguishes "no resume"
// from "resume present" (never silently defaults one into looking like the
// other), and that a rejected or superseded parse is not used.
test('createSearch snapshots the latest parsed resume and recompute retries stale snapshots', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const ownerId = randomUUID();
    await database.db.insert(users).values({
      id: ownerId,
      email: `${ownerId}@example.test`,
      passwordHash: 'synthetic-not-a-login',
    });
    const request = { query: 'React', sources: ['remoteok'] as ['remoteok'] };
    const profileRepo = new ProfileRepository(database);
    const syntheticProfile = writableProfileSchema.parse({
      candidate: {
        fullName: 'Example Candidate',
        email: 'candidate@example.test',
        location: 'Hyderabad',
      },
      preferences: { titles: ['React Engineer'], techStack: ['React'] },
      application: { yearsOfExperience: 2 },
    });
    await profileRepo.save(ownerId, { revision: 0, profile: syntheticProfile });

    // No resume uploaded yet: derived must be null, not omitted or defaulted
    // to something indistinguishable from "resume present but empty".
    const beforeResume = await database.createSearch(ownerId, 'before-resume', request);
    assert.equal(beforeResume.matchingProfile?.derived, null);
    const storedJob = normalizeJob(
      {
        source: 'remoteok',
        sourceJobId: 'resume-recompute-fixture',
        title: 'Platform Engineer',
        companyName: 'Synthetic Employer',
        location: 'Remote',
        isRemote: true,
        hasFullDescription: true,
        description: 'Build and operate a Terraform infrastructure platform. '.repeat(15),
        sourceUrl: 'https://example.test/jobs/terraform',
        applyUrl: 'https://example.test/apply/terraform',
      },
      { now: beforeResume.createdAt.getTime() },
    );
    const beforeCommand = (await database.unpublished(['search.collect'])).find(
      (item) => item.command.aggregateId === beforeResume.id,
    )?.command;
    assert.ok(beforeCommand);
    const beforeFence = await database.claim(beforeCommand!.id);
    assert.ok(await database.startSearch(beforeCommand!, beforeFence!));
    const collectedJob = collectedJobSchema.parse({
      fingerprint: storedJob.fingerprint,
      sourceJobId: storedJob.sourceJobId,
      title: storedJob.title,
      company: storedJob.company.name,
      location: storedJob.location,
      description: storedJob.descriptionText,
      source: 'remoteok',
      sourceUrl: storedJob.sourceUrl,
      sourceLinks: [{ source: 'remoteok', url: storedJob.sourceUrl }],
      applyUrl: storedJob.applyUrl,
      postedAt: storedJob.postedAt,
      match: matchBreakdownSchema.parse(
        scoreJob(storedJob, buildCandidateContext(beforeResume.matchingProfile!), {
          now: beforeResume.createdAt.getTime(),
        }),
      ),
      matchingInput: storedJob,
    });
    const collectionOutcomes: SourceOutcome[] = [
      { source: 'remoteok', status: 'completed', accepted: 1, limited: false, errorCode: null },
    ];
    assert.equal(
      await database.completeCollection(
        beforeCommand!,
        beforeFence!,
        [collectedJob],
        collectionOutcomes,
        beforeResume.matchingProfile?.derived ?? null,
      ),
      true,
    );
    const storedJobRow = await database.pool.query<{ id: string }>(
      'SELECT id FROM search_jobs WHERE owner_id = $1 AND run_id = $2 AND fingerprint = $3',
      [ownerId, beforeResume.id, storedJob.fingerprint],
    );
    const storedJobId = storedJobRow.rows[0]!.id;
    const leadRepository = new LeadRepository(database);
    const savedLead = await leadRepository.save(ownerId, { jobId: storedJobId });
    assert.ok(savedLead);
    assert.equal('matchingInput' in savedLead.data, false);
    const concurrentFingerprint = `${storedJob.fingerprint}-save-lock`;
    const concurrentJobId = randomUUID();
    const concurrentJob = { ...collectedJob, fingerprint: concurrentFingerprint };
    await database.pool.query(
      `INSERT INTO search_jobs (id, run_id, owner_id, fingerprint, data)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        concurrentJobId,
        beforeResume.id,
        ownerId,
        concurrentFingerprint,
        JSON.stringify(concurrentJob),
      ],
    );
    const saveLock = await database.pool.connect();
    await saveLock.query('BEGIN');
    await saveLock.query('SELECT pg_advisory_xact_lock(hashtext($1))', [ownerId]);
    let concurrentSaveSettled = false;
    const concurrentSavePromise = leadRepository
      .save(ownerId, { jobId: concurrentJobId })
      .then((lead) => {
        concurrentSaveSettled = true;
        return lead;
      });
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.equal(
        concurrentSaveSettled,
        false,
        'lead creation waits for owner recomputation lock',
      );
      await saveLock.query(
        `UPDATE search_jobs SET data = jsonb_set(data, '{match}', 'null'::jsonb)
         WHERE owner_id = $1 AND id = $2`,
        [ownerId, concurrentJobId],
      );
      await saveLock.query('COMMIT');
    } catch (error) {
      await saveLock.query('ROLLBACK');
      throw error;
    } finally {
      await saveLock.release();
    }
    const concurrentSavedLead = await concurrentSavePromise;
    assert.equal(concurrentSavedLead?.data.match, null);
    const racingSearch = await database.createSearch(ownerId, 'resume-collection-race', request);
    const racingCommand = (await database.unpublished(['search.collect'])).find(
      (item) => item.command.aggregateId === racingSearch.id,
    )?.command;
    assert.ok(racingCommand);
    const racingFence = await database.claim(racingCommand!.id);
    assert.ok(await database.startSearch(racingCommand!, racingFence!));
    const racingSearchAfter = await database.createSearch(
      ownerId,
      'resume-collection-after-recompute',
      request,
    );
    const racingCommandAfter = (await database.unpublished(['search.collect'])).find(
      (item) => item.command.aggregateId === racingSearchAfter.id,
    )?.command;
    assert.ok(racingCommandAfter);
    const racingFenceAfter = await database.claim(racingCommandAfter.id);
    assert.ok(await database.startSearch(racingCommandAfter, racingFenceAfter!));

    const uploads = new ResumeUploadRepository(database);
    const settle = async (key: string, derived: DerivedResume) => {
      const reserved = await uploads.reserve(ownerId, key, 'synthetic-resumes', {
        sha256: 'a'.repeat(64),
        bytes: 100,
        contentType: 'application/pdf',
      });
      const queued = await uploads.queueStoredUpload(ownerId, reserved.id, 'v1');
      const command = await database.command(queued!.commandId!);
      const fence = await database.claim(command!.id);
      await uploads.settleParse(command!, fence!, {
        status: 'parsed',
        parsed: {
          format: 'pdf',
          text: 'Synthetic resume text body, forty characters minimum.',
          derived,
        },
      });
    };

    await settle('first-resume', {
      techStack: ['Kubernetes'],
      recentSkills: [],
      titles: [],
      yearsOfExperience: 3,
      education: [],
      educationClaims: [],
      experience: [],
      experienceClaims: [],
      extractionEvidence: [],
    });
    const afterFirstResume = await database.createSearch(ownerId, 'after-first-resume', request);
    assert.deepEqual(afterFirstResume.matchingProfile?.derived?.techStack, ['Kubernetes']);
    assert.equal(afterFirstResume.matchingProfile?.derived?.yearsOfExperience, 3);

    // A second, later resume must override the first - matching always uses
    // the most recent parse, not the first one it finds.
    await settle('second-resume', {
      techStack: ['Terraform'],
      recentSkills: [],
      titles: [],
      yearsOfExperience: 5,
      education: [],
      educationClaims: [],
      experience: [],
      experienceClaims: [],
      extractionEvidence: [],
    });
    const recomputeCommands = await database.unpublished(['search.recompute']);
    assert.ok(recomputeCommands.length >= 1);
    const recomputeCommand = recomputeCommands.at(-1)!.command;
    assert.equal(recomputeCommand.type, 'search.recompute');
    assert.equal(recomputeCommand.ownerId, ownerId);
    assert.equal(recomputeCommand.aggregateId.length > 0, true);
    const recomputeFence = await database.claim(recomputeCommand.id);
    assert.ok(recomputeFence);
    let racedCollection = false;
    const recomputeDatabase = new Proxy(database, {
      get(target, property) {
        if (property === 'resumeRecomputeSnapshot')
          return async (targetOwnerId: string) => {
            const snapshot = await target.resumeRecomputeSnapshot(targetOwnerId);
            if (!racedCollection) {
              racedCollection = true;
              await settle('third-resume', {
                techStack: ['Go'],
                recentSkills: [],
                titles: [],
                yearsOfExperience: 6,
                education: [],
                educationClaims: [],
                experience: [],
                experienceClaims: [],
                extractionEvidence: [],
              });
              const racingMatch = scoreJob(
                storedJob,
                buildCandidateContext(racingSearch.matchingProfile!),
                { now: racingSearch.createdAt.getTime() },
              );
              assert.equal(
                await target.completeCollection(
                  racingCommand!,
                  racingFence!,
                  [{ ...collectedJob, match: matchBreakdownSchema.parse(racingMatch) }],
                  collectionOutcomes,
                  racingSearch.matchingProfile?.derived ?? null,
                ),
                true,
              );
            }
            return snapshot;
          };
        const value = Reflect.get(target, property, target) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    }) as Database;
    const recomputeHandler = resumeRecomputeHandler(recomputeDatabase);
    // The stale snapshot is fenced at completion (a newer parse and a
    // collection committed while it was scored), and the handler
    // re-snapshots inside the same delivery instead of burning a queue
    // attempt: the one delivery settles against the latest resume and
    // includes jobs committed during the stale attempt.
    assert.equal(
      await recomputeHandler(recomputeCommand, recomputeFence, new AbortController().signal),
      true,
      'stale snapshot is rejected and re-snapshotted inside the same delivery',
    );
    const racingMatchAfter = scoreJob(
      storedJob,
      buildCandidateContext(racingSearchAfter.matchingProfile!),
      { now: racingSearchAfter.createdAt.getTime() },
    );
    assert.equal(
      await database.completeCollection(
        racingCommandAfter,
        racingFenceAfter!,
        [{ ...collectedJob, match: matchBreakdownSchema.parse(racingMatchAfter) }],
        collectionOutcomes,
        racingSearchAfter.matchingProfile?.derived ?? null,
      ),
      true,
      'collection can settle after a recompute has updated its running profile',
    );
    assert.deepEqual(
      (await leadRepository.get(ownerId, savedLead.id))?.data.match,
      matchBreakdownSchema.parse(racingMatchAfter),
      'newest search settlement refreshes an existing saved lead in the same transaction',
    );
    const lateSaveFingerprint = `${storedJob.fingerprint}-late-save-policy`;
    const oldRunJobId = randomUUID();
    const latestRunJobId = randomUUID();
    const lateSaveJob = { ...collectedJob, fingerprint: lateSaveFingerprint };
    await database.pool.query(
      `INSERT INTO search_jobs (id, run_id, owner_id, fingerprint, data)
       VALUES ($1, $2, $3, $4, $5::jsonb), ($6, $7, $3, $4, $8::jsonb)`,
      [
        oldRunJobId,
        beforeResume.id,
        ownerId,
        lateSaveFingerprint,
        JSON.stringify({ ...lateSaveJob, match: null }),
        latestRunJobId,
        racingSearchAfter.id,
        JSON.stringify({ ...lateSaveJob, match: matchBreakdownSchema.parse(racingMatchAfter) }),
      ],
    );
    const lateSavedLead = await leadRepository.save(ownerId, { jobId: oldRunJobId });
    assert.deepEqual(
      lateSavedLead?.data.match,
      matchBreakdownSchema.parse(racingMatchAfter),
      'saving an older run resolves its match from the latest completed run without another recompute',
    );
    const collectionCompensation = (await database.unpublished(['search.recompute'])).find(
      (item) => item.command.causationId === racingCommandAfter.id,
    )?.command;
    assert.ok(collectionCompensation);
    const compensationFence = await database.claim(collectionCompensation.id);
    assert.ok(compensationFence);
    assert.equal(
      await resumeRecomputeHandler(database)(
        collectionCompensation,
        compensationFence,
        new AbortController().signal,
      ),
      true,
      'the compensating command rescales jobs settled with the old profile',
    );
    assert.ok((await database.unpublished(['search.recompute'])).length >= 5);
    assert.deepEqual(
      (await database.getSearch(ownerId, beforeResume.id))?.matchingProfile?.derived?.techStack,
      ['Go'],
      'a successfully parsed resume refreshes a previously completed search',
    );
    const refreshedJob = await database.pool.query<{ data: { match: { resumeSkills: string[] } } }>(
      'SELECT data FROM search_jobs WHERE owner_id = $1 AND id = $2',
      [ownerId, storedJobId],
    );
    assert.deepEqual(refreshedJob.rows[0]?.data.match.resumeSkills, []);
    assert.deepEqual(
      (await leadRepository.get(ownerId, savedLead.id))?.data.match?.resumeSkills,
      [],
      'saved leads receive the refreshed match without replacing lead metadata',
    );
    const newestCompletedMatch = await database.pool.query<{ match: unknown }>(
      `SELECT job.data->'match' AS match FROM search_jobs job
       JOIN search_runs run ON run.id = job.run_id AND run.owner_id = job.owner_id
       WHERE job.owner_id = $1 AND job.fingerprint = $2 AND run.status IN ('completed', 'partial')
       ORDER BY run.created_at DESC, run.id DESC LIMIT 1`,
      [ownerId, storedJob.fingerprint],
    );
    assert.deepEqual(
      (await leadRepository.get(ownerId, savedLead.id))?.data.match,
      newestCompletedMatch.rows[0]?.match,
      'saved leads use the deterministic latest completed search score for a shared fingerprint',
    );
    const duplicateFingerprintRuns = await database.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM search_jobs job
       JOIN search_runs run ON run.id = job.run_id AND run.owner_id = job.owner_id
       WHERE job.owner_id = $1 AND job.fingerprint = $2 AND run.status IN ('completed', 'partial')`,
      [ownerId, storedJob.fingerprint],
    );
    assert.ok(Number(duplicateFingerprintRuns.rows[0]?.count) > 1);
    const refreshedRacingSearch = await database.getSearch(ownerId, racingSearch.id);
    assert.deepEqual(refreshedRacingSearch?.matchingProfile?.derived?.techStack, ['Go']);
    const racingJob = await database.pool.query<{
      data: { match: { resumeConsidered: boolean; resumeSkills: string[] } };
    }>('SELECT data FROM search_jobs WHERE owner_id = $1 AND run_id = $2', [
      ownerId,
      racingSearch.id,
    ]);
    assert.equal(racingJob.rows[0]?.data.match.resumeConsidered, true);
    const refreshedSearchAfter = await database.getSearch(ownerId, racingSearchAfter.id);
    assert.deepEqual(refreshedSearchAfter?.matchingProfile?.derived?.techStack, ['Go']);
    const racingJobAfter = await database.pool.query<{
      data: { match: { resumeConsidered: boolean } };
    }>('SELECT data FROM search_jobs WHERE owner_id = $1 AND run_id = $2', [
      ownerId,
      racingSearchAfter.id,
    ]);
    assert.equal(racingJobAfter.rows[0]?.data.match.resumeConsidered, true);
    const afterSecondResume = await database.createSearch(ownerId, 'after-second-resume', request);
    assert.deepEqual(afterSecondResume.matchingProfile?.derived?.techStack, ['Go']);
    assert.equal(afterSecondResume.matchingProfile?.derived?.yearsOfExperience, 6);

    // A rejected parse (corrupt/unreadable document) must never be treated as
    // resume data - the last genuinely *parsed* result still wins.
    const rejectedUpload = await uploads.reserve(ownerId, 'rejected-resume', 'synthetic-resumes', {
      sha256: 'b'.repeat(64),
      bytes: 100,
      contentType: 'application/pdf',
    });
    const rejectedQueued = await uploads.queueStoredUpload(ownerId, rejectedUpload.id, 'v1');
    const rejectedCommand = await database.command(rejectedQueued!.commandId!);
    const rejectedFence = await database.claim(rejectedCommand!.id);
    await uploads.settleParse(rejectedCommand!, rejectedFence!, {
      status: 'rejected',
      errorCode: 'invalid_document',
    });
    const afterRejected = await database.createSearch(ownerId, 'after-rejected', request);
    assert.deepEqual(afterRejected.matchingProfile?.derived?.techStack, ['Go']);

    // Owner isolation: a resume never leaks into another owner's profile.
    const otherOwner = randomUUID();
    await database.db.insert(users).values({
      id: otherOwner,
      email: `${otherOwner}@example.test`,
      passwordHash: 'synthetic-not-a-login',
    });
    await profileRepo.save(otherOwner, { revision: 0, profile: syntheticProfile });
    const otherSearch = await database.createSearch(otherOwner, 'other-owner-search', request);
    assert.equal(otherSearch.matchingProfile?.derived, null);

    // End to end: collect() actually folds the snapshotted derived skills into
    // the candidate context and scoring, closing CS-22's real gap - this was
    // never exercised before because collect.ts hardcoded derived: null
    // regardless of what searchHandler passed in.
    const withResume = await database.getSearch(ownerId, afterSecondResume.id);
    assert.ok(withResume?.matchingProfile);
    const candidateContext = buildCandidateContext(withResume.matchingProfile);
    assert.ok(candidateContext.resumeConsidered);
    assert.ok(candidateContext.skills.includes('Go'));
    assert.deepEqual(candidateContext.resumeSkills, ['Go']);

    const refreshedExistingSearch = await database.getSearch(ownerId, beforeResume.id);
    const refreshedContext = buildCandidateContext(refreshedExistingSearch!.matchingProfile!);
    assert.equal(refreshedContext.resumeConsidered, true);
    assert.deepEqual(refreshedContext.resumeSkills, ['Go']);

    const command = (await database.unpublished(['search.recompute'])).at(-1)!.command;
    // Create new durable commands using the exact stored envelope shape.
    async function seed(owner: string) {
      const cmd = { ...command, id: randomUUID(), ownerId: owner };
      await database.pool.query('INSERT INTO outbox_events(id,command) VALUES ($1,$2::jsonb)', [
        cmd.id,
        JSON.stringify(cmd),
      ]);
      const fence = await database.claim(cmd.id);
      assert.ok(fence);
      return { cmd, fence };
    }
    const first = await seed(ownerId);
    const other = await seed(otherOwner);
    const own = await database.resumeRecomputeSnapshot(ownerId);
    const different = await database.resumeRecomputeSnapshot(otherOwner);
    // 7.12: the snapshot stamps the CURRENT profile revision, and completion
    // refuses any other revision as stale - so this result keeps the
    // snapshot revision instead of inventing one.
    const snapshotRevision = own.searches[0]?.profileRevision;
    assert.equal(typeof snapshotRevision, 'number');
    const result = {
      ...own,
      searches: own.searches.map((search) => ({
        ...search,
        jobs: search.jobs.map((job) => ({ fingerprint: job.fingerprint, match: null })),
      })),
    };
    const read = async () =>
      (
        await database.pool.query(
          `SELECT r.profile_revision AS revision, j.data->'match' AS job_match, l.data->'match' AS lead_match,
          (SELECT status FROM command_executions WHERE id=$4) AS command_status
        FROM search_runs r JOIN search_jobs j ON r.id=j.run_id AND r.owner_id=j.owner_id
          JOIN saved_leads l ON l.owner_id=j.owner_id AND l.fingerprint=j.fingerprint
        WHERE r.owner_id=$1 AND r.id=$2 AND j.id=$3`,
          [ownerId, beforeResume.id, storedJobId, first.cmd.id],
        )
      ).rows[0];
    const old = await read();
    assert.equal(old.revision, snapshotRevision);
    assert.notEqual(old.job_match, null);
    assert.notEqual(old.lead_match, null);
    await database.pool
      .query(`CREATE FUNCTION pause_recompute_test() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN PERFORM pg_advisory_xact_lock(73001, 17); RETURN NEW; END $$;
      CREATE TRIGGER pause_recompute_test BEFORE UPDATE ON saved_leads FOR EACH ROW EXECUTE FUNCTION pause_recompute_test()`);
    const lock = await database.pool.connect();
    const lockPid = (await lock.query('SELECT pg_backend_pid() as pid')).rows[0].pid;
    await lock.query('SELECT pg_advisory_lock(73001,17)');
    async function waiter(pid: number) {
      for (let i = 0; i < 200; i++) {
        const r = await database.pool.query(
          'SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
          [pid],
        );
        if (r.rowCount) return r.rows[0].pid;
        await delay(15);
      }
      throw new Error('backend did not block as expected');
    }
    let a: Promise<boolean> | undefined;
    let b: Promise<boolean> | undefined;
    try {
      a = database.completeResumeRecompute(first.cmd, first.fence, result);
      const firstPid = await waiter(lockPid);
      assert.deepEqual(
        await read(),
        old,
        'no partial projection or command state visible while SQL is blocked',
      );
      b = database.completeResumeRecompute(first.cmd, first.fence, result);
      await waiter(firstPid);
      assert.equal(
        await database.completeResumeRecompute(other.cmd, other.fence, {
          ...different,
          searches: different.searches.map((s) => ({ ...s, jobs: [] })),
        }),
        true,
      );
      assert.deepEqual(await read(), old, 'other-owner commit does not change held owner');
      assert.equal(
        (await database.getSearch(otherOwner, otherSearch.id))?.profileRevision,
        different.searches[0]?.profileRevision,
      );
    } finally {
      await lock.query('SELECT pg_advisory_unlock(73001,17)');
      lock.release();
      await Promise.allSettled([a, b]);
    }
    assert.equal(await a, true);
    assert.equal(await b, false);
    assert.deepEqual(await read(), {
      revision: snapshotRevision,
      job_match: null,
      lead_match: null,
      command_status: 'completed',
    });
    const duplicate = await seed(ownerId);
    const duplicateRun = result.searches[0];
    assert.ok(duplicateRun);
    await assert.rejects(
      database.completeResumeRecompute(duplicate.cmd, duplicate.fence, {
        ...result,
        searches: [duplicateRun, duplicateRun],
      }),
      /Duplicate recompute run/,
    );
    assert.equal(
      (
        await database.pool.query('SELECT status FROM command_executions WHERE id=$1', [
          duplicate.cmd.id,
        ])
      ).rows[0].status,
      'running',
    );
    assert.deepEqual(await read(), {
      revision: snapshotRevision,
      job_match: null,
      lead_match: null,
      command_status: 'completed',
    });

    const latest = await database.pool.query(
      `SELECT r.id FROM search_runs r JOIN search_jobs j ON j.run_id=r.id AND j.owner_id=r.owner_id
      WHERE r.owner_id=$1 AND j.fingerprint=$2 AND r.status IN ('completed','partial')
      ORDER BY r.created_at DESC, r.id DESC LIMIT 1`,
      [ownerId, storedJob.fingerprint],
    );
    assert.notEqual(latest.rows[0].id, beforeResume.id);
    const oldOnly = await seed(ownerId);
    const oldRun = result.searches.find((s) => s.id === beforeResume.id)!;
    assert.equal(
      await database.completeResumeRecompute(oldOnly.cmd, oldOnly.fence, {
        sourceUploadId: result.sourceUploadId,
        searches: [
          { ...oldRun, jobs: [{ fingerprint: storedJob.fingerprint, match: old.job_match }] },
        ],
      }),
      true,
    );
    assert.deepEqual((await read()).job_match, old.job_match);
    assert.equal(
      (await read()).lead_match,
      null,
      'unsubmitted latest run still prevents stale lead propagation',
    );
    const absent = await seed(ownerId);
    const latestRun = result.searches.find((s) => s.id === latest.rows[0].id)!;
    assert.equal(
      (
        await database.pool.query(
          'DELETE FROM search_jobs WHERE owner_id=$1 AND run_id=$2 AND fingerprint=$3',
          [ownerId, latestRun.id, storedJob.fingerprint],
        )
      ).rowCount,
      1,
    );
    assert.equal(
      await database.completeResumeRecompute(absent.cmd, absent.fence, {
        sourceUploadId: result.sourceUploadId,
        searches: [
          { ...latestRun, jobs: [{ fingerprint: storedJob.fingerprint, match: old.job_match }] },
        ],
      }),
      true,
    );
    assert.equal((await read()).lead_match, null, 'absent job cannot refresh an existing lead');
    console.log(
      'PROVED concurrency, atomic visibility, duplicate rollback, latest unsubmitted and absent job',
    );
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

// CS-23: a source that ran without error but returned zero rows must not be
// indistinguishable from an ordinary completed run, and a streak of empty
// runs for one source must be queryable so it can be surfaced.
test('recentSourceStatuses reports the most recent outcomes for one source across all owners, newest first', async (context) => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const ownerA = randomUUID();
    const ownerB = randomUUID();
    for (const owner of [ownerA, ownerB]) {
      await database.db.insert(users).values({
        id: owner,
        email: `${owner}@example.test`,
        passwordHash: 'synthetic-not-a-login',
      });
    }
    const request = { query: 'React', sources: ['remoteok'] as ['remoteok'] };

    const runOnce = async (owner: string, key: string, outcome: SourceOutcome) => {
      const search = await database.createSearch(owner, key, request);
      const command = (await database.unpublished()).find(
        (entry) => entry.command.aggregateId === search.id,
      )!.command;
      const fence = await database.claim(command.id);
      await database.completeCollection(command, fence!, [], [outcome]);
      return search;
    };

    const empty = (extra: Partial<SourceOutcome> = {}): SourceOutcome => ({
      source: 'remoteok',
      status: 'empty',
      accepted: 0,
      limited: false,
      errorCode: null,
      ...extra,
    });
    const completed: SourceOutcome = {
      source: 'remoteok',
      status: 'completed',
      accepted: 1,
      limited: false,
      errorCode: null,
    };

    // No history yet.
    assert.deepEqual(await database.recentSourceStatuses('remoteok', 5), []);

    // Oldest run: a real result. Then four consecutive empty runs, spanning
    // two different owners - source health is global, not per-owner.
    await runOnce(ownerA, 'run-1', completed);
    await runOnce(ownerB, 'run-2', empty());
    await runOnce(ownerA, 'run-3', empty());
    await runOnce(ownerB, 'run-4', empty());
    await runOnce(ownerA, 'run-5', empty());

    const last4 = await database.recentSourceStatuses('remoteok', 4);
    assert.deepEqual(last4, ['empty', 'empty', 'empty', 'empty']);
    const last5 = await database.recentSourceStatuses('remoteok', 5);
    assert.deepEqual(last5, ['empty', 'empty', 'empty', 'empty', 'completed']);

    // A different source's history is untouched.
    assert.deepEqual(await database.recentSourceStatuses('himalayas', 5), []);

    // searchHandler must not throw when the streak-check path executes for
    // real, and must actually log the empty-streak warning once the threshold
    // (5 consecutive) is met - spied directly, not inferred from DB state
    // alone (Independent Reviewer finding CS-23-A: a passing DB-read assertion
    // proves persistence works but says nothing about whether the alert
    // itself fires).
    const warnCalls: unknown[][] = [];
    context.mock.method(logger, 'warn', (...args: unknown[]) => {
      warnCalls.push(args);
    });
    const handler = searchHandler(
      database,
      [{ ...createRemoteOkProvider(), async *search() {} }],
      () => true,
    );
    const sixthSearch = await database.createSearch(ownerA, 'run-6-via-handler', request);
    const sixthCommand = (await database.unpublished()).find(
      (entry) => entry.command.aggregateId === sixthSearch.id,
    )!.command;
    const sixthFence = await database.claim(sixthCommand.id);
    await assert.doesNotReject(handler(sixthCommand, sixthFence!, new AbortController().signal));
    const streak = await database.recentSourceStatuses('remoteok', 5);
    assert.ok(
      streak.every((status) => status === 'empty'),
      'five consecutive empty runs now on record',
    );
    assert.equal(warnCalls.length, 1, 'the empty-streak warning must fire exactly once');
    assert.deepEqual(warnCalls[0]![0], {
      source: 'remoteok',
      consecutiveEmptyRuns: 5,
    });
    context.mock.restoreAll();
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('CS-35: conflicts carry a stable code and the HTTP layer surfaces distinct, safe messages', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const ownerId = randomUUID();
    const password = 'synthetic-password-1234';
    await database.db.insert(users).values({
      id: ownerId,
      email: `${ownerId}@example.test`,
      passwordHash: await passwordHash(password),
    });
    const request = { query: 'React', sources: ['remoteok'] as ['remoteok'] };

    // MISSING_TARGET_ROLES: no profile saved at all yet, so useProfileTitles
    // has nothing to snapshot - the real, product-meaningful case, not a
    // synthetic one.
    await assert.rejects(
      database.createSearch(ownerId, 'no-profile-key', { ...request, useProfileTitles: true }),
      (error: unknown) => error instanceof Conflict && error.code === 'MISSING_TARGET_ROLES',
    );

    // IDEMPOTENCY_KEY_REUSED: same key, a request that hashes differently.
    const reusedKey = 'shared-idempotency-key';
    await database.createSearch(ownerId, reusedKey, request);
    await assert.rejects(
      database.createSearch(ownerId, reusedKey, { ...request, query: 'Vue' }),
      (error: unknown) => error instanceof Conflict && error.code === 'IDEMPOTENCY_KEY_REUSED',
    );

    // The real HTTP layer must expose the code, and a distinct, safe message
    // per code - not the same generic message for both.
    const origin = 'http://localhost:5280';
    const guardedApp = await createApp(database, origin, async () => true);
    try {
      const login = await guardedApp.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        payload: { email: `${ownerId}@example.test`, password },
      });
      const cookie = login.cookies[0]!;
      const cookies = { [cookie.name]: cookie.value };
      const session = await guardedApp.inject({ url: '/api/session', cookies });
      const catalog = await guardedApp.inject({ url: '/api/job-sources', cookies });
      assert.equal(catalog.statusCode, 200);
      assert.deepEqual(
        catalog
          .json()
          .items.map(
            (source: { id: string; available: boolean; unavailableReason: string | null }) => [
              source.id,
              source.available,
              source.unavailableReason !== null,
            ],
          ),
        [
          ['greenhouse', false, true],
          ['lever', false, true],
          ['ashby', false, true],
          ['workable', false, true],
        ],
      );
      const beforeDeniedSearch = Number(
        (await database.pool.query<{ count: string }>('SELECT count(*) FROM search_runs')).rows[0]!
          .count,
      );
      const denied = await guardedApp.inject({
        method: 'POST',
        url: '/api/searches',
        headers: {
          origin,
          'x-csrf-token': session.json().csrf,
          'idempotency-key': randomUUID(),
        },
        cookies,
        payload: { query: 'Synthetic permission check', sources: ['greenhouse'] },
      });
      assert.equal(denied.statusCode, 503);
      assert.equal(
        Number(
          (await database.pool.query<{ count: string }>('SELECT count(*) FROM search_runs'))
            .rows[0]!.count,
        ),
        beforeDeniedSearch,
        'source permission denial must not persist a search',
      );
    } finally {
      await guardedApp.close();
    }
    // This fixture then explicitly permits synthetic source data to exercise
    // the idempotency/conflict response contract below.
    const app = await createApp(database, origin, async () => true, {
      sourcePermitted: () => true,
    });
    try {
      const login = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        payload: { email: `${ownerId}@example.test`, password },
      });
      const sessionCookie = login.cookies[0]!;
      const cookies = { [sessionCookie.name]: sessionCookie.value };
      const sessionRes = await app.inject({ url: '/api/session', cookies });
      const csrf = sessionRes.json().csrf as string;

      const missingTitles = await app.inject({
        method: 'POST',
        url: '/api/searches',
        headers: { origin, 'x-csrf-token': csrf, 'idempotency-key': randomUUID() },
        cookies,
        payload: { ...request, useProfileTitles: true },
      });
      assert.equal(missingTitles.statusCode, 409);
      assert.deepEqual(Object.keys(missingTitles.json()), ['code', 'message', 'requestId']);
      assert.equal(missingTitles.json().code, 'MISSING_TARGET_ROLES');
      assert.equal(
        missingTitles.json().message,
        'Add target roles to your profile before starting this search',
      );

      const key = randomUUID();
      const first = await app.inject({
        method: 'POST',
        url: '/api/searches',
        headers: { origin, 'x-csrf-token': csrf, 'idempotency-key': key },
        cookies,
        payload: request,
      });
      assert.equal(first.statusCode, 202);
      const second = await app.inject({
        method: 'POST',
        url: '/api/searches',
        headers: { origin, 'x-csrf-token': csrf, 'idempotency-key': key },
        cookies,
        payload: { ...request, query: 'Vue' },
      });
      assert.equal(second.statusCode, 409);
      assert.equal(second.json().code, 'IDEMPOTENCY_KEY_REUSED');
      assert.equal(
        second.json().message,
        'This request already completed with different details; try again',
      );
      assert.notEqual(missingTitles.json().message, second.json().message);

      // An internal conflict that was never given a specific code must still
      // fail safely through the REAL error handler: the generic 409 message,
      // never the raw Error.message, and never a success. Exercised by
      // injecting a request whose repository call throws - asserting on the
      // Conflict constructor here would have tested the class, not the
      // handler this test names (Independent Reviewer, 2026-09-25).
      const originalCreateSearch = database.createSearch;
      const internalDetail = 'Search command missing: relation "search_commands" is locked';
      for (const thrown of [
        new Conflict(internalDetail),
        new Conflict(internalDetail, 'SOME_FUTURE_CODE_THE_HANDLER_DOES_NOT_MAP'),
      ]) {
        database.createSearch = async () => {
          throw thrown;
        };
        try {
          const unmapped = await app.inject({
            method: 'POST',
            url: '/api/searches',
            headers: { origin, 'x-csrf-token': csrf, 'idempotency-key': randomUUID() },
            cookies,
            payload: request,
          });
          assert.equal(unmapped.statusCode, 409);
          assert.deepEqual(Object.keys(unmapped.json()), ['code', 'message', 'requestId']);
          assert.equal(
            unmapped.json().message,
            'The request conflicts with the current state; reload and try again',
          );
          assert.ok(
            !unmapped.payload.includes('search_commands'),
            'the raw internal message must not reach the client',
          );
        } finally {
          database.createSearch = originalCreateSearch;
        }
      }
      // The unspecified case keeps the stable default code, so a client can
      // tell "some conflict" from a conflict it knows how to act on.
      database.createSearch = async () => {
        throw new Conflict(internalDetail);
      };
      try {
        const generic = await app.inject({
          method: 'POST',
          url: '/api/searches',
          headers: { origin, 'x-csrf-token': csrf, 'idempotency-key': randomUUID() },
          cookies,
          payload: request,
        });
        assert.equal(generic.json().code, 'CONFLICT');
      } finally {
        database.createSearch = originalCreateSearch;
      }
    } finally {
      await app.close();
    }
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('CS-57: logging out answers identically with no cookie, a stale cookie and a live session', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const ownerId = randomUUID();
    const password = 'synthetic-password-1234';
    await database.db.insert(users).values({
      id: ownerId,
      email: `${ownerId}@example.test`,
      passwordHash: await passwordHash(password),
    });
    const origin = 'http://localhost:5280';
    const app = await createApp(database, origin, async () => true);
    try {
      // No cookie at all: the path the hook never guaranteed, where the old
      // non-null assertion could only have produced a 500.
      const noCookie = await app.inject({
        method: 'POST',
        url: '/api/logout',
        headers: { origin },
      });
      assert.equal(noCookie.statusCode, 200);
      assert.deepEqual(noCookie.json(), { authenticated: false });

      // A syntactically plausible cookie naming no live session must not be
      // distinguishable from the one above.
      const staleCookie = await app.inject({
        method: 'POST',
        url: '/api/logout',
        headers: { origin },
        cookies: { [sessionCookie]: 'f'.repeat(64) },
      });
      assert.equal(staleCookie.statusCode, noCookie.statusCode);
      assert.deepEqual(staleCookie.json(), noCookie.json());

      const login = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        payload: { email: `${ownerId}@example.test`, password },
      });
      const issued = login.cookies[0]!;
      const cookies = { [issued.name]: issued.value };
      const csrf = (await app.inject({ url: '/api/session', cookies })).json().csrf as string;

      // The no-session exemption must not have weakened CSRF for a request
      // that does carry a session.
      const forged = await app.inject({
        method: 'POST',
        url: '/api/logout',
        headers: { origin },
        cookies,
      });
      assert.equal(forged.statusCode, 403);

      const realLogout = await app.inject({
        method: 'POST',
        url: '/api/logout',
        headers: { origin, 'x-csrf-token': csrf },
        cookies,
      });
      assert.equal(realLogout.statusCode, noCookie.statusCode);
      assert.deepEqual(realLogout.json(), noCookie.json());
      // The session was genuinely destroyed, not merely reported as gone.
      assert.equal((await app.inject({ url: '/api/leads', cookies })).statusCode, 401);

      // Security review P3, 2026-09-25: the exemption is method-qualified, so
      // it must not extend to any other verb on the same path. GET is the one
      // that matters — it is also excluded from the Origin check above, so an
      // unqualified exemption would have made a future `app.get('/api/logout')`
      // both anonymous and origin-exempt. No GET route is registered, so an
      // unmatched route must still answer 401 from the hook rather than
      // slipping through the exemption.
      assert.equal(
        (await app.inject({ method: 'GET', url: '/api/logout' })).statusCode,
        401,
        'GET /api/logout must not inherit the POST no-session exemption',
      );

      // The exemption is pinned to the routed path, not a raw URL, so a
      // neighbouring path cannot reach it.
      assert.equal(
        (await app.inject({ method: 'POST', url: '/api/logout-other', headers: { origin } }))
          .statusCode,
        401,
        'only /api/logout itself may take the no-session exemption',
      );
    } finally {
      await app.close();
    }
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

async function withFreshDatabase(run: (database: Database) => Promise<void>) {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    await run(database);
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
}

test('F1: logout and sign-in revoke the session named by an expired access cookie', () =>
  withFreshDatabase(async (database) => {
    const auth = new Auth(database);
    const password = 'synthetic-password-1234';
    await auth.register('f1@example.test', password);
    const origin = 'http://localhost:5280';
    const app = await createApp(database, origin, async () => true);
    const expireAccess = (sessionId: string) =>
      database.pool.query(
        "UPDATE sessions SET access_expires_at = now() - interval '1 minute' WHERE id = $1",
        [sessionId],
      );
    try {
      // (a) The access window has passed and the browser sends only the access cookie.
      const first = await auth.loginSession('f1@example.test', password);
      assert.ok(first);
      await expireAccess(first.sessionId);
      assert.equal(await auth.session(first.accessToken), null);
      const loggedOut = await app.inject({
        method: 'POST',
        url: '/api/logout',
        headers: { origin },
        cookies: { [sessionCookie]: first.accessToken },
      });
      assert.equal(loggedOut.statusCode, 200);
      assert.deepEqual(loggedOut.json(), { authenticated: false });
      assert.equal((await auth.refresh(first.refreshToken)).status, 'invalid');

      // (b) No cookies at all: the existing response, nothing to revoke.
      const bare = await app.inject({ method: 'POST', url: '/api/logout', headers: { origin } });
      assert.equal(bare.statusCode, 200);
      assert.deepEqual(bare.json(), { authenticated: false });

      // (c) Signing in while holding an older session's access cookie revokes that session,
      // even though the refresh cookie is not sent.
      const older = await auth.loginSession('f1@example.test', password);
      assert.ok(older);
      await expireAccess(older.sessionId);
      const signIn = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        cookies: { [sessionCookie]: older.accessToken },
        payload: { email: 'f1@example.test', password },
      });
      assert.equal(signIn.statusCode, 200);
      assert.equal((await auth.refresh(older.refreshToken)).status, 'invalid');
      const revoked = await database.pool.query('SELECT revoked_at FROM sessions WHERE id = $1', [
        older.sessionId,
      ]);
      assert.ok(revoked.rows[0]?.revoked_at);
    } finally {
      await app.close();
    }
  }));

test('F4: GET /api/session has a per-address budget with the standard 429 envelope', () =>
  withFreshDatabase(async (database) => {
    const counts = new Map<string, number>();
    const app = await createApp(database, 'http://localhost:5280', async (key, limit) => {
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      return next <= limit;
    });
    try {
      for (let index = 0; index < 120; index += 1)
        assert.equal((await app.inject('/api/session')).statusCode, 200);
      const limited = await app.inject('/api/session');
      assert.equal(limited.statusCode, 429);
      let reference;
      for (let index = 0; index < 61; index += 1) reference = await app.inject('/api/health');
      assert.equal(reference!.statusCode, 429);
      const envelope = (response: { json: () => unknown }) =>
        response.json() as { code: string; message: string; requestId: string };
      assert.ok(envelope(limited).requestId);
      assert.deepEqual(
        { ...envelope(limited), requestId: undefined },
        { ...envelope(reference!), requestId: undefined },
      );
      assert.equal(limited.headers['content-type'], reference!.headers['content-type']);
    } finally {
      await app.close();
    }
  }));

test('F5: the expired-session sweep is bounded and runs outside the sign-in transaction', () =>
  withFreshDatabase(async (database) => {
    const auth = new Auth(database);
    const password = 'synthetic-password-1234';
    await auth.register('f5@example.test', password);
    const owner = await database.pool.query<{ id: string }>(
      'SELECT id FROM users WHERE email = $1',
      ['f5@example.test'],
    );
    const extra = 20;
    await database.pool.query(
      `INSERT INTO sessions
         (id, token_hash, owner_id, expires_at, access_expires_at, created_at, last_used_at)
       SELECT gen_random_uuid(), md5(g::text) || md5(g::text || 'x'), $1,
              now() - interval '1 day', now() - interval '2 days', now() - interval '31 days', now()
       FROM generate_series(1, $2::int) g`,
      [owner.rows[0]!.id, expiredSessionSweepBatch + extra],
    );
    const credentials = await auth.loginSession('f5@example.test', password);
    assert.ok(credentials);
    assert.ok(await auth.session(credentials.accessToken));
    const expiredCount = async () =>
      Number(
        (
          await database.pool.query<{ count: string }>(
            'SELECT count(*) FROM sessions WHERE expires_at <= now()',
          )
        ).rows[0]!.count,
      );
    // The sweep runs after sign-in returns. Waiting for it directly, rather than polling the count,
    // makes a missing sweep fail here instead of timing out. A single statement deletes one batch,
    // so the count moves from batch + extra to extra.
    await auth.settleSweeps();
    assert.equal(await expiredCount(), extra);
    // A later sign-in clears the remainder.
    assert.ok(await auth.loginSession('f5@example.test', password));
    await auth.settleSweeps();
    assert.equal(await expiredCount(), 0);
  }));

test('CS-61: the session carries a stable, opaque per-owner cache key that differs between owners', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const password = 'synthetic-password-1234';
    const hashed = await passwordHash(password);
    const first = randomUUID();
    const second = randomUUID();
    // Emails deliberately do NOT embed the owner id: the payload is asserted
    // below not to carry the raw id, and an id-derived email would satisfy
    // that assertion by accident in the wrong direction.
    const emails = { [first]: 'cs61-first@example.test', [second]: 'cs61-second@example.test' };
    for (const id of [first, second])
      await database.db.insert(users).values({ id, email: emails[id]!, passwordHash: hashed });
    const origin = 'http://localhost:5280';
    const app = await createApp(database, origin, async () => true, {
      registrationEnabled: false,
    });
    const sessionFor = async (id: string) => {
      const login = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        payload: { email: emails[id]!, password },
      });
      assert.equal(login.statusCode, 200, 'the synthetic owner must actually sign in');
      const issued = login.cookies[0]!;
      const response = await app.inject({
        url: '/api/session',
        cookies: { [issued.name]: issued.value },
      });
      assert.equal(response.statusCode, 200);
      return response.json() as {
        authenticated: boolean;
        email?: string;
        owner?: string;
        csrf?: string;
      };
    };
    try {
      // POSITIVE FIRST, ALWAYS. Every claim below is about telling two owners
      // apart, and `undefined !== undefined` is false while `undefined` is
      // also a perfectly stable value — so an endpoint that had simply
      // stopped returning the key would satisfy a naive difference assertion.
      // Prove each surface loaded, AS THE IDENTITY EXPECTED, before asserting
      // anything about what it must not contain.
      const firstSession = await sessionFor(first);
      assert.equal(firstSession.authenticated, true);
      assert.equal(firstSession.email, emails[first], 'session one is owner one');
      assert.equal(
        typeof firstSession.owner,
        'string',
        'the session must expose an owner cache key; without it the client cannot scope its keys at all',
      );
      assert.match(firstSession.owner!, /^[a-f0-9]{64}$/);

      const secondSession = await sessionFor(second);
      assert.equal(secondSession.authenticated, true);
      assert.equal(secondSession.email, emails[second], 'session two is owner two');
      assert.match(secondSession.owner!, /^[a-f0-9]{64}$/);

      // The contract CS-61 depends on: two owners never share a cache key.
      assert.notEqual(
        firstSession.owner,
        secondSession.owner,
        'two owners must never receive the same cache key, or owner-keyed queries collapse back into one bucket',
      );

      // Stability. A key that changed per sign-in would still isolate owners,
      // but it would silently discard an owner's own cache on every login, so
      // the difference assertion above is not sufficient on its own.
      const again = await sessionFor(first);
      assert.equal(again.email, emails[first]);
      assert.equal(
        again.owner,
        firstSession.owner,
        'the same owner must keep the same cache key across sign-ins',
      );
      assert.notEqual(
        again.csrf,
        firstSession.csrf,
        'the fixture must really be a second, distinct session - otherwise stability was never exercised',
      );

      // Opaque: the key must not BE the owner id. ownerId is the one value
      // that must never arrive from a client, so it must not be published to
      // one either. This is what stops the digest being "simplified" later.
      assert.notEqual(firstSession.owner, first);
      assert.equal(
        JSON.stringify(firstSession).includes(first),
        false,
        'the session payload must not carry the raw owner id',
      );

      // An unauthenticated caller has no owner, so it must get no key -
      // asserted only after the authenticated case above proved the field is
      // emitted at all, so this cannot pass by the field having disappeared.
      const anonymous = await app.inject({ url: '/api/session' });
      assert.equal(anonymous.statusCode, 200);
      assert.equal(anonymous.json().authenticated, false);
      assert.equal(anonymous.json().owner, undefined);
    } finally {
      await app.close();
    }
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('CS-55: every authenticated read carries an owner-keyed budget, and the buckets are separate', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const password = 'synthetic-password-1234';
    const hashed = await passwordHash(password);
    const first = randomUUID();
    const second = randomUUID();
    const emails = { [first]: 'cs55-one@example.test', [second]: 'cs55-two@example.test' };
    for (const id of [first, second])
      await database.db.insert(users).values({ id, email: emails[id]!, passwordHash: hashed });
    const origin = 'http://localhost:5280';
    // A real counting limiter, not a stub that always allows: refusal has to be
    // reachable or the 429 assertions below could never fire.
    const consumed: string[] = [];
    const counts = new Map<string, number>();
    const exhausted = new Set<string>();
    const rateLimit = async (key: string, limit: number) => {
      consumed.push(key);
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      if (exhausted.has(key)) return false;
      return count <= limit;
    };
    const app = await createApp(database, origin, rateLimit);
    const signIn = async (id: string) => {
      const login = await app.inject({
        method: 'POST',
        url: '/api/login',
        headers: { origin },
        payload: { email: emails[id]!, password },
      });
      assert.equal(login.statusCode, 200);
      const issued = login.cookies[0]!;
      return { [issued.name]: issued.value };
    };
    try {
      const cookies = await signIn(first);
      const otherCookies = await signIn(second);
      const leadId = randomUUID();
      // The eleven routes CS-55 names, enumerated rather than sampled - a
      // sampled check would have missed whichever one was forgotten, which is
      // how all eleven came to be unlimited in the first place.
      const reads = [
        ['/api/leads', 'leads-read'],
        [`/api/leads/${leadId}`, 'leads-read'],
        [`/api/leads/${leadId}/history`, 'leads-read'],
        ['/api/searches', 'searches-read'],
        [`/api/searches/${randomUUID()}`, 'searches-read'],
        ['/api/profile', 'profile-read'],
        ['/api/market/postings', 'market-read'],
        ['/api/market/postings/synthetic-fingerprint', 'market-read'],
        ['/api/market/companies', 'market-read'],
        ['/api/pipeline', 'market-read'],
        ['/api/pipeline/stalled', 'market-read'],
      ] as const;
      for (const [url, bucket] of reads) {
        consumed.length = 0;
        const response = await app.inject({ url, cookies });
        // POSITIVE FIRST: the route was really reached as this owner. A 401 or
        // a 500 would satisfy "the limiter was not bypassed" for the wrong
        // reason, so the status is asserted before the key is.
        assert.ok(
          [200, 404].includes(response.statusCode),
          `${url} answered ${response.statusCode}, so nothing below is about a working read`,
        );
        assert.ok(consumed.includes(`${bucket}:${first}`), `${url} consumed no owner budget`);
        assert.equal(
          consumed.some((key) => key.endsWith(second)),
          false,
          `${url} charged the wrong owner`,
        );
      }

      // Refusal really refuses, on the route and with the status the client
      // must see. Without this the budget is a counter nobody enforces.
      exhausted.add(`leads-read:${first}`);
      assert.equal((await app.inject({ url: '/api/leads', cookies })).statusCode, 429);
      assert.equal(
        (await app.inject({ url: `/api/leads/${leadId}`, cookies })).statusCode,
        429,
        'the whole leads-read bucket is exhausted, not one URL',
      );

      // The events route's own limiter sits BEFORE its database work now, not
      // after it. Observable precisely: with the budget exhausted, a request
      // for a run that does not exist answers 429 rather than 404 — which it
      // could only do if the limit were consulted before the run lookup.
      // Paired positive first, on the same surface, with the budget intact.
      const absentRun = randomUUID();
      assert.equal(
        (await app.inject({ url: `/api/searches/${absentRun}/events`, cookies })).statusCode,
        404,
        'with budget remaining the route must still reach the lookup and answer 404',
      );
      exhausted.add(`events:${first}`);
      assert.equal(
        (await app.inject({ url: `/api/searches/${absentRun}/events`, cookies })).statusCode,
        429,
        'an exhausted events budget must be refused before the database is queried',
      );
      // THE BUCKETS ARE SEPARATE, and the key is the owner. Both of these are
      // paired positives for the refusal above: if exhausting one bucket shut
      // everything down, or shut the other owner down, the limiter would be a
      // global kill switch rather than a per-owner budget.
      assert.equal(
        (await app.inject({ url: '/api/searches', cookies })).statusCode,
        200,
        'an exhausted leads budget must not take the searches read down with it',
      );
      assert.equal(
        (await app.inject({ url: '/api/leads', cookies: otherCookies })).statusCode,
        200,
        'one owner exhausting their budget must never lock out another owner',
      );
    } finally {
      await app.close();
    }
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('CS-53: a run event or job belonging to a different owner than its run is unrepresentable', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const hashed = await passwordHash('synthetic-password-1234');
    const owner = randomUUID();
    const intruder = randomUUID();
    for (const id of [owner, intruder])
      await database.db
        .insert(users)
        .values({ id, email: `cs53-${id}@example.test`, passwordHash: hashed });
    const runId = randomUUID();
    await database.pool.query(
      `INSERT INTO search_runs (id, owner_id, request, request_hash, idempotency_key)
       VALUES ($1, $2, $3::jsonb, $4, $5)`,
      [runId, owner, JSON.stringify({ titles: ['Engineer'] }), 'synthetic-hash', 'cs53-key-000001'],
    );

    // POSITIVE FIRST, on the same surface. Every assertion below is a refusal,
    // and a refusal proves nothing against a table that refuses everybody: the
    // rightful owner's rows must still insert.
    const eventId = randomUUID();
    const jobId = randomUUID();
    await database.pool.query(
      'INSERT INTO run_events (id, run_id, owner_id, type) VALUES ($1, $2, $3, $4)',
      [eventId, runId, owner, 'started'],
    );
    await database.pool.query(
      `INSERT INTO search_jobs (id, run_id, owner_id, fingerprint, data)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [jobId, runId, owner, 'cs53-fingerprint', JSON.stringify({ title: 'Engineer' })],
    );
    assert.equal(
      (await database.pool.query('SELECT 1 FROM run_events WHERE id = $1', [eventId])).rowCount,
      1,
    );
    assert.equal(
      (await database.pool.query('SELECT 1 FROM search_jobs WHERE id = $1', [jobId])).rowCount,
      1,
    );

    // THE INTRUDER IS A REAL USER. That matters: while owner_id referenced
    // users.id separately, this row satisfied both constraints - a valid user
    // and a valid run - and only the application layer stopped it existing.
    // It must now fail on the FOREIGN KEY, not on a missing user.
    for (const insert of [
      {
        what: 'run_events',
        sql: 'INSERT INTO run_events (id, run_id, owner_id, type) VALUES ($1, $2, $3, $4)',
        values: [randomUUID(), runId, intruder, 'started'],
      },
      {
        what: 'search_jobs',
        sql: `INSERT INTO search_jobs (id, run_id, owner_id, fingerprint, data)
              VALUES ($1, $2, $3, $4, $5::jsonb)`,
        values: [
          randomUUID(),
          runId,
          intruder,
          'cs53-other-fingerprint',
          JSON.stringify({ title: 'Engineer' }),
        ],
      },
    ]) {
      await assert.rejects(
        database.pool.query(insert.sql, insert.values),
        (error: unknown) => {
          const failure = error as { code?: string; constraint?: string };
          // 23503 is foreign_key_violation. Asserting the CODE, not a message:
          // a row rejected for any other reason would not prove the composite
          // key is what refused it.
          assert.equal(failure.code, '23503', `${insert.what} failed with ${failure.code}`);
          assert.match(String(failure.constraint), /owner_id_run_id/);
          return true;
        },
        `${insert.what} accepted a row whose owner is not the owner of its run`,
      );
    }

    // The composite key needs search_runs (owner_id, id) to be unique, or
    // Postgres refuses to create it at all (42830). Assert the prerequisite
    // exists rather than trusting that migration 0015 ran.
    const unique = await database.pool.query(
      `SELECT indexdef FROM pg_indexes WHERE tablename = 'search_runs' AND indexname = 'search_owner_id'`,
    );
    assert.equal(unique.rowCount, 1, 'the composite FK prerequisite index is missing');
    assert.match(String(unique.rows[0]!.indexdef), /UNIQUE/);
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('createSearch takes UNPARSED input, and canonicalises it before storing or hashing', async () => {
  const configured = process.env.DATABASE_URL;
  assert.ok(configured, 'Integration tests require the isolated v2 DATABASE_URL');
  const base = new URL(configured);
  assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname), 'Tests require local PostgreSQL');
  const admin = new Database(configured);
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
  base.pathname = `/${name}`;
  const database = new Database(base.href);
  try {
    await migrate(database.db, {
      migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
    });
    const ownerId = randomUUID();
    await database.db.insert(users).values({
      id: ownerId,
      email: 'canonical@example.test',
      passwordHash: await passwordHash('synthetic-password-1234'),
    });

    // The parameter takes z.input: `origin` is optional on input and required
    // on output, so this call is valid and used to be a type error at 36 sites.
    const run = await database.createSearch(ownerId, 'canonical-key', {
      query: 'Platform Engineer',
      sources: ['himalayas', 'greenhouse'],
    });
    // STORED CANONICAL, not stored as handed in. `searches.request` is typed as
    // the schema's OUTPUT and CS-26 added `origin` so an auditor can tell an
    // unattended run from a human one - a row without it cannot answer that.
    assert.equal(run.request.origin, 'manual');
    assert.deepEqual(run.request.sources, ['greenhouse', 'himalayas'], 'sources are sorted');

    // The hash is taken over the canonical form, so a differently-ordered
    // spelling of the SAME request is the same request. Before the parse moved
    // inside, these two hashed differently and the second call would have been
    // rejected as a reused key - a false conflict on identical intent.
    const preParsed = createSearchSchema.parse({
      query: 'Platform Engineer',
      sources: ['greenhouse', 'himalayas'],
    });
    const reordered = await database.createSearch(ownerId, 'canonical-key', preParsed);
    assert.equal(
      reordered.id,
      run.id,
      'a literal and a pre-parsed form of the same request are idempotent',
    );

    // PAIRED POSITIVE: conflict detection is not weakened. A genuinely
    // different request under the same key must still be refused, or the
    // assertion above would be satisfied by a check that never fires.
    await assert.rejects(
      database.createSearch(ownerId, 'canonical-key', {
        query: 'Data Engineer',
        sources: ['greenhouse', 'himalayas'],
      }),
      (error: unknown) => error instanceof Conflict && error.code === 'IDEMPOTENCY_KEY_REUSED',
    );

    // And invalid input is still refused at this boundary rather than stored.
    await assert.rejects(
      database.createSearch(ownerId, 'invalid-key', { query: 'x', sources: [] }),
      (error: unknown) => error instanceof z.ZodError,
    );
  } finally {
    await database.close();
    await admin.pool.query(`DROP DATABASE "${name}"`);
    await admin.close();
  }
});

test('Batch 24: profile edits trigger recompute (7.12); notes search and bulk archive (9.02)', () =>
  withFreshDatabase(async (database) => {
    const ownerId = randomUUID();
    const otherOwner = randomUUID();
    for (const owner of [ownerId, otherOwner])
      await database.db.insert(users).values({
        id: owner,
        email: `${owner}@example.test`,
        passwordHash: 'synthetic-not-a-login',
      });
    const profiles = new ProfileRepository(database);
    const profile = (overrides: Record<string, unknown> = {}) =>
      writableProfileSchema.parse({
        candidate: {
          fullName: 'Example Candidate',
          email: 'candidate@example.test',
          location: 'Hyderabad',
        },
        preferences: { titles: ['React Engineer'], techStack: ['React'] },
        application: { yearsOfExperience: 2 },
        ...overrides,
      });
    const recomputesFor = async (owner: string) =>
      (await database.unpublished(['search.recompute'])).filter(
        (entry) => entry.command.ownerId === owner,
      );

    // No searches yet: a first profile has nothing to rescore, no command.
    await profiles.save(ownerId, { revision: 0, profile: profile() });
    assert.equal((await recomputesFor(ownerId)).length, 0);
    const search = await database.createSearch(ownerId, 'batch24-search', {
      query: 'React',
      sources: ['remoteok'],
    });

    // A non-matching edit (fullName) enqueues nothing.
    await profiles.save(ownerId, {
      revision: 1,
      profile: profile({
        candidate: {
          fullName: 'Renamed Candidate',
          email: 'candidate@example.test',
          location: 'Hyderabad',
        },
      }),
    });
    assert.equal((await recomputesFor(ownerId)).length, 0, 'fullName edit is not matching');

    // A preference edit enqueues exactly one durable recompute.
    await profiles.save(ownerId, {
      revision: 2,
      profile: profile({
        candidate: {
          fullName: 'Renamed Candidate',
          email: 'candidate@example.test',
          location: 'Hyderabad',
        },
        preferences: { titles: ['Backend Engineer'], techStack: ['Go'] },
      }),
    });
    const queued = await recomputesFor(ownerId);
    assert.equal(queued.length, 1, 'preference edit enqueues one recompute');
    const command = queued[0]!.command;
    assert.equal(command.type, 'search.recompute');
    assert.equal(command.aggregateId, ownerId);

    // The snapshot carries the NEW preferences and current revision (3),
    // even though the search was created under revision 1.
    const snapshot = await database.resumeRecomputeSnapshot(ownerId);
    assert.equal(snapshot.searches.length, 1);
    assert.equal(snapshot.searches[0]?.id, search.id);
    assert.equal(snapshot.searches[0]?.profileRevision, 3);
    assert.deepEqual(snapshot.searches[0]?.matchingProfile?.preferences.titles, [
      'Backend Engineer',
    ]);
    assert.deepEqual(snapshot.searches[0]?.matchingProfile?.preferences.techStack, ['Go']);

    // A result computed against the superseded revision is refused and
    // changes nothing; the same command then settles from a fresh snapshot.
    const fence = await database.claim(command.id);
    assert.ok(fence);
    assert.equal(
      await database.completeResumeRecompute(command, fence!, {
        sourceUploadId: snapshot.sourceUploadId,
        searches: snapshot.searches.map((entry) => ({
          id: entry.id,
          profileRevision: 2,
          matchingProfile: entry.matchingProfile,
          jobs: [],
        })),
      }),
      false,
      'stale profile revision is refused',
    );
    assert.equal((await database.getSearch(ownerId, search.id))?.profileRevision, 1);
    assert.equal(
      await resumeRecomputeHandler(database)(command, fence!, new AbortController().signal),
      true,
    );
    const refreshed = await database.getSearch(ownerId, search.id);
    assert.equal(refreshed?.profileRevision, 3);
    assert.deepEqual(refreshed?.matchingProfile?.preferences.titles, ['Backend Engineer']);

    // First profile creation with an existing search also enqueues.
    await database.createSearch(otherOwner, 'batch24-other-search', {
      query: 'React',
      sources: ['remoteok'],
    });
    await profiles.save(otherOwner, { revision: 0, profile: profile() });
    assert.equal((await recomputesFor(otherOwner)).length, 1);

    // 9.02 notes search + bulk archive over directly seeded leads.
    const leads = new LeadRepository(database);
    const seedLead = async (
      owner: string,
      title: string,
      company: string,
      notes: string,
      status: string,
      tags: string[],
    ) => {
      const id = randomUUID();
      const fingerprint = `batch24-${id}`;
      await database.pool.query(
        `INSERT INTO saved_leads (id, owner_id, fingerprint, data, notes, status, tags)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::text[])`,
        [
          id,
          owner,
          fingerprint,
          JSON.stringify({
            fingerprint,
            title,
            company,
            location: 'Remote',
            description: 'Synthetic posting',
            source: 'remoteok',
            sourceUrl: 'https://example.test/jobs/batch24',
            applyUrl: 'https://example.test/apply/batch24',
            postedAt: null,
            match: null,
          }),
          notes,
          status,
          tags,
        ],
      );
      return id;
    };
    const reactLead = await seedLead(
      ownerId,
      'Frontend Engineer',
      'Acme',
      'Call recruiter about the React role',
      'saved',
      ['Remote'],
    );
    const globexLead = await seedLead(ownerId, 'Backend Engineer', 'Globex', '', 'saved', []);
    const appliedLead = await seedLead(
      ownerId,
      'Platform Engineer',
      'Acme',
      'React follow-up sent',
      'applied',
      [],
    );
    await seedLead(otherOwner, 'Frontend Engineer', 'Acme', 'React secret', 'saved', []);

    // q searches notes/title/company/tags case-insensitively, owner+status scoped.
    assert.deepEqual(
      (await leads.list(ownerId, { status: 'saved', q: 'REACT' })).items.map((lead) => lead.id),
      [reactLead],
    );
    assert.deepEqual(
      (await leads.list(ownerId, { status: 'saved', q: 'globex' })).items.map((lead) => lead.id),
      [globexLead],
    );
    assert.deepEqual(
      (await leads.list(ownerId, { status: 'saved', q: 'remote' })).items.map((lead) => lead.id),
      [reactLead],
      'tag match',
    );
    assert.deepEqual(
      (await leads.list(ownerId, { status: 'applied', q: 'react' })).items.map((lead) => lead.id),
      [appliedLead],
    );
    // LIKE wildcards in q are literal, never patterns.
    assert.equal((await leads.list(ownerId, { status: 'saved', q: '%' })).items.length, 0);
    assert.equal((await leads.list(ownerId, { status: 'saved', q: '  ' })).items.length, 2);

    // Bulk archive: only the caller's saved leads move; the rest are skipped.
    const foreignId = randomUUID();
    const result = await leads.bulkArchive(ownerId, {
      ids: [reactLead, appliedLead, globexLead, foreignId],
    });
    assert.deepEqual(result, {
      archived: [reactLead, globexLead],
      skipped: [appliedLead, foreignId],
    });
    const archived = await leads.get(ownerId, reactLead);
    assert.equal(archived?.status, 'archived');
    assert.equal(archived?.revision, 2);
    assert.equal((await leads.get(ownerId, appliedLead))?.status, 'applied');
    const history = await leads.history(ownerId, reactLead, {});
    assert.equal(history?.items[0]?.status, 'archived');
    assert.equal(history?.items[0]?.previousStatus, 'saved');
    assert.equal(history?.items[0]?.revision, 2);
    // Already-archived leads are skipped on a repeat, not re-archived.
    assert.deepEqual(await leads.bulkArchive(ownerId, { ids: [reactLead] }), {
      archived: [],
      skipped: [reactLead],
    });
    assert.equal((await leads.get(ownerId, reactLead))?.revision, 2);
  }));

test('Batch 35: candidate-approved pasted status (12.16); fraud investigation constraints (16.08)', () =>
  withFreshDatabase(async (database) => {
    const ownerId = randomUUID();
    const otherOwner = randomUUID();
    for (const owner of [ownerId, otherOwner])
      await database.db.insert(users).values({
        id: owner,
        email: `${owner}@example.test`,
        passwordHash: 'synthetic-not-a-login',
      });
    const leads = new LeadRepository(database);
    const leadId = randomUUID();
    const fingerprint = `batch35-${leadId}`;
    await database.pool.query(
      `INSERT INTO saved_leads (id, owner_id, fingerprint, data, status)
       VALUES ($1, $2, $3, $4::jsonb, 'saved')`,
      [
        leadId,
        ownerId,
        fingerprint,
        JSON.stringify({
          fingerprint,
          title: 'Frontend Engineer',
          company: 'Acme',
          location: 'Remote',
          description: 'Synthetic posting',
          source: 'remoteok',
          sourceUrl: 'https://example.test/jobs/batch35',
          applyUrl: 'https://example.test/apply/batch35',
          postedAt: null,
          match: null,
        }),
      ],
    );
    await database.pool.query(
      `INSERT INTO lead_history (id, owner_id, lead_id, revision, status, notes_changed)
       VALUES ($1, $2, $3, 1, 'saved', 0)`,
      [randomUUID(), ownerId, leadId],
    );

    // Unclear text proposes nothing and stores nothing.
    await assert.rejects(
      leads.createStatusProposal(ownerId, leadId, {
        text: 'Hello, thanks for your time yesterday. Regards, Team',
      }),
      (error: unknown) => error instanceof Conflict && error.code === 'STATUS_PROPOSAL_UNCLEAR',
    );
    assert.deepEqual(await leads.listStatusProposals(ownerId, leadId), {
      items: [],
      truncated: false,
    });
    // A foreign lead is indistinguishable from a missing one.
    assert.equal(
      await leads.createStatusProposal(otherOwner, leadId, {
        text: 'Thank you for applying. We received your application.',
      }),
      null,
    );

    // Creating a proposal never moves the lead by itself.
    const proposal = await leads.createStatusProposal(ownerId, leadId, {
      text: 'Thank you for applying. We received your application and will review it.',
    });
    assert.ok(proposal);
    assert.equal(proposal.proposedStatus, 'applied');
    assert.equal(proposal.state, 'pending');
    assert.match(proposal.snippetHash, /^[0-9a-f]{64}$/);
    assert.equal((await leads.get(ownerId, leadId))?.status, 'saved');
    // The pasted text itself is nowhere in the stored row.
    const stored = await database.pool.query('SELECT * FROM lead_status_proposals WHERE id = $1', [
      proposal.id,
    ]);
    assert.ok(!JSON.stringify(stored.rows[0]).includes('Thank you for applying'));

    // Rejection touches only the proposal.
    const rejected = await leads.decideStatusProposal(ownerId, leadId, proposal.id, {
      decision: 'reject',
    });
    assert.equal(rejected?.proposal.state, 'rejected');
    assert.equal(rejected?.lead.status, 'saved');
    assert.equal(rejected?.lead.revision, 1);

    // Approval moves the lead once, labels history, and records
    // candidate-reported evidence naming the pasted-text approval.
    const interview = await leads.createStatusProposal(ownerId, leadId, {
      text: 'We would like to schedule an interview for the next round.',
    });
    assert.ok(interview);
    const approved = await leads.decideStatusProposal(ownerId, leadId, interview.id, {
      decision: 'approve',
    });
    assert.equal(approved?.proposal.state, 'approved');
    assert.equal(approved?.lead.status, 'interviewing');
    assert.equal(approved?.lead.revision, 2);
    assert.equal(
      approved?.lead.applicationEvidence?.method,
      'Candidate-approved from pasted application text',
    );
    const history = await leads.history(ownerId, leadId, {});
    assert.equal(history?.items[0]?.status, 'interviewing');
    assert.equal(history?.items[0]?.previousStatus, 'saved');
    assert.equal(history?.items[0]?.statusSource, 'candidate-approved-from-pasted-text');
    // A decided proposal cannot be decided again.
    await assert.rejects(
      leads.decideStatusProposal(ownerId, leadId, interview.id, { decision: 'approve' }),
      (error: unknown) => error instanceof Conflict && error.code === 'STATUS_PROPOSAL_DECIDED',
    );

    // A proposal made against a superseded revision is refused, not applied.
    const offer = await leads.createStatusProposal(ownerId, leadId, {
      text: 'We are pleased to offer you the role. Your offer letter follows.',
    });
    assert.ok(offer);
    await leads.update(ownerId, leadId, {
      revision: 2,
      notes: 'Edited after the proposal',
      status: 'interviewing',
    });
    await assert.rejects(
      leads.decideStatusProposal(ownerId, leadId, offer.id, { decision: 'approve' }),
      (error: unknown) => error instanceof Conflict && error.code === 'STATUS_PROPOSAL_STALE',
    );
    assert.equal((await leads.get(ownerId, leadId))?.status, 'interviewing');

    // 16.08 constraints: one active investigation per moderation case, a
    // decided row must carry outcome + decided_at, evidence notes bounded.
    const caseId = randomUUID();
    await database.pool.query(
      `INSERT INTO moderation_cases (id, reporter_id, subject_type, subject_id, reason, details)
       VALUES ($1, $2, 'job', 'batch35-subject', 'scam', 'Asks for a deposit')`,
      [caseId, ownerId],
    );
    const investigationId = randomUUID();
    await database.pool.query(
      `INSERT INTO fraud_investigations (id, moderation_case_id, summary, opened_by)
       VALUES ($1, $2, 'Deposit requests reported by two candidates', $3)`,
      [investigationId, caseId, otherOwner],
    );
    await assert.rejects(
      database.pool.query(
        `INSERT INTO fraud_investigations (id, moderation_case_id, summary)
         VALUES ($1, $2, 'Second active investigation')`,
        [randomUUID(), caseId],
      ),
      /fraud_investigations_one_active_per_case/,
    );
    await assert.rejects(
      database.pool.query(`UPDATE fraud_investigations SET status = 'decided' WHERE id = $1`, [
        investigationId,
      ]),
      /fraud_investigations_decision_valid/,
    );
    await assert.rejects(
      database.pool.query(
        `INSERT INTO fraud_investigation_evidence (id, investigation_id, note)
         VALUES ($1, $2, $3)`,
        [randomUUID(), investigationId, 'x'.repeat(2001)],
      ),
      /fraud_investigation_evidence_note_bounded/,
    );
    await database.pool.query(
      `INSERT INTO fraud_investigation_evidence (id, investigation_id, author_id, note)
       VALUES ($1, $2, $3, 'Posting text asks for a refundable deposit before interview')`,
      [randomUUID(), investigationId, otherOwner],
    );
    await database.pool.query(
      `UPDATE fraud_investigations
       SET status = 'decided', outcome = 'confirmed_fraud', decided_by = $2, decided_at = now()
       WHERE id = $1`,
      [investigationId, otherOwner],
    );
    // After a decision a fresh investigation may open on the same case.
    await database.pool.query(
      `INSERT INTO fraud_investigations (id, moderation_case_id, summary)
       VALUES ($1, $2, 'Follow-up report on the same subject')`,
      [randomUUID(), caseId],
    );
  }));

test('Batch 36: candidate-owned skill study plan (15.11)', () =>
  withFreshDatabase(async (database) => {
    const ownerId = randomUUID();
    const otherOwner = randomUUID();
    for (const owner of [ownerId, otherOwner])
      await database.db.insert(users).values({
        id: owner,
        email: `${owner}@example.test`,
        passwordHash: 'synthetic-not-a-login',
      });
    const plans = new SkillStudyPlanRepository(database);

    const created = await plans.create(
      ownerId,
      skillStudyPlanCreateSchema.parse({
        skill: 'TypeScript',
        targetDate: '2027-02-01',
        note: 'Weekends',
      }),
    );
    assert.equal(created.outcome, 'created');
    if (created.outcome !== 'created') return;
    assert.equal(created.plan.status, 'planned');
    assert.equal(created.plan.targetDate, '2027-02-01');

    // One entry per skill per owner, case-insensitive; another owner may
    // plan the same skill independently.
    assert.deepEqual(
      await plans.create(ownerId, skillStudyPlanCreateSchema.parse({ skill: 'typescript' })),
      { outcome: 'conflict' },
    );
    assert.equal(
      (await plans.create(otherOwner, skillStudyPlanCreateSchema.parse({ skill: 'TypeScript' })))
        .outcome,
      'created',
    );

    // Owner scope: a foreign entry is indistinguishable from a missing one.
    assert.equal((await plans.list(ownerId)).length, 1);
    assert.equal(await plans.update(otherOwner, created.plan.id, { status: 'done' }), null);
    assert.equal(await plans.delete(otherOwner, created.plan.id), false);

    const updated = await plans.update(ownerId, created.plan.id, {
      status: 'learning',
      targetDate: null,
      note: null,
    });
    assert.equal(typeof updated === 'object' && updated?.status, 'learning');
    assert.equal(typeof updated === 'object' && updated?.targetDate, null);

    // Renaming onto an own skill is refused; constraints bound raw writes.
    await plans.create(ownerId, skillStudyPlanCreateSchema.parse({ skill: 'SQL' }));
    assert.equal(await plans.update(ownerId, created.plan.id, { skill: 'sql' }), 'duplicate');
    await assert.rejects(
      database.pool.query(
        `INSERT INTO skill_study_plans (id, owner_id, skill, status)
         VALUES ($1, $2, 'Go', 'mastered')`,
        [randomUUID(), ownerId],
      ),
      /skill_study_plans_status_valid/,
    );
    await assert.rejects(
      database.pool.query(
        `INSERT INTO skill_study_plans (id, owner_id, skill) VALUES ($1, $2, 'TYPESCRIPT')`,
        [randomUUID(), ownerId],
      ),
      /skill_study_plans_owner_skill_unique/,
    );

    // Erasure cascade: deleting the account removes its plan rows only.
    await database.pool.query('DELETE FROM users WHERE id = $1', [ownerId]);
    assert.deepEqual(await plans.list(ownerId), []);
    assert.equal((await plans.list(otherOwner)).length, 1);
  }));

test('Batch 129: candidate-owned networking contacts', () =>
  withFreshDatabase(async (database) => {
    const ownerId = randomUUID();
    const otherOwner = randomUUID();
    for (const owner of [ownerId, otherOwner])
      await database.db.insert(users).values({
        id: owner,
        email: `${owner}@example.test`,
        passwordHash: 'synthetic-not-a-login',
      });
    const contacts = new NetworkContactRepository(database);

    const created = await contacts.create(
      ownerId,
      networkContactCreateSchema.parse({
        name: 'Asha Rao',
        company: 'Acme',
        relationship: 'recruiter',
        nextFollowUpOn: '2026-12-29',
      }),
    );
    assert.equal(created.outcome, 'created');
    if (created.outcome !== 'created') return;
    assert.equal(created.contact.nextFollowUpOn, '2026-12-29');

    // One entry per name+company per owner, case-insensitive; the same
    // person at another company, and another owner's copy, are separate.
    assert.deepEqual(
      await contacts.create(
        ownerId,
        networkContactCreateSchema.parse({ name: 'asha rao', company: 'ACME' }),
      ),
      { outcome: 'conflict' },
    );
    assert.equal(
      (
        await contacts.create(
          ownerId,
          networkContactCreateSchema.parse({ name: 'Asha Rao', company: 'Globex' }),
        )
      ).outcome,
      'created',
    );
    assert.equal(
      (
        await contacts.create(
          otherOwner,
          networkContactCreateSchema.parse({ name: 'Asha Rao', company: 'Acme' }),
        )
      ).outcome,
      'created',
    );

    // Owner scope and clearable follow-up.
    assert.equal((await contacts.list(ownerId)).length, 2);
    assert.equal(await contacts.update(otherOwner, created.contact.id, { note: 'x' }), null);
    assert.equal(await contacts.delete(otherOwner, created.contact.id), false);
    const updated = await contacts.update(ownerId, created.contact.id, {
      lastContactedOn: '2026-12-22',
      nextFollowUpOn: null,
    });
    assert.equal(typeof updated === 'object' && updated?.lastContactedOn, '2026-12-22');
    assert.equal(typeof updated === 'object' && updated?.nextFollowUpOn, null);

    // Constraints bound raw writes.
    await assert.rejects(
      database.pool.query(
        `INSERT INTO network_contacts (id, owner_id, name, relationship)
         VALUES ($1, $2, 'Ben Lee', 'friend')`,
        [randomUUID(), ownerId],
      ),
      /network_contacts_relationship_valid/,
    );

    // Erasure cascade: deleting the account removes its contacts only.
    await database.pool.query('DELETE FROM users WHERE id = $1', [ownerId]);
    assert.deepEqual(await contacts.list(ownerId), []);
    assert.equal((await contacts.list(otherOwner)).length, 1);
  }));
