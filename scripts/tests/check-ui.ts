import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import {
  Auth,
  commandSchema,
  testUsers,
  Database,
  passwordHash,
  users,
  ProfileRepository,
  ProfilePhotoRepository,
  LeadRepository,
  matchingProfile,
  writableProfileSchema,
  PrivateFileResumeStorage,
  LocalQueue,
  publishPending,
  publishDueInterviewReminders,
} from '@careerscope/core';
import { createApp } from '../../apps/api/src/app.js';
import { collect } from '../../apps/workers/search/src/collect.js';
import { createRemoteOkProvider, type JobProvider } from '@careerscope/providers';
import { selectUiBrowsers } from './ui-browsers.js';
import {
  browserRequestFailureCategory,
  browserWarningCategory,
  browserWarningPaths,
  sameOriginBrowserPath,
  staleEarlierRouteRead,
  staleSavedRead,
  staleSearchRead,
} from './ui-requests.js';
import { API_PORT, JOB_SOURCE_PERMISSION_PENDING_MESSAGE } from '@careerscope/shared';
import {
  observeNotificationPage,
  observeNotificationServer,
} from '../jobs/notification-lifecycle.js';

// Surface the first failure as a CI annotation so the failing assertion is
// visible from the run summary without downloading job logs. The error is
// rethrown unchanged; no check is weakened or skipped.
const reportUiFailure = (reason: unknown) => {
  const message = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
  const safe = message
    .replaceAll('\n', ' | ')
    .replace(/cookie:[^|]*/gi, 'cookie: [redacted]')
    .slice(0, 600);
  process.stdout.write(`::error::check-ui failed: ${safe}\n`);
  process.exit(1);
};
process.on('unhandledRejection', reportUiFailure);
// A top-level await rejection surfaces as an uncaught exception, not an
// unhandled rejection; without this the CI annotation never fires and the
// failing assertion is invisible without job-log access (CI run
// 51626070547 browser step failed with only the generic annotation).
process.on('uncaughtException', reportUiFailure);

const notificationLifecycleOnly =
  process.env.CAREERSCOPE_UI_SCENARIO === 'notification-panel-close-before-mutation';
const profilePhotoOnly = process.env.CAREERSCOPE_UI_SCENARIO === 'profile-photo';
if (process.env.CAREERSCOPE_UI_SCENARIO && !notificationLifecycleOnly && !profilePhotoOnly)
  throw new Error('Unknown focused browser scenario');
if (notificationLifecycleOnly) {
  assert.equal(process.env.CAREERSCOPE_UI_BROWSER, 'chromium');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.DEPLOYMENT_ENVIRONMENT, 'development');
}

// Click an idempotent retry control whose alert/panel can re-render (and
// detach the resolved button) while Playwright is actionability-checking it
// — CI #1127 timed out exactly that way on the notification-preference
// Retry. The locator is lazy, so each attempt re-resolves against the live
// DOM. Only use this for read retries: a click that lands just before a
// detach could otherwise be repeated. The caller's outcome assertion (the
// recovered UI state) is unchanged and remains the real check.
const clickReResolving = async (locator: import('playwright').Locator, label: string) => {
  const deadline = Date.now() + 30_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      await locator.click({ timeout: 3_000 });
      return;
    } catch (error) {
      lastError = error;
      // The control disappearing after a failed click attempt means the
      // retry already landed and the error state cleared; let the caller's
      // outcome assertion prove or refute that.
      if ((await locator.count()) === 0) return;
      await locator.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => undefined);
    }
  }
  throw new Error(`${label}: retry control never became clickable`, { cause: lastError });
};

// Check a required acceptance checkbox whose form can re-render while
// Playwright actionability-checks stability (CI #1133 timed out that way).
// Each attempt re-resolves the lazy locator; the checked-state assertion
// afterwards remains the real check.
const checkReResolving = async (locator: import('playwright').Locator, label: string) => {
  const deadline = Date.now() + 30_000;
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      await locator.check({ timeout: 3_000 });
      if (await locator.isChecked()) return;
    } catch (error) {
      lastError = error;
      await locator.waitFor({ state: 'visible', timeout: 3_000 }).catch(() => undefined);
    }
  }
  throw new Error(`${label}: checkbox never became checkable`, { cause: lastError });
};

const requiredResponsiveWidths = [320, 360, 390, 768, 1024, 1280, 1440, 1920] as const;
const responsiveWidthsEndingAt = (lastWidth: (typeof requiredResponsiveWidths)[number]) => [
  ...requiredResponsiveWidths.filter((width) => width !== lastWidth),
  lastWidth,
];
// 8.11/9.14: the phone widths the mobile job-card and mobile application
// workflow assertions below run at, explicitly and per element. These are
// emulated viewports in desktop browser engines only — they are not
// real Android/iOS device verification, which remains an open gate.
const mobileViewportWidths = [320, 360, 390] as const;
const assertNoMobilePageOverflow = async (
  page: import('playwright').Page,
  label: string,
  width: number,
) => {
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
    false,
    `${label} overflows horizontally at ${width}px`,
  );
};
const assertMobileElement = async (
  locator: import('playwright').Locator,
  label: string,
  width: number,
  options: { minHeight?: number } = {},
) => {
  await locator.scrollIntoViewIfNeeded();
  assert.equal(await locator.isVisible(), true, `${label} is not visible at ${width}px`);
  const box = await locator.boundingBox();
  assert.ok(box, `${label} has no layout box at ${width}px`);
  assert.ok(
    box.x >= -1 && box.x + box.width <= width + 1,
    `${label} extends beyond the ${width}px viewport: ${JSON.stringify(box)}`,
  );
  if (options.minHeight)
    assert.ok(
      box.height >= options.minHeight - 0.5,
      `${label} is ${box.height}px tall at ${width}px, below the ${options.minHeight}px touch target`,
    );
};
const browserConsoleErrorKind = (message: { text(): string; location(): { url: string } }) => {
  const text = message.text();
  if (text === 'careerscope-runtime-guard-sentinel') return 'synthetic console sentinel';
  let path = 'unknown source';
  try {
    path = new URL(message.location().url).pathname.replace(
      /\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi,
      '/:id',
    );
  } catch {
    // Do not expose raw browser URLs in CI diagnostics.
  }
  const networkError = text.match(/net::(ERR_[A-Z_]+)/)?.[1];
  if (networkError) return `network ${networkError}`;
  const failedResourceStatus = text.match(/status of (\d{3})/i)?.[1];
  if (/failed to load resource/i.test(text)) {
    return failedResourceStatus
      ? `resource HTTP ${failedResourceStatus} at ${path}`
      : `failed resource at ${path}`;
  }
  if (/content[- ]security[- ]policy|contentsecuritypolicy/i.test(text)) return 'CSP violation';
  if (/hydration/i.test(text)) return 'hydration error';
  if (/TypeError|ReferenceError|SyntaxError/.test(text)) {
    return text.match(/TypeError|ReferenceError|SyntaxError/)?.[0] ?? 'JavaScript error';
  }
  return `unclassified console error at ${path}`;
};
const installUnhandledRejectionGuard = (page: import('playwright').Page) =>
  page.addInitScript(() => {
    const target = window as Window & { __CAREERSCOPE_UNHANDLED_REJECTIONS__?: string[] };
    target.__CAREERSCOPE_UNHANDLED_REJECTIONS__ = [];
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason;
      const knownErrorNames = new Set(['Error', 'TypeError', 'ReferenceError', 'SyntaxError']);
      const category =
        reason instanceof Error && knownErrorNames.has(reason.name) ? reason.name : typeof reason;
      target.__CAREERSCOPE_UNHANDLED_REJECTIONS__?.push(category);
      // The harness reports a bounded category rather than a potentially
      // sensitive rejection message; suppress the browser's raw console copy.
      event.preventDefault();
    });
  });
const unhandledRejections = (page: import('playwright').Page) =>
  page.evaluate(() => {
    const values = (window as Window & { __CAREERSCOPE_UNHANDLED_REJECTIONS__?: string[] })
      .__CAREERSCOPE_UNHANDLED_REJECTIONS__;
    return values ? [...values] : [];
  });
const expectedOtpFixtureConsoleErrors = new Set([
  'resource HTTP 401 at /api/otp/verify',
  'resource HTTP 502 at /api/notifications/preferences',
  'resource HTTP 503 at /api/notifications/preferences',
  // This browser flow intentionally stubs only authentication and email-change
  // contracts. Other authenticated-page reads use the fixture's explicit 404
  // fallback; a new API path is not silently allowlisted.
  'resource HTTP 404 at /api/profile',
  'resource HTTP 404 at /api/resumes',
  'resource HTTP 404 at /api/searches',
  'resource HTTP 404 at /api/leads',
  'resource HTTP 404 at /api/notifications',
  'resource HTTP 404 at /api/account/sessions',
  'resource HTTP 404 at /api/account/marketing-consent',
]);
const expectedAuthenticatedJourneyConsoleErrors = new Set([
  // These are deliberate negative API cases asserted by this browser suite:
  // outage, rate-limit, stale/deleted resource, validation, and conflict UX.
  // Changing the password invalidates every session; a request already in
  // flight during that explicit session revocation can therefore receive 401
  // while the authenticated shell clears private state and redirects.
  'resource HTTP 401 at /api/leads',
  // The reduced-motion preference is read by the authenticated shell; an
  // already-in-flight read can receive 401 after the password-change journey
  // revokes all sessions. The shell must route that through its shared expiry
  // handler, and the query must not retry an authentication failure.
  'resource HTTP 401 at /api/profile/accessibility',
  'resource HTTP 503 at /api/login',
  'resource HTTP 507 at /api/resumes',
  'resource HTTP 500 at /api/resumes',
  'resource HTTP 503 at /api/preparation',
  // Telugu/Hindi settings journeys deliberately return a sanitized 503 and
  // assert the localized status category without exposing response details.
  'resource HTTP 503 at /api/account/sessions/revoke-others',
  'resource HTTP 500 at /api/account/sessions/revoke-others',
  'resource HTTP 429 at /api/account/sessions/revoke-others',
  'resource HTTP 401 at /api/login',
  'resource HTTP 503 at /api/searches/:id/export',
  'resource HTTP 401 at /api/searches/:id/export',
  'resource HTTP 401 at /api/session/refresh',
  'resource HTTP 503 at /api/searches/:id/cancel',
  'resource HTTP 503 at /api/leads',
  'resource HTTP 409 at /api/leads/:id',
  'resource HTTP 409 at /api/profile',
  'resource HTTP 400 at /api/searches/not-a-uuid',
  'resource HTTP 404 at /api/searches/:id',
  'resource HTTP 400 at /api/leads/not-a-uuid',
  'resource HTTP 404 at /api/leads/:id',
  'resource HTTP 500 at /api/searches',
]);

const configured = process.env.DATABASE_URL;
assert.ok(configured);
const uiBrowsers = selectUiBrowsers(
  { chromium, firefox, webkit },
  process.env.CAREERSCOPE_UI_BROWSER,
);
const url = new URL(configured);
assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
const admin = new Database(configured);
const name = `test_${randomUUID().replaceAll('-', '')}`;
await admin.pool.query(`CREATE DATABASE "${name}" TEMPLATE template0`);
url.pathname = `/${name}`;
const database = new Database(url.href);
const ownerId = randomUUID();
const password = randomUUID();
const profilePhotoFixture = await sharp({
  create: {
    width: 1,
    height: 1,
    channels: 4,
    background: { r: 20, g: 80, b: 180, alpha: 1 },
  },
})
  .png()
  .toBuffer();
const origin = process.env.APP_ORIGIN ?? 'http://localhost:5280';
const resumeDirectory = await mkdtemp(join(tmpdir(), 'careerscope-resume-ui-'));
const keyFile = join(resumeDirectory, 'encryption.key');
const encryptionKey = randomBytes(32).toString('hex');
await writeFile(keyFile, encryptionKey, { mode: 0o600, flag: 'wx' });
const objectDirectory = join(resumeDirectory, 'objects');
const resumeStorage = new PrivateFileResumeStorage({ directory: objectDirectory, encryptionKey });
await resumeStorage.initialize();
const filesQueue = new LocalQueue(process.env.QUEUE_REDIS_URL!);
const filesQueueName = `test-files-${randomUUID()}`;
const syntheticPermittedSources = new Set(['greenhouse', 'lever', 'ashby', 'workable']);
const requestLifecycleAudit = new Map<
  string,
  {
    route: string;
    requestAt: number;
    responseAt: number | null;
    status: number | null;
    writableFinished: boolean | null;
  }
>();
let filesWorker: ReturnType<typeof spawn> | undefined;
const app = await createApp(database, origin, async () => true, {
  testHarnessPasswordLogin: true,
  registrationEnabled: true,
  registrationPolicy: {
    termsVersion: 'test-terms-1',
    termsUrl: 'https://careerscope.test/terms',
    privacyVersion: 'test-privacy-1',
    privacyUrl: 'https://careerscope.test/privacy',
    marketingVersion: 'test-marketing-1',
  },
  // The browser fixture uses only synthetic source data; production does not
  // inject this approval bypass and remains bound to recorded profiles.
  sourcePermitted: (source) => syntheticPermittedSources.has(source),
  resumeStorage,
});
if (notificationLifecycleOnly) {
  app.server.prependListener('request', (request, response) =>
    observeNotificationServer(request, response, 'fastify'),
  );
}
// Ephemeral test-only request correlation for the Chromium settlement failure.
// Never log request bodies, cookies, or application data.
app.addHook('onRequest', (request, _reply, done) => {
  const id = request.headers['x-careerscope-ui-lifecycle-id'];
  const path = new URL(request.url, origin).pathname;
  if (
    typeof id === 'string' &&
    /^[0-9a-f-]{36}$/i.test(id) &&
    request.method === 'GET' &&
    (path === '/api/profile/accessibility' || path === '/api/notifications')
  ) {
    requestLifecycleAudit.set(id, {
      route: path,
      requestAt: performance.now(),
      responseAt: null,
      status: null,
      writableFinished: null,
    });
  }
  done();
});
app.addHook('onResponse', (request, reply, done) => {
  const id = request.headers['x-careerscope-ui-lifecycle-id'];
  const record = typeof id === 'string' ? requestLifecycleAudit.get(id) : undefined;
  if (record) {
    record.responseAt = performance.now();
    record.status = reply.statusCode;
    record.writableFinished = reply.raw.writableFinished;
  }
  done();
});
try {
  await migrate(database.db, {
    migrationsFolder: fileURLToPath(new URL('../../migrations', import.meta.url)),
  });
  await filesQueue.initialize(filesQueueName);
  // A starting worker must never delete a temporary another process may still own.
  const pendingFile = join(objectDirectory, `${randomUUID()}.pending`);
  await writeFile(pendingFile, Buffer.alloc(4096));
  const aged = new Date(Date.now() - 86400000);
  await utimes(pendingFile, aged, aged);
  filesWorker = spawn(
    process.execPath,
    [fileURLToPath(new URL('../../apps/workers/search/dist/files.js', import.meta.url))],
    {
      env: {
        ...process.env,
        DATABASE_URL: url.href,
        RESUME_STORAGE_DIRECTORY: objectDirectory,
        RESUME_STORAGE_KEY_FILE: keyFile,
        FILES_QUEUE_NAME: filesQueueName,
      },
      // Keep the readiness token machine-readable on stdout, while preserving
      // startup diagnostics in CI instead of replacing the worker's real error
      // with the generic early-exit message below.
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error('Synthetic files worker startup timed out')),
      30000,
    );
    filesWorker!.once('error', () => {
      clearTimeout(timeout);
      reject(new Error('Synthetic files worker failed to start'));
    });
    filesWorker!.once('exit', () => {
      clearTimeout(timeout);
      reject(new Error('Synthetic files worker exited before readiness'));
    });
    filesWorker!.stdout!.on('data', (chunk) => {
      if (String(chunk).includes('isolated files worker ready')) {
        clearTimeout(timeout);
        resolve();
      }
    });
  });
  await database.db
    .insert(users)
    .values({ id: ownerId, email: 'ui@example.test', passwordHash: await passwordHash(password) });
  assert.equal((await readFile(pendingFile)).length, 4096);
  assert.equal((await resumeStorage.inventory()).temporaries, 1);
  const search = await database.createSearch(ownerId, 'browser-fixture', {
    query: 'React',
    sources: ['remoteok', 'himalayas'],
  });
  const command = (await database.unpublished())[0]!.command;
  const fence = await database.claim(command.id);
  assert.ok(fence);
  const scored = await collect(
    // `origin` is required by the collect contract; the fixture omitted it and
    // nothing noticed, because this file is in no tsconfig.
    { query: 'React', origin: 'manual', sources: ['remoteok'] },
    new AbortController().signal,
    {
      ...createRemoteOkProvider(),
      async *search() {
        yield {
          source: 'remoteok' as const,
          sourceJobId: 'scored-fixture',
          title: 'Scored React Engineer',
          companyName: 'Flagged Technology',
          location: 'Remote',
          isRemote: true,
          description:
            'Build React and TypeScript interfaces backed by PostgreSQL. 3-5 years of experience.',
          hasFullDescription: false,
          sourceUrl: 'https://remoteok.com/remote-jobs/scored',
          applyUrl: 'https://example.test/scored',
        };
      },
    },
    undefined,
    {
      profile: matchingProfile(
        writableProfileSchema.parse({
          candidate: {
            fullName: 'Synthetic Candidate',
            email: 'synthetic@example.test',
            location: 'Hyderabad',
          },
          preferences: {
            titles: ['React Engineer'],
            techStack: ['React', 'TypeScript'],
            excludeCompanies: ['Flagged Technology'],
          },
          application: { yearsOfExperience: 4 },
        }),
      ),
      now: Date.parse('2026-09-13T12:00:00Z'),
    },
  );
  assert.equal(scored.jobs.length, 1);
  const sourceOutcomes = [
    {
      source: 'remoteok' as const,
      status: 'completed' as const,
      accepted: 1,
      limited: false,
      errorCode: null,
      durationMs: 0,
    },
    {
      source: 'himalayas' as const,
      status: 'failed' as const,
      accepted: 1,
      limited: false,
      errorCode: 'source_permission_pending' as const,
    },
  ];
  await database.completeCollection(
    command,
    fence,
    [
      {
        fingerprint: 'browser-fixture',
        sourceJobId: 'browser-fixture',
        title: 'Senior React Engineer',
        company: 'Example Technology',
        location: 'Remote',
        description: 'Build accessible interfaces using React and TypeScript.',
        source: 'himalayas',
        sourceUrl: 'https://himalayas.app/jobs/synthetic',
        sourceLinks: [
          { source: 'himalayas', url: 'https://himalayas.app/jobs/synthetic' },
          { source: 'remoteok', url: 'https://remoteok.com/remote-jobs/synthetic' },
        ],
        applyUrl: 'https://example.test/apply',
        postedAt: null,
      },
      ...scored.jobs,
    ],
    sourceOutcomes,
  );
  const datedPosting = scored.jobs.find(({ title }) => title === 'Scored React Engineer');
  assert.ok(datedPosting);
  await database.pool.query(
    'UPDATE job_sightings SET repost_count = 2 WHERE owner_id = $1 AND fingerprint = $2',
    [ownerId, datedPosting.fingerprint],
  );
  // A separate approved-source failure keeps the retry control covered without
  // making the historical Himalayas fixture look retryable before rights are
  // recorded. Both the account and provider data are synthetic.
  const retryableSearch = await database.createSearch(ownerId, 'browser-retry-fixture', {
    query: 'Greenhouse Retry',
    sources: ['greenhouse'],
  });
  const retryableCommand = (await database.unpublished()).find(
    (entry) => entry.command.aggregateId === retryableSearch.id,
  )!.command;
  const retryableFence = await database.claim(retryableCommand.id);
  assert.ok(retryableFence);
  assert.equal(
    await database.completeCollection(
      retryableCommand,
      retryableFence,
      [],
      [
        {
          source: 'greenhouse',
          status: 'failed',
          accepted: 0,
          limited: false,
          errorCode: 'source_failed',
        },
      ],
    ),
    true,
  );
  // A second, entirely unrelated owner with a real run and a real saved lead.
  // `/jobs?run=` and `/saved?lead=` are attacker-supplied input: these two ids
  // are genuine and well-formed, so "unknown id" checks alone would not prove
  // owner isolation still holds once the ids became addressable at all.
  const foreignOwnerId = randomUUID();
  await database.db.insert(users).values({
    id: foreignOwnerId,
    email: 'foreign-owner@example.test',
    passwordHash: await passwordHash(password),
  });
  await new ProfileRepository(database).save(foreignOwnerId, {
    revision: 0,
    profile: {
      candidate: {
        fullName: 'Foreign Owner Candidate',
        email: 'foreign-owner@example.test',
        location: 'Remote',
      },
      preferences: { titles: ['Product Designer'], techStack: ['Figma'] },
      application: {},
      accessibility: { reducedMotion: false },
    },
  });
  const foreignRun = await database.createSearch(foreignOwnerId, 'foreign-owner-fixture', {
    query: 'Foreign Owner Secret Query',
    sources: ['remoteok'],
  });
  const foreignCommand = (await database.unpublished()).find(
    (entry) => entry.command.aggregateId === foreignRun.id,
  )!.command;
  const foreignFence = await database.claim(foreignCommand.id);
  assert.ok(foreignFence);
  assert.equal(
    await database.completeCollection(
      foreignCommand,
      foreignFence,
      [
        {
          fingerprint: 'foreign-owner-fixture',
          sourceJobId: 'foreign-owner-fixture',
          title: 'Foreign Owner Secret Role',
          company: 'Foreign Owner Company',
          location: 'Remote',
          description: 'Another owner’s private job data.',
          source: 'remoteok',
          sourceUrl: 'https://remoteok.com/remote-jobs/foreign',
          applyUrl: 'https://example.test/foreign',
          postedAt: null,
        },
      ],
      [
        {
          source: 'remoteok',
          status: 'completed',
          accepted: 1,
          limited: false,
          errorCode: null,
        },
      ],
    ),
    true,
  );
  const foreignJobId = (
    await database.pool.query<{ id: string }>(
      'SELECT id FROM search_jobs WHERE owner_id = $1 AND run_id = $2',
      [foreignOwnerId, foreignRun.id],
    )
  ).rows[0]!.id;
  const foreignLead = await new LeadRepository(database).save(foreignOwnerId, {
    jobId: foreignJobId,
  });
  assert.ok(foreignLead);
  const screenshotDirectory = join(
    fileURLToPath(new URL('../../test-results/', import.meta.url)),
    `ui-${Date.now()}-${randomUUID()}`,
  );
  const screenshotPath = (name: string) => join(screenshotDirectory, name);
  // Batch 140: theme and sign-out live in the topbar account menu (the
  // Muse 5 bell/avatar/chevron bar), so open it before using them. The
  // menu stays open after a theme switch, hence the open-state check.
  const openAccountMenu = async (page: import('playwright').Page) => {
    const summary = page.locator('header summary[aria-label="Account menu"]');
    const isOpen = await summary.evaluate(
      (element) => (element.closest('details') as HTMLDetailsElement | null)?.open ?? false,
    );
    if (!isOpen) await summary.click();
  };
  await mkdir(screenshotDirectory, { recursive: true });
  await app.listen({ host: '127.0.0.1', port: API_PORT });
  const axeSource = await readFile(
    fileURLToPath(new URL('../../node_modules/axe-core/axe.min.js', import.meta.url)),
    'utf8',
  );
  /** Fails on any WCAG 2.1 A/AA violation at the given widths. */
  const accessible = async (
    page: import('playwright').Page,
    engine: string,
    view: string,
    heading: string | RegExp,
  ) => {
    // axe must sample the route it is supposed to be auditing, not the
    // outgoing one: during a client-side transition the previous route's DOM
    // and its <title> are both still present, so "the title is non-empty"
    // (which this used to wait for) is satisfied by the stale document — the
    // exact moment WebKit was observed sampling (axe `document-title`,
    // intermittently). Waiting for *this* view's own <h1> is a route-specific
    // signal that cannot be satisfied by the previous route. The title is
    // then still required to be non-empty, so a genuinely title-less page
    // fails loudly here (Playwright's 30s default) rather than inside axe.
    await page.getByRole('heading', { level: 1, name: heading }).waitFor({ state: 'visible' });
    await page.waitForFunction(() => document.title.trim().length > 0);
    for (const width of responsiveWidthsEndingAt(1440)) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(axeSource);
      const audit = await page.evaluate(async () => {
        const runner = (
          globalThis as unknown as {
            axe: {
              run: (
                context: unknown,
                options: unknown,
              ) => Promise<{
                violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[];
              }>;
            };
          }
        ).axe;
        return runner.run(document, {
          runOnly: {
            type: 'tag',
            // CS-15 AC1 says WCAG 2.2 AA. This list pinned 2.1 until 2026-09-25,
            // so the check that enforces the baseline was one WCAG version
            // behind the criterion it exists to enforce — axe-core 4.12 ships
            // the 2.2 rules (target size 2.5.8, focus not obscured 2.4.11) and
            // they were simply not requested.
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'],
          },
        });
      });
      assert.deepEqual(
        audit.violations.map(
          (violation) =>
            `${violation.id} [${violation.impact}] ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
        ),
        [],
        `${engine} ${view} at ${width}px has accessibility violations`,
      );
    }
  };
  for (const [engine, browserType] of profilePhotoOnly
    ? uiBrowsers.filter(([engine]) => engine === 'chromium')
    : uiBrowsers) {
    // Legacy password-account fixtures exercise existing data/session behavior.
    // The public test selector and its real allowlist are verified separately.
    const accountEmail = `signup-${engine}@example.test`;
    await new Auth(database).register(accountEmail, password);
    const otpEmail = `otp-${engine}@example.test`;
    await new Auth(database).register(otpEmail, password);
    // Each browser engine runs the same end-to-end scenario against the shared
    // temporary database. The scenario intentionally creates a saved lead and
    // then exercises its failure/retry path; without resetting only this
    // owner's lead rows, the next engine correctly hydrates that lead as
    // already saved and the assertion that starts from "Save Job" becomes
    // order-dependent. Keep the unrelated foreign-owner fixture intact so the
    // authorization checks still exercise a real cross-owner record.
    await database.pool.query('DELETE FROM interview_round_documents WHERE owner_id = $1', [
      ownerId,
    ]);
    await database.pool.query('DELETE FROM interview_rounds WHERE owner_id = $1', [ownerId]);
    await database.pool.query('DELETE FROM lead_history WHERE owner_id = $1', [ownerId]);
    await database.pool.query('DELETE FROM saved_leads WHERE owner_id = $1', [ownerId]);
    // Settings panels added after this fixture was written read these two
    // account endpoints on every Settings visit. The mocked network boundary
    // answers them with the same shapes the real API returns for an account
    // with nothing recorded, instead of the catch-all 404 below.
    const installSettingsAccountFixtures = async (page: import('playwright').Page) => {
      await page.route('**/api/account/consents', (route) =>
        route.fulfill({
          contentType: 'application/json',
          json: {
            consents: [
              {
                id: 'marketing',
                state: 'not_recorded',
                recordedAt: null,
                version: null,
                channels: null,
                revoke: null,
              },
              {
                id: 'mailbox_integration',
                state: 'not_available',
                recordedAt: null,
                version: null,
                channels: null,
                revoke: null,
              },
            ],
            deletion: {
              method: 'POST',
              path: '/api/account/privacy-requests',
              body: { type: 'erasure' },
              available: true,
            },
          },
        }),
      );
      await page.route('**/api/account/verification', (route) =>
        route.fulfill({
          contentType: 'application/json',
          json: {
            verification: {
              status: 'none',
              statement: '',
              confirmsOwnProfile: false,
              confirmsAccurate: false,
              submittedAt: null,
              decidedAt: null,
              updatedAt: null,
            },
          },
        }),
      );
    };
    const browser = await browserType.launch();
    try {
      const rejectionGuardProbe = await browser.newPage();
      await installUnhandledRejectionGuard(rejectionGuardProbe);
      await rejectionGuardProbe.goto('about:blank');
      await rejectionGuardProbe.evaluate(() => {
        void Promise.reject(new TypeError('synthetic guard probe'));
      });
      await rejectionGuardProbe.waitForFunction(
        () =>
          (window as Window & { __CAREERSCOPE_UNHANDLED_REJECTIONS__?: string[] })
            .__CAREERSCOPE_UNHANDLED_REJECTIONS__?.length === 1,
      );
      assert.deepEqual(await unhandledRejections(rejectionGuardProbe), ['TypeError']);
      await rejectionGuardProbe.close();

      // prettier-ignore
      if (!profilePhotoOnly) {
      const otpPage = await browser.newPage();
      await installUnhandledRejectionGuard(otpPage);
      let otpRequestCount = 0;
      let otpVerified = false;
      let otpCurrentEmail = otpEmail;
      let otpEmailVerificationTimestamp: string | null = '2026-10-20T12:00:00.000Z';
      let emailChangeRequestCount = 0;
      const emailChangeVerifications: string[] = [];
      const otpPageErrors: string[] = [];
      const otpConsoleErrors: string[] = [];
      const otpInflight = new Set<import('playwright').Request>();
      otpPage.on('request', (request) => {
        if (request.resourceType() !== 'eventsource') otpInflight.add(request);
      });
      otpPage.on('requestfinished', (request) => otpInflight.delete(request));
      otpPage.on('requestfailed', (request) => otpInflight.delete(request));
      otpPage.on('pageerror', (error) => otpPageErrors.push(error.message));
      otpPage.on('crash', () => otpPageErrors.push('page crashed'));
      otpPage.on('console', (message) => {
        if (message.type() === 'error') otpConsoleErrors.push(browserConsoleErrorKind(message));
      });
      const otpConsoleSentinel = otpPage.waitForEvent(
        'console',
        (message) =>
          message.type() === 'error' && message.text() === 'careerscope-runtime-guard-sentinel',
      );
      await otpPage.evaluate(() => console.error('careerscope-runtime-guard-sentinel'));
      await otpConsoleSentinel;
      assert.deepEqual(otpConsoleErrors, ['synthetic console sentinel']);
      otpConsoleErrors.length = 0;
      const settleOtpRequests = async (label: string) => {
        const deadline = Date.now() + 45000;
        let quietSince = Date.now();
        const blocking = () =>
          [...otpInflight].filter((request) => {
            const path = new URL(request.url()).pathname;
            // Shell background reads (notification polling, accessibility
            // preference) can stay in flight across route changes; they are
            // not part of the sign-in contract this settle guards.
            return !(
              request.method() === 'GET' &&
              ['/api/notifications','/api/profile/accessibility','/api/pipeline','/api/offers','/api/leads','/api/searches','/api/resumes','/api/profile'].includes(path)
            );
          });
        while (Date.now() < deadline) {
          if (blocking().length > 0) quietSince = Date.now();
          else if (Date.now() - quietSince >= 250) return;
          await otpPage.waitForTimeout(25);
        }
        assert.fail(
          `${engine} ${label} left requests in flight: ${blocking()
            .map((request) => `${request.method()} ${request.url()}`)
            .join(', ')}`,
        );
      };
      // Deterministic browser contract test: real CareerScope UI, while the
      // network boundary is mocked so no real email or account is contacted.
      await otpPage.route('**/api/**', (route) =>
        route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"code":"NOT_FOUND","message":"Not found","requestId":"00000000-0000-4000-8000-000000000000"}',
        }),
      );
      // The authenticated shell and dashboard fire their data reads as soon
      // as sign-in lands. Answer them with valid empty payloads (the same
      // shapes the visual suite mocks) instead of the generic 404: a 404
      // makes every query retry with backoff, and the staggered retry storm
      // can keep requests in flight past the settle deadline below.
      for (const [path, json] of [
        ['**/api/profile', { revision: 0, profile: null, updatedAt: null }],
        ['**/api/resumes', { enabled: true, items: [] }],
        ['**/api/searches', { items: [] }],
        ['**/api/leads**', { items: [], nextCursor: null }],
        ['**/api/pipeline', { stages: [], stalledActive: 0 }],
        ['**/api/offers', { items: [] }],
        ['**/api/notifications', { items: [], unreadCount: 0 }],
      ] as const) {
        await otpPage.route(path, (route) =>
          route.fulfill({ contentType: 'application/json', json }),
        );
      }
      await otpPage.route('**/api/profile/photo**', (route) => route.fulfill({ status: 204 }));
      await otpPage.route('**/api/profile/accessibility', (route) =>
        route.fulfill({ contentType: 'application/json', json: { reducedMotion: false } }),
      );
      await otpPage.route('**/api/account/recovery-email', (route) =>
        route.fulfill({
          contentType: 'application/json',
          json: { configured: false, verifiedAt: null, cooldownEndsAt: null, available: false },
        }),
      );
      await otpPage.route('**/api/account/privacy-requests', (route) =>
        route.fulfill({ contentType: 'application/json', json: { items: [] } }),
      );
      await otpPage.route('**/api/moderation/reports', (route) =>
        route.fulfill({ contentType: 'application/json', json: { items: [] } }),
      );
      await installSettingsAccountFixtures(otpPage);
      await otpPage.route('**/api/session/logout', (route) =>
        route.fulfill({ contentType: 'application/json', json: { authenticated: false } }),
      );
      await otpPage.route('**/api/session', (route) =>
        route.fulfill({
          contentType: 'application/json',
          json: otpVerified
            ? {
                authenticated: true,
                csrf: 'synthetic-csrf-token',
                email: otpCurrentEmail,
                emailVerifiedAt: otpEmailVerificationTimestamp,
                owner: 'a'.repeat(64),
                aiEnabled: false,
                emailOtpEnabled: true,
              }
            : {
                authenticated: false,
                registrationEnabled: true,
                emailOtpEnabled: true,
                testUsersEnabled: false,
                testAccounts: [],
                legalDocuments: {
                  termsVersion: 'test-terms-1',
                  termsUrl: 'https://careerscope.test/terms',
                  privacyVersion: 'test-privacy-1',
                  privacyUrl: 'https://careerscope.test/privacy',
                },
              },
        }),
      );
      let otpInterviewRemindersEnabled = true;
      const otpPreferences = () => ({
        interviewRemindersInAppEnabled: otpInterviewRemindersEnabled,
        kinds: {
          interview: { inApp: otpInterviewRemindersEnabled, email: false },
          jobMatch: { inApp: true, email: false },
          application: { inApp: true, email: false },
          recruiter: { inApp: true, email: false },
        },
        locale: 'en',
        timeZone: 'Asia/Kolkata',
        quietHours: { enabled: false, start: '22:00', end: '07:00' },
        digest: { mode: 'immediate', time: '08:00' },
        jobMatchThresholdPercent: 70,
        marketingOptIn: false,
      });
      let loseNextPreferenceResponse = false;
      let failNextPreferenceRead = false;
      await otpPage.route('**/api/notifications/preferences', (route) => {
        if (route.request().method() === 'GET') {
          if (failNextPreferenceRead) {
            failNextPreferenceRead = false;
            return route.fulfill({ status: 503, contentType: 'application/json', json: {} });
          }
          return route.fulfill({
            contentType: 'application/json',
            json: otpPreferences(),
          });
        }
        if (route.request().method() !== 'PUT')
          return route.fulfill({ status: 405, contentType: 'application/json', json: {} });
        const body = route.request().postDataJSON() as {
          interviewRemindersInAppEnabled: boolean;
        };
        otpInterviewRemindersEnabled = body.interviewRemindersInAppEnabled;
        if (loseNextPreferenceResponse) {
          loseNextPreferenceResponse = false;
          // Model a gateway failure after the origin committed the write. The
          // UI must refresh instead of claiming the old value is still active.
          return route.fulfill({ status: 502, contentType: 'application/json', json: {} });
        }
        return route.fulfill({
          contentType: 'application/json',
          json: otpPreferences(),
        });
      });
      await otpPage.route('**/api/otp/request', (route) => {
        otpRequestCount += 1;
        return route.fulfill({
          status: 202,
          contentType: 'application/json',
          json: {
            message: 'If the request can be completed, check your inbox for a verification code.',
            expiresInSeconds: 300,
            resendAfterSeconds: 60,
          },
        });
      });
      await otpPage.route('**/api/otp/verify', async (route) => {
        const body = route.request().postDataJSON() as { email: string; code: string };
        if (body.email !== otpEmail || body.code !== '123456')
          return route.fulfill({
            status: 401,
            contentType: 'application/json',
            json: { error: 'Invalid or expired verification code', requestId: randomUUID() },
          });
        otpVerified = true;
        return route.fulfill({ contentType: 'application/json', json: { authenticated: true } });
      });
      await otpPage.route('**/api/account/email-change/request', async (route) => {
        emailChangeRequestCount += 1;
        const body = route.request().postDataJSON() as { newEmail: string };
        assert.equal(body.newEmail, 'updated@example.test');
        return route.fulfill({
          status: 202,
          contentType: 'application/json',
          json: { message: 'If the request can be completed, check both email inboxes.' },
        });
      });
      await otpPage.route('**/api/account/email-change/verify', async (route) => {
        const body = route.request().postDataJSON() as { address: string; code: string };
        emailChangeVerifications.push(body.address);
        const emailChanged = emailChangeVerifications.length === 2;
        if (emailChanged) otpCurrentEmail = 'updated@example.test';
        return route.fulfill({
          contentType: 'application/json',
          json: { verified: body.address, emailChanged },
        });
      });
      await otpPage.goto(`${origin}/sign-in`);
      await otpPage.getByRole('heading', { level: 1, name: 'Sign in to CareerScope' }).waitFor();
      await accessible(otpPage, engine, 'OTP request form', 'Sign in to CareerScope');
      await otpPage.getByLabel('Email address').fill(otpEmail);
      await otpPage.getByRole('button', { name: 'Send verification code' }).click();
      await otpPage.getByLabel('Six-digit verification code').waitFor();
      await accessible(otpPage, engine, 'OTP verification form', 'Sign in to CareerScope');
      for (const width of responsiveWidthsEndingAt(1440)) {
        await otpPage.setViewportSize({ width, height: 900 });
        assert.equal(
          await otpPage.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} OTP form overflows horizontally at ${width}px`,
        );
      }
      assert.equal(
        await otpPage
          .getByLabel('Six-digit verification code')
          .evaluate((element) => element === document.activeElement),
        true,
      );
      assert.equal(
        await otpPage.getByRole('button', { name: /Resend code in/ }).isDisabled(),
        true,
      );
      await otpPage.getByLabel('Six-digit verification code').fill('000000');
      await otpPage.getByRole('button', { name: 'Verify and sign in' }).click();
      await otpPage.getByRole('alert').filter({ hasText: 'invalid or expired' }).waitFor();
      assert.equal(await otpPage.getByLabel('Six-digit verification code').inputValue(), '');
      await otpPage.getByLabel('Six-digit verification code').fill('123456');
      await otpPage.getByRole('button', { name: 'Verify and sign in' }).click();
      await otpPage.waitForURL((url) => url.pathname === '/dashboard');
      await settleOtpRequests('dashboard after OTP sign-in');
      assert.equal(otpRequestCount, 1, 'one explicit send action must issue one code request');
      assert.equal(
        await otpPage
          .evaluate(() => Object.values(localStorage).join(' '))
          .then((value) => value.includes('123456')),
        false,
        'OTP must not be persisted in browser storage',
      );
      await otpPage.goto(`${origin}/settings`);
      await otpPage.getByRole('heading', { name: 'Account security', exact: true }).waitFor();
      const otpReminderPreference = otpPage.getByRole('checkbox', {
        name: 'Show upcoming interview reminders in CareerScope',
      });
      await otpReminderPreference.waitFor();
      assert.equal(await otpReminderPreference.isChecked(), true);
      const otpPreferenceSaved = otpPage.waitForResponse(
        (response) =>
          response.url().endsWith('/api/notifications/preferences') &&
          response.request().method() === 'PUT',
      );
      await otpReminderPreference.evaluate((element: HTMLInputElement) => element.click());
      assert.equal((await otpPreferenceSaved).status(), 200);
      await otpPage.getByRole('status').getByText('Notification preference saved.').waitFor();
      assert.equal(await otpReminderPreference.isChecked(), false);
      assert.equal(otpInterviewRemindersEnabled, false);
      loseNextPreferenceResponse = true;
      failNextPreferenceRead = true;
      await otpReminderPreference.evaluate((element: HTMLInputElement) => element.click());
      await otpPage
        .getByRole('alert')
        .getByText('The saved value is not confirmed. Reload it before making another change.', {
          exact: true,
        })
        .waitFor();
      assert.equal(await otpReminderPreference.count(), 0);
      // Scope to this alert by its exact title and message: settings can
      // show a second Retry (e.g. Active sessions) at the same time, and an
      // unscoped locator fails Playwright strict mode when both render.
      // Region scoping does not resolve here, so the alert text is the
      // unique anchor (title + unconfirmed message from locale copy).
      const preferenceRetry = otpPage
        .getByRole('alert')
        .filter({ hasText: 'Notification preferences could not be loaded' })
        .filter({
          hasText: 'The saved value is not confirmed. Reload it before making another change.',
        })
        .getByRole('button', { name: 'Retry', exact: true });
      await preferenceRetry.waitFor({ state: 'visible', timeout: 15_000 });
      await clickReResolving(preferenceRetry, 'notification-preference Retry');
      await otpPage
        .getByRole('checkbox', {
          name: 'Show upcoming interview reminders in CareerScope',
        })
        .waitFor();
      assert.equal(
        await otpPage
          .getByRole('checkbox', { name: 'Show upcoming interview reminders in CareerScope' })
          .isChecked(),
        true,
      );
      assert.equal(otpInterviewRemindersEnabled, true);
      await otpPage
        .getByRole('status')
        .filter({ hasText: /^Email verified on / })
        .waitFor();
      await settleOtpRequests('account security route after sign-in');
      otpEmailVerificationTimestamp = null;
      await otpPage.reload();
      await otpPage
        .getByRole('status')
        .filter({ hasText: /^Email verification is not recorded\.$/ })
        .waitFor();
      await settleOtpRequests('legacy account without recorded email verification');
      // Email-channel controls must be disabled until the account email is
      // verified: email delivery only goes to a verified address.
      for (const label of [
        'Interview reminders — Email',
        'Job-match alerts — Email',
        'Application reminders — Email',
      ]) {
        const emailControl = otpPage.getByRole('checkbox', { name: label });
        await emailControl.waitFor();
        assert.equal(
          await emailControl.isDisabled(),
          true,
          `settings notification control "${label}" should be disabled for an unverified email account`,
        );
      }
      otpEmailVerificationTimestamp = '2026-10-20T12:00:00.000Z';
      await otpPage.reload();
      await otpPage
        .getByRole('status')
        .filter({ hasText: /^Email verified on / })
        .waitFor();
      await settleOtpRequests('account security restored verification status');
      assert.equal(
        await otpPage
          .getByRole('checkbox', { name: 'Interview reminders — Email' })
          .isDisabled(),
        false,
        'email notification control should enable once the account email is verified',
      );
      await otpPage.getByLabel('New email address').fill('updated@example.test');
      await otpPage.getByRole('button', { name: 'Send verification codes' }).click();
      await otpPage.getByLabel('Code sent to current email').waitFor();
      await otpPage.getByLabel('Code sent to current email').fill('111111');
      await otpPage.getByRole('button', { name: 'Verify current email' }).click();
      await otpPage.getByText('Current address verified. Now verify the new address.').waitFor();
      await otpPage.getByLabel('Code sent to new email').fill('222222');
      await otpPage.getByRole('button', { name: 'Verify new email' }).click();
      await otpPage
        .getByText('Email address updated. The previous address received a verification notice.')
        .waitFor();
      await otpPage.getByText('Current email: updated@example.test', { exact: true }).waitFor();
      assert.equal(emailChangeRequestCount, 1);
      assert.deepEqual(emailChangeVerifications, ['current', 'new']);
      for (const width of responsiveWidthsEndingAt(1440)) {
        await otpPage.setViewportSize({ width, height: 900 });
        assert.equal(
          await otpPage.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} email-change form overflows horizontally at ${width}px`,
        );
      }
      await accessible(otpPage, engine, 'dual-address email-change workflow', 'Settings');
      await settleOtpRequests('email-change workflow');
      assert.deepEqual(otpPageErrors, [], `${engine} email OTP UI produced browser errors`);
      assert.deepEqual(
        otpConsoleErrors.filter((error) => !expectedOtpFixtureConsoleErrors.has(error)),
        [],
        `${engine} email OTP UI produced unexpected console errors`,
      );
      assert.deepEqual(
        await unhandledRejections(otpPage),
        [],
        `${engine} email OTP UI produced an unhandled promise rejection`,
      );
      await otpPage.close();

      const signupPage = await browser.newPage();
      await installUnhandledRejectionGuard(signupPage);
      let signupAuthenticated = false;
      let signupRequestCount = 0;
      let signupVerificationCount = 0;
      let signupRequestBody: Record<string, unknown> | undefined;
      let signupVerificationBody: Record<string, unknown> | undefined;
      let recoveryRequestCount = 0;
      let recoveryVerificationCount = 0;
      let recoveryRequestBody: Record<string, unknown> | undefined;
      let recoveryVerificationBody: Record<string, unknown> | undefined;
      await signupPage.route('**/api/**', (route) =>
        route.fulfill({
          status: 404,
          contentType: 'application/json',
          body: '{"code":"NOT_FOUND","message":"Not found","requestId":"00000000-0000-4000-8000-000000000000"}',
        }),
      );
      await signupPage.route('**/api/profile/photo**', (route) => route.fulfill({ status: 204 }));
      await signupPage.route('**/api/account/recovery-email', (route) =>
        route.fulfill({
          contentType: 'application/json',
          json: { configured: false, verifiedAt: null, cooldownEndsAt: null, available: false },
        }),
      );
      await signupPage.route('**/api/account/privacy-requests', (route) =>
        route.fulfill({ contentType: 'application/json', json: { items: [] } }),
      );
      await signupPage.route('**/api/moderation/reports', (route) =>
        route.fulfill({ contentType: 'application/json', json: { items: [] } }),
      );
      await installSettingsAccountFixtures(signupPage);
      await signupPage.route('**/api/session/logout', (route) =>
        route.fulfill({ contentType: 'application/json', json: { authenticated: false } }),
      );
      await signupPage.route('**/api/session', (route) =>
        route.fulfill({
          contentType: 'application/json',
          json: signupAuthenticated
            ? {
                authenticated: true,
                csrf: 'synthetic-signup-csrf',
                email: otpEmail,
                owner: 'b'.repeat(64),
                aiEnabled: false,
              }
            : {
                authenticated: false,
                registrationEnabled: true,
                emailOtpEnabled: true,
                testUsersEnabled: false,
                testAccounts: [],
                legalDocuments: {
                  termsVersion: 'test-terms-1',
                  termsUrl: 'https://careerscope.test/terms',
                  privacyVersion: 'test-privacy-1',
                  privacyUrl: 'https://careerscope.test/privacy',
                },
              },
        }),
      );
      await signupPage.route('**/api/recovery/request', (route) => {
        recoveryRequestCount += 1;
        recoveryRequestBody = route.request().postDataJSON() as Record<string, unknown>;
        return route.fulfill({
          status: 202,
          contentType: 'application/json',
          json: { message: 'If recovery is available for this account, check its recovery address for a code.' },
        });
      });
      await signupPage.route('**/api/recovery/verify', (route) => {
        recoveryVerificationCount += 1;
        recoveryVerificationBody = route.request().postDataJSON() as Record<string, unknown>;
        if (recoveryVerificationBody.code !== '654321')
          return route.fulfill({
            status: 401,
            contentType: 'application/json',
            json: { error: 'Invalid or expired recovery code', requestId: randomUUID() },
          });
        signupAuthenticated = true;
        return route.fulfill({ contentType: 'application/json', json: { authenticated: true } });
      });
      await signupPage.route('**/api/otp/request', (route) => {
        signupRequestCount += 1;
        signupRequestBody = route.request().postDataJSON() as Record<string, unknown>;
        return route.fulfill({
          status: 202,
          contentType: 'application/json',
          json: {
            message: 'If the request can be completed, check your inbox for a verification code.',
            expiresInSeconds: 300,
            resendAfterSeconds: 60,
          },
        });
      });
      await signupPage.route('**/api/otp/verify', (route) => {
        signupVerificationCount += 1;
        signupVerificationBody = route.request().postDataJSON() as Record<string, unknown>;
        signupAuthenticated = true;
        return route.fulfill({ contentType: 'application/json', json: { authenticated: true } });
      });
      await signupPage.goto(`${origin}/sign-in`);
      await signupPage.getByRole('heading', { level: 1, name: 'Sign in to CareerScope' }).waitFor();
      await signupPage.getByRole('button', { name: 'Can’t access your email?', exact: true }).click();
      await signupPage.getByRole('heading', { level: 2, name: 'Recover access' }).waitFor();
      await accessible(signupPage, engine, 'recovery sign-in request form', 'Sign in to CareerScope');
      for (const width of responsiveWidthsEndingAt(1440)) {
        await signupPage.setViewportSize({ width, height: 900 });
        assert.equal(
          await signupPage.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} recovery sign-in form overflows at ${width}px`,
        );
      }
      await signupPage.getByRole('button', { name: 'Back to sign in', exact: true }).click();
      await signupPage.getByRole('button', { name: 'Can’t access your email?', exact: true }).waitFor();
      await signupPage.getByRole('button', { name: 'Can’t access your email?', exact: true }).click();
      const recoveryEmail = `recovery-${engine}@example.test`;
      await signupPage.getByLabel('Recovery email address').fill(recoveryEmail);
      await signupPage.getByRole('button', { name: 'Send recovery code', exact: true }).click();
      await signupPage
        .getByRole('status')
        .getByText('If recovery is available for this account, check its recovery address for a code.')
        .waitFor();
      assert.equal(recoveryRequestCount, 1);
      assert.deepEqual(recoveryRequestBody, { email: recoveryEmail, locale: 'en' });
      // In-place resend waits out the 60-second cooldown, and a
      // different address can be entered without leaving the form.
      const resendButton = signupPage.getByRole('button', { name: /Resend code in \d+s/ });
      await resendButton.waitFor();
      assert.equal(await resendButton.isDisabled(), true);
      await signupPage.getByRole('button', { name: 'Use a different email', exact: true }).click();
      assert.equal(await signupPage.getByLabel('Recovery email address').inputValue(), recoveryEmail);
      await signupPage.getByRole('button', { name: 'Send recovery code', exact: true }).click();
      await signupPage.getByLabel('Six-digit code').waitFor();
      assert.equal(recoveryRequestCount, 2);
      await signupPage.getByLabel('Six-digit code').fill('000000');
      await signupPage.getByRole('button', { name: 'Sign in with recovery code' }).click();
      await signupPage
        .getByRole('alert')
        .filter({ hasText: 'The code is invalid or expired. Request a new code and try again.' })
        .waitFor();
      assert.equal(await signupPage.getByLabel('Six-digit code').inputValue(), '');
      await signupPage.getByLabel('Six-digit code').fill('654321');
      await signupPage.getByRole('button', { name: 'Sign in with recovery code' }).click();
      await signupPage.waitForURL((url) => url.pathname === '/dashboard');
      assert.equal(recoveryVerificationCount, 2);
      assert.deepEqual(recoveryVerificationBody, { email: recoveryEmail, code: '654321' });
      assert.deepEqual(await unhandledRejections(signupPage), [], `${engine} recovery UI produced an unhandled promise rejection`);
      signupAuthenticated = false;
      await signupPage.goto(`${origin}/sign-in`);
      await signupPage.getByRole('button', { name: 'Create an account', exact: true }).click();
      await accessible(
        signupPage,
        engine,
        'signup acceptance form',
        'Create your CareerScope account',
      );
      const signupEmail = `signup-${engine}@example.test`;
      await signupPage.getByLabel('Email address').fill(signupEmail);
      await signupPage.getByLabel('Date of birth').fill('1990-01-01');
      await signupPage.getByText(/We use this only to check age eligibility/).waitFor();
      await signupPage.getByRole('button', { name: 'Send verification code', exact: true }).click();
      assert.equal(
        signupRequestCount,
        0,
        'signup cannot request a code without required acceptance',
      );
      await checkReResolving(
        signupPage.getByLabel(/I accept the Terms of Service/),
        'terms acceptance',
      );
      await checkReResolving(
        signupPage.getByLabel(/I acknowledge the Privacy Notice/),
        'privacy acknowledgement',
      );
      assert.equal(
        await signupPage.getByLabel(/optional CareerScope product updates/).isChecked(),
        false,
      );
      for (const [locale, label] of [
        ['te', 'నేను గోప్యతా నోటీసు (test-privacy-1) ను గుర్తిస్తున్నాను'],
        ['hi', 'मैं गोपनीयता सूचना (test-privacy-1) की प्राप्ति की पुष्टि करता/करती हूँ'],
        ['en', 'I acknowledge the Privacy Notice (test-privacy-1)'],
      ] as const) {
        await signupPage.evaluate((value) => {
          const key = 'careerscope:interface-language';
          localStorage.setItem(key, value);
          window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
        }, locale);
        assert.equal(
          await signupPage.getByLabel(label).isChecked(),
          true,
          `${engine} ${locale} privacy acknowledgement label should describe the notice without implying acceptance`,
        );
      }
      for (const width of responsiveWidthsEndingAt(1440)) {
        await signupPage.setViewportSize({ width, height: 900 });
        assert.equal(
          await signupPage.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} signup acceptance form overflows at ${width}px`,
        );
      }
      await signupPage.getByRole('button', { name: 'Send verification code', exact: true }).click();
      await signupPage.getByLabel('Six-digit verification code').waitFor();
      assert.deepEqual(signupRequestBody, {
        email: signupEmail,
        intent: 'sign-up',
        locale: 'en',
        termsAccepted: true,
        privacyAcknowledged: true,
        marketingOptIn: false,
        dateOfBirth: '1990-01-01',
      });
      assert.equal(
        await signupPage
          .evaluate(() =>
            [...Object.values(localStorage), ...Object.values(sessionStorage)].join('\n'),
          )
          .then((stored) => stored.includes('1990-01-01')),
        false,
        'age input is not persisted in browser storage',
      );
      await signupPage.getByLabel('Six-digit verification code').fill('123456');
      await signupPage
        .getByRole('button', { name: 'Verify and create account', exact: true })
        .click();
      await signupPage.waitForURL((url) => url.pathname === '/dashboard');
      assert.equal(signupVerificationCount, 1);
      assert.deepEqual(signupVerificationBody, {
        email: signupEmail,
        code: '123456',
        intent: 'sign-up',
      });
      assert.equal(
        Object.hasOwn(signupVerificationBody, 'dateOfBirth'),
        false,
        'the birth date is not sent to OTP verification',
      );
      assert.deepEqual(
        await unhandledRejections(signupPage),
        [],
        `${engine} signup UI produced an unhandled promise rejection`,
      );
      await signupPage.close();
      }

      // Error/failure journey (20.12): a failed session read offers a working
      // retry, a failed code request keeps the typed email and recovers on
      // retry, and an unknown route lands on the not-found page — never a
      // blank screen or a dead end.
      {
        const errorPage = await browser.newPage();
        await installUnhandledRejectionGuard(errorPage);
        // The session query retries once, so fail both attempts; the Retry
        // button's refetch is the first request allowed to succeed.
        let sessionFailuresLeft = 2;
        await errorPage.route('**/api/session', (route) => {
          if (sessionFailuresLeft > 0) {
            sessionFailuresLeft -= 1;
            return route.fulfill({
              status: 503,
              contentType: 'application/json',
              json: { error: 'Service unavailable', requestId: randomUUID() },
            });
          }
          return route.fulfill({
            contentType: 'application/json',
            json: {
              authenticated: false,
              registrationEnabled: false,
              emailOtpEnabled: true,
              testUsersEnabled: false,
              testAccounts: [],
            },
          });
        });
        let otpFailuresLeft = 1;
        await errorPage.route('**/api/otp/request', (route) => {
          if (otpFailuresLeft > 0) {
            otpFailuresLeft -= 1;
            return route.fulfill({
              status: 503,
              contentType: 'application/json',
              json: { error: 'Service unavailable', requestId: randomUUID() },
            });
          }
          return route.fulfill({
            status: 202,
            contentType: 'application/json',
            json: {
              message: 'If the request can be completed, check your inbox for a verification code.',
              expiresInSeconds: 300,
              resendAfterSeconds: 60,
            },
          });
        });
        await errorPage.goto(`${origin}/sign-in`);
        await errorPage.getByRole('heading', { level: 1, name: 'Workspace unavailable' }).waitFor();
        await errorPage.getByRole('alert').filter({ hasText: 'local service' }).waitFor();
        await errorPage.getByRole('button', { name: 'Retry', exact: true }).click();
        await errorPage
          .getByRole('heading', { level: 1, name: 'Sign in to CareerScope' })
          .waitFor();
        await errorPage.getByLabel('Email address').fill('error-journey@example.test');
        await errorPage.getByRole('button', { name: 'Send verification code' }).click();
        // Scope by text: Next's route announcer is also role="alert" in
        // Firefox, so an unscoped locator is a strict-mode violation there.
        await errorPage
          .getByRole('alert')
          .filter({ hasText: 'Sign-in is temporarily unavailable' })
          .waitFor();
        assert.equal(
          await errorPage.getByLabel('Email address').inputValue(),
          'error-journey@example.test',
          'a failed code request keeps the typed email for retry',
        );
        await errorPage.getByRole('button', { name: 'Send verification code' }).click();
        await errorPage.getByLabel('Six-digit verification code').waitFor();
        await errorPage.goto(`${origin}/no-such-route-error-journey`);
        await errorPage.getByRole('heading', { level: 1, name: 'Page not found' }).waitFor();
        await errorPage.getByRole('link', { name: 'Go to dashboard' }).waitFor();
        for (const width of responsiveWidthsEndingAt(1440)) {
          await errorPage.setViewportSize({ width, height: 900 });
          assert.equal(
            await errorPage.evaluate(() => document.documentElement.scrollWidth > innerWidth),
            false,
            `${engine} error journey overflows horizontally at ${width}px`,
          );
        }
        assert.deepEqual(
          await unhandledRejections(errorPage),
          [],
          `${engine} error journey produced an unhandled promise rejection`,
        );
        await errorPage.close();
      }

      // Every-route working-flow journey: with the network boundary mocked
      // (authenticated session, every other read an explicit 404), each
      // signed-in route — including the direct-only invitations, recruiter
      // and referrals routes that have no navigation entry while flagged
      // off — renders its own heading with no horizontal overflow at
      // mobile, tablet and desktop widths, and the sidebar links navigate.
      // The public routes render signed out, registration stays closed (no
      // create-account control), and a published-guide URL with a missing
      // or unknown slug shows the not-available state, never a loading
      // state that never ends.
      {
        const routePage = await browser.newPage();
        await installUnhandledRejectionGuard(routePage);
        await routePage.route('**/api/**', (route) =>
          route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: '{"code":"NOT_FOUND","message":"Not found","requestId":"00000000-0000-4000-8000-000000000000"}',
          }),
        );
        await routePage.route('**/api/profile/photo**', (route) => route.fulfill({ status: 204 }));
        await routePage.route('**/api/profile/accessibility', (route) =>
          route.fulfill({ contentType: 'application/json', json: { reducedMotion: false } }),
        );
        await installSettingsAccountFixtures(routePage);
        let routeAuthenticated = true;
        await routePage.route('**/api/session', (route) =>
          route.fulfill({
            contentType: 'application/json',
            json: routeAuthenticated
              ? {
                  authenticated: true,
                  csrf: 'synthetic-csrf-token',
                  email: `routes-${engine}@example.test`,
                  emailVerifiedAt: '2026-10-20T12:00:00.000Z',
                  owner: 'b'.repeat(64),
                  aiEnabled: false,
                  emailOtpEnabled: true,
                }
              : {
                  authenticated: false,
                  registrationEnabled: false,
                  emailOtpEnabled: true,
                  testUsersEnabled: false,
                  testAccounts: [],
                },
          }),
        );
        const assertRouteRenders = async (path: string, width: number) => {
          await routePage.setViewportSize({ width, height: 900 });
          await routePage.goto(`${origin}${path}`);
          await routePage.waitForFunction(
            () => (document.querySelector('h1')?.textContent?.trim().length ?? 0) > 0,
            undefined,
            { timeout: 30_000 },
          );
          assert.equal(
            new URL(routePage.url()).pathname,
            path.split('?')[0],
            `${engine} ${path} at ${width}px should stay on its route`,
          );
          assert.equal(
            await routePage.evaluate(() => document.documentElement.scrollWidth > innerWidth),
            false,
            `${engine} ${path} overflows horizontally at ${width}px`,
          );
        };
        const appRoutes = [
          '/dashboard',
          '/jobs',
          '/applications',
          '/saved',
          '/resume',
          '/skills',
          '/insights',
          '/ai-assistant',
          '/matching',
          '/preparation',
          '/career-resources',
          '/settings',
          '/admin',
          '/invitations',
          '/recruiter',
          '/referrals',
        ];
        for (const width of [390, 768, 1440]) {
          for (const path of appRoutes) await assertRouteRenders(path, width);
        }
        // Sidebar navigation is a click, not just a URL: follow three links
        // from the dashboard at desktop width.
        await routePage.setViewportSize({ width: 1440, height: 900 });
        await routePage.goto(`${origin}/dashboard`);
        for (const [label, path] of [
          ['Jobs', '/jobs'],
          ['Resume', '/resume'],
          ['Settings', '/settings'],
        ] as const) {
          await routePage.getByRole('link', { name: label, exact: true }).first().click();
          await routePage.waitForURL(`${origin}${path}`);
        }
        routeAuthenticated = false;
        for (const width of [390, 768, 1440]) {
          for (const path of [
            '/',
            '/features',
            '/how-it-works',
            '/about',
            '/resources',
            '/contact',
            '/grievance',
          ]) {
            await assertRouteRenders(path, width);
          }
        }
        await routePage.goto(`${origin}/resources/guide`);
        await routePage.getByText('This guide is not available.').waitFor();
        await routePage.goto(`${origin}/resources/guide?slug=no-such-guide`);
        await routePage.getByText('This guide is not available.').waitFor();
        // Registration is closed: the sign-in screen offers no way to
        // create an account while the flag is off.
        await routePage.goto(`${origin}/sign-in`);
        await routePage
          .getByRole('heading', { level: 1, name: 'Sign in to CareerScope' })
          .waitFor();
        assert.equal(
          await routePage.getByRole('button', { name: 'Create an account' }).count(),
          0,
          `${engine} sign-in must not offer account creation while registration is closed`,
        );
        assert.deepEqual(
          await unhandledRejections(routePage),
          [],
          `${engine} every-route journey produced an unhandled promise rejection`,
        );
        await routePage.close();
      }

      // Signed-in error journey (20.12): with the network boundary mocked,
      // a dashboard whose owner-data reads fail keeps its shell and heading
      // and names what could not load with a working Retry; once reads
      // succeed the error clears into the honest empty state; the same
      // named failure and recovery hold for 429 rate-limited reads and
      // for a dropped connection. A session
      // that expires mid-journey (401 on refresh) leaves the private shell
      // for the sign-in screen instead of stranding the owner on a retry
      // that can only fail again.
      {
        const failurePage = await browser.newPage();
        await installUnhandledRejectionGuard(failurePage);
        let dataMode: 'fail' | 'empty' | 'expired' | 'rateLimited' | 'offline' = 'fail';
        const emptyReads: Record<string, unknown> = {
          '/api/profile': { revision: 0, profile: null, updatedAt: null },
          '/api/resumes': { enabled: true, items: [] },
          '/api/searches': { items: [] },
          '/api/leads': { items: [], nextCursor: null },
          '/api/notifications': { items: [], unreadCount: 0 },
          '/api/pipeline': { stages: [], stalledActive: 0 },
          '/api/offers': { items: [] },
          '/api/profile/accessibility': { reducedMotion: false },
        };
        await failurePage.route('**/api/**', (route) => {
          const { pathname } = new URL(route.request().url());
          if (pathname === '/api/session') {
            return route.fulfill({
              contentType: 'application/json',
              json:
                dataMode === 'expired'
                  ? {
                      authenticated: false,
                      registrationEnabled: false,
                      emailOtpEnabled: true,
                      testUsersEnabled: false,
                      testAccounts: [],
                    }
                  : {
                      authenticated: true,
                      csrf: 'synthetic-csrf-token',
                      email: `failure-${engine}@example.test`,
                      emailVerifiedAt: '2026-10-20T12:00:00.000Z',
                      owner: 'c'.repeat(64),
                      aiEnabled: false,
                      emailOtpEnabled: true,
                    },
            });
          }
          if (pathname === '/api/profile/photo') return route.fulfill({ status: 204 });
          if (dataMode === 'expired') {
            return route.fulfill({
              status: 401,
              contentType: 'application/json',
              json: { error: 'unauthenticated', requestId: randomUUID() },
            });
          }
          if (
            (dataMode === 'fail' || dataMode === 'rateLimited' || dataMode === 'offline') &&
            pathname in emptyReads &&
            pathname !== '/api/notifications'
          ) {
            if (dataMode === 'offline') return route.abort('internetdisconnected');
            return route.fulfill({
              status: dataMode === 'rateLimited' ? 429 : 503,
              contentType: 'application/json',
              headers: dataMode === 'rateLimited' ? { 'retry-after': '1' } : {},
              json: {
                error: dataMode === 'rateLimited' ? 'Too many requests' : 'Service unavailable',
                requestId: randomUUID(),
              },
            });
          }
          const fixture = emptyReads[pathname];
          return route.fulfill({
            status: fixture ? 200 : 404,
            contentType: 'application/json',
            body: JSON.stringify(
              fixture ?? {
                code: 'NOT_FOUND',
                message: 'Not found',
                requestId: '00000000-0000-4000-8000-000000000000',
              },
            ),
          });
        });
        await failurePage.goto(`${origin}/dashboard`);
        await failurePage.waitForFunction(
          () => (document.querySelector('h1')?.textContent?.trim().length ?? 0) > 0,
          undefined,
          { timeout: 30_000 },
        );
        // The shell survives the outage and the activity panel names the
        // failure instead of rendering a blank or a false empty state.
        await failurePage.getByText('Could not load your recent activity.').waitFor();
        assert.equal(
          await failurePage.getByText('No activity yet.').count(),
          0,
          `${engine} failed dashboard reads must not render as an empty state`,
        );
        dataMode = 'empty';
        await clickReResolving(
          failurePage
            .locator('section')
            .filter({ hasText: 'Could not load your recent activity.' })
            .getByRole('button', { name: 'Retry', exact: true }),
          `${engine} dashboard activity retry`,
        );
        await failurePage.getByText('No activity yet.').waitFor();
        assert.equal(
          await failurePage.getByText('Could not load your recent activity.').count(),
          0,
          `${engine} recovered dashboard reads must clear the error state`,
        );
        // Rate-limited reads (429) and a dropped connection (offline)
        // must land in the same named failure state — never a false
        // empty state — and Retry must recover once reads succeed again.
        for (const mode of ['rateLimited', 'offline'] as const) {
          dataMode = mode;
          await failurePage.goto(`${origin}/dashboard`);
          await failurePage.getByText('Could not load your recent activity.').waitFor();
          assert.equal(
            await failurePage.getByText('No activity yet.').count(),
            0,
            `${engine} ${mode} dashboard reads must not render as an empty state`,
          );
          dataMode = 'empty';
          await clickReResolving(
            failurePage
              .locator('section')
              .filter({ hasText: 'Could not load your recent activity.' })
              .getByRole('button', { name: 'Retry', exact: true }),
            `${engine} dashboard activity retry after ${mode}`,
          );
          await failurePage.getByText('No activity yet.').waitFor();
          assert.equal(
            await failurePage.getByText('Could not load your recent activity.').count(),
            0,
            `${engine} recovered ${mode} dashboard reads must clear the error state`,
          );
        }
        // Session expiry mid-journey: reload once with reads succeeding so
        // every panel has loaded and Refresh exists, then expire the
        // session — the next refresh reads 401 and the owner lands on
        // sign-in, never stranded in the private shell.
        await failurePage.goto(`${origin}/dashboard`);
        await failurePage.getByText('No activity yet.').waitFor();
        dataMode = 'expired';
        await clickReResolving(
          failurePage.getByRole('button', { name: 'Refresh', exact: true }),
          `${engine} dashboard refresh after session expiry`,
        );
        await failurePage
          .getByRole('heading', { level: 1, name: 'Sign in to CareerScope' })
          .waitFor();
        assert.equal(
          await failurePage.getByText('No activity yet.').count(),
          0,
          `${engine} expired session must not keep private dashboard content mounted`,
        );
        assert.deepEqual(
          await unhandledRejections(failurePage),
          [],
          `${engine} signed-in error journey produced an unhandled promise rejection`,
        );
        await failurePage.close();
      }

      // Signed-in mutation-failure journey (20.12): marking a notification
      // as read against a failing API must name the failure, keep the item
      // unread (never a false success), and recover on retry once the API
      // accepts the mutation.
      {
        const mutationPage = await browser.newPage();
        await installUnhandledRejectionGuard(mutationPage);
        let mutationFails = true;
        let notificationRead = false;
        const emptyReads: Record<string, unknown> = {
          '/api/profile': { revision: 0, profile: null, updatedAt: null },
          '/api/resumes': { enabled: true, items: [] },
          '/api/searches': { items: [] },
          '/api/leads': { items: [], nextCursor: null },
          '/api/pipeline': { stages: [], stalledActive: 0 },
          '/api/offers': { items: [] },
          '/api/profile/accessibility': { reducedMotion: false },
        };
        await mutationPage.route('**/api/**', (route) => {
          const { pathname } = new URL(route.request().url());
          if (pathname === '/api/session') {
            return route.fulfill({
              contentType: 'application/json',
              json: {
                authenticated: true,
                csrf: 'synthetic-csrf-token',
                email: `mutation-${engine}@example.test`,
                emailVerifiedAt: '2026-10-20T12:00:00.000Z',
                owner: 'd'.repeat(64),
                aiEnabled: false,
                emailOtpEnabled: true,
              },
            });
          }
          if (pathname === '/api/profile/photo') return route.fulfill({ status: 204 });
          if (pathname === '/api/notifications') {
            return route.fulfill({
              contentType: 'application/json',
              json: {
                items: [
                  {
                    id: 'mutation-notification',
                    kind: 'security',
                    template: 'security',
                    locale: 'en',
                    payload: {},
                    roundId: null,
                    leadId: null,
                    createdAt: '2026-10-20T12:00:00.000Z',
                    readAt: notificationRead ? '2026-10-20T12:05:00.000Z' : null,
                  },
                ],
                unreadCount: notificationRead ? 0 : 1,
              },
            });
          }
          if (pathname === '/api/notifications/mutation-notification/read') {
            if (mutationFails) {
              return route.fulfill({
                status: 503,
                contentType: 'application/json',
                json: { error: 'Service unavailable', requestId: randomUUID() },
              });
            }
            notificationRead = true;
            return route.fulfill({
              contentType: 'application/json',
              json: { ok: true },
            });
          }
          const fixture = emptyReads[pathname];
          return route.fulfill({
            status: fixture ? 200 : 404,
            contentType: 'application/json',
            body: JSON.stringify(
              fixture ?? {
                code: 'NOT_FOUND',
                message: 'Not found',
                requestId: '00000000-0000-4000-8000-000000000000',
              },
            ),
          });
        });
        await mutationPage.goto(`${origin}/dashboard`);
        await mutationPage.locator('summary[aria-label="Notifications, 1 unread"]').waitFor();
        await clickReResolving(
          mutationPage.locator('summary[aria-label="Notifications, 1 unread"]'),
          `${engine} notifications panel open`,
        );
        await mutationPage.getByText('There is an update to your account security.').waitFor();
        await clickReResolving(
          mutationPage.getByRole('button', { name: 'Mark as read', exact: true }),
          `${engine} mark notification as read against failing API`,
        );
        // The failure is named and the item stays unread: no false success.
        await mutationPage.getByText('Please try again.').waitFor();
        assert.equal(
          await mutationPage.getByRole('button', { name: 'Mark as read', exact: true }).count(),
          1,
          `${engine} failed mark-as-read must keep the notification unread`,
        );
        mutationFails = false;
        await clickReResolving(
          mutationPage.getByRole('button', { name: 'Mark as read', exact: true }),
          `${engine} mark notification as read retry`,
        );
        await mutationPage.waitForFunction(
          () =>
            !Array.from(document.querySelectorAll('button')).some(
              (button) => button.textContent?.trim() === 'Mark as read',
            ),
          undefined,
          { timeout: 30_000 },
        );
        assert.equal(
          await mutationPage.getByText('Please try again.').count(),
          0,
          `${engine} recovered mark-as-read must clear the failure notice`,
        );
        assert.deepEqual(
          await unhandledRejections(mutationPage),
          [],
          `${engine} signed-in mutation journey produced an unhandled promise rejection`,
        );
        await mutationPage.close();
      }

      const page = await browser.newPage();
      if (notificationLifecycleOnly) await observeNotificationPage(page, origin);
      await installUnhandledRejectionGuard(page);
      const browserLifecycleAudit = new Map<
        string,
        { route: string; events: string[]; cdpEvents: string[]; cdpRequestIds: string[] }
      >();
      const browserLifecycleAuditByRequest = new WeakMap<import('playwright').Request, string>();
      const cdp = engine === 'chromium' ? await page.context().newCDPSession(page) : undefined;
      const cdpRequestIds = new Map<string, string>();
      const cdpTargetRequests = new Set<string>();
      const maxCdpLifecycleRecords = 128;
      let cdpLifecycleOverflow = 0;
      const cdpFingerprintKey = randomBytes(32);
      const cdpRequestDetails = new Map<
        string,
        {
          method: string;
          path: string;
          fingerprint: string;
          initiatorType: string;
          events: string[];
          active: boolean;
        }
      >();
      const cdpEventsPendingCorrelation = new Map<string, string[]>();
      const cdpExtraInfoPendingRequest = new Map<string, string>();
      const correlationIdFromHeaders = (headers: Record<string, string>) =>
        Object.entries(headers).find(
          ([key]) => key.toLowerCase() === 'x-careerscope-ui-lifecycle-id',
        )?.[1];
      const safeRequestFingerprint = (method: string, url: string) =>
        createHmac('sha256', cdpFingerprintKey)
          .update(`${method}\n${url}`)
          .digest('hex')
          .slice(0, 16);
      const flushCdpEvents = (requestId: string, auditId: string) => {
        const pending = cdpEventsPendingCorrelation.get(requestId) ?? [];
        browserLifecycleAudit.get(auditId)?.cdpEvents.push(...pending);
        cdpEventsPendingCorrelation.delete(requestId);
      };
      const recordCdpEvent = (requestId: string, event: string) => {
        const auditId = cdpRequestIds.get(requestId);
        const audit = auditId ? browserLifecycleAudit.get(auditId) : undefined;
        if (audit) audit.cdpEvents.push(event);
        else if (cdpTargetRequests.has(requestId)) {
          const pending = cdpEventsPendingCorrelation.get(requestId) ?? [];
          pending.push(event);
          cdpEventsPendingCorrelation.set(requestId, pending);
        }
      };
      const recordCdpCorrelation = (requestId: string, headers: Record<string, unknown>) => {
        const id = Object.entries(headers).find(
          ([key, value]) =>
            key.toLowerCase() === 'x-careerscope-ui-lifecycle-id' && typeof value === 'string',
        )?.[1];
        if (typeof id !== 'string' || !browserLifecycleAudit.has(id)) return;
        cdpRequestIds.set(requestId, id);
        const audit = browserLifecycleAudit.get(id);
        if (audit && !audit.cdpRequestIds.includes(requestId)) audit.cdpRequestIds.push(requestId);
        flushCdpEvents(requestId, id);
      };
      if (cdp) {
        await cdp.send('Network.enable');
        cdp.on('Network.requestWillBeSent', (event) => {
          recordCdpCorrelation(event.requestId, event.request.headers);
          const path = new URL(event.request.url).pathname;
          if (
            path === '/api/profile/accessibility' ||
            path === '/api/notifications' ||
            ['/dashboard', '/jobs', '/applications', '/saved'].includes(path)
          ) {
            if (
              !cdpRequestDetails.has(event.requestId) &&
              cdpRequestDetails.size >= maxCdpLifecycleRecords
            ) {
              const terminalId = [...cdpRequestDetails].find(([, value]) => !value.active)?.[0];
              if (terminalId) {
                cdpRequestDetails.delete(terminalId);
                cdpRequestIds.delete(terminalId);
              } else {
                cdpLifecycleOverflow += 1;
                cdpExtraInfoPendingRequest.delete(event.requestId);
                cdpRequestIds.delete(event.requestId);
                return;
              }
            }
            cdpTargetRequests.add(event.requestId);
            const existing = cdpRequestDetails.get(event.requestId);
            const details = existing ?? {
              method: event.request.method,
              path,
              fingerprint: safeRequestFingerprint(event.request.method, event.request.url),
              initiatorType: event.initiator.type,
              events: [],
              active: true,
            };
            if (event.redirectResponse)
              details.events.push(`redirect-${event.redirectResponse.status}-to-${path}`);
            details.method = event.request.method;
            details.path = path;
            details.initiatorType = event.initiator.type;
            details.fingerprint = safeRequestFingerprint(event.request.method, event.request.url);
            details.active = true;
            details.events.push('request-started');
            cdpRequestDetails.set(event.requestId, details);
            recordCdpEvent(event.requestId, 'request-started');
            const auditId = cdpExtraInfoPendingRequest.get(event.requestId);
            if (auditId) {
              cdpRequestIds.set(event.requestId, auditId);
              flushCdpEvents(event.requestId, auditId);
              cdpExtraInfoPendingRequest.delete(event.requestId);
            }
          }
        });
        cdp.on('Network.requestWillBeSentExtraInfo', (event) => {
          const headers = event.headers as Record<string, string>;
          const id = correlationIdFromHeaders(headers);
          if (typeof id !== 'string') return;
          if (!cdpTargetRequests.has(event.requestId)) {
            cdpExtraInfoPendingRequest.set(event.requestId, id);
            return;
          }
          cdpRequestIds.set(event.requestId, id);
          flushCdpEvents(event.requestId, id);
        });
        cdp.on('Network.responseReceived', (event) => {
          if (cdpTargetRequests.has(event.requestId)) {
            const details = cdpRequestDetails.get(event.requestId);
            if (details) details.events.push(`response-${event.response.status}`);
            recordCdpEvent(event.requestId, `response-${event.response.status}`);
          }
        });
        cdp.on('Network.loadingFinished', (event) => {
          if (cdpTargetRequests.has(event.requestId)) {
            const details = cdpRequestDetails.get(event.requestId);
            if (details) {
              details.active = false;
              details.events.push('loading-finished');
            }
            recordCdpEvent(event.requestId, 'loading-finished');
            cdpTargetRequests.delete(event.requestId);
            cdpEventsPendingCorrelation.delete(event.requestId);
            cdpExtraInfoPendingRequest.delete(event.requestId);
          }
        });
        cdp.on('Network.loadingFailed', (event) => {
          if (cdpTargetRequests.has(event.requestId)) {
            const details = cdpRequestDetails.get(event.requestId);
            if (details) {
              details.active = false;
              details.events.push(`loading-failed-${event.errorText}`);
            }
            recordCdpEvent(event.requestId, `loading-failed-${event.errorText}`);
            cdpTargetRequests.delete(event.requestId);
            cdpEventsPendingCorrelation.delete(event.requestId);
            cdpExtraInfoPendingRequest.delete(event.requestId);
          }
        });
      }
      // Keep request settlement observational: routing every GET through
      // Playwright and adding a diagnostic header changes the network path
      // under test. Chromium previously showed a request that Fastify had
      // completed but that neither Playwright nor CDP saw finish. Leave the
      // request untouched here; Playwright and CDP below still fail strictly
      // on any request that remains active at the settlement deadline.
      page.on('request', (request) => {
        const id =
          browserLifecycleAuditByRequest.get(request) ??
          request.headers()['x-careerscope-ui-lifecycle-id'];
        if (notificationLifecycleOnly && id && !browserLifecycleAudit.has(id)) {
          browserLifecycleAudit.set(id, {
            route: '/api/notifications',
            events: [],
            cdpEvents: [],
            cdpRequestIds: [],
          });
          browserLifecycleAuditByRequest.set(request, id);
        }
        if (id) browserLifecycleAudit.get(id)?.events.push('playwright-request');
      });
      page.on('response', (response) => {
        const request = response.request();
        const id =
          browserLifecycleAuditByRequest.get(request) ??
          request.headers()['x-careerscope-ui-lifecycle-id'];
        if (id)
          browserLifecycleAudit.get(id)?.events.push(`playwright-response-${response.status()}`);
      });
      page.on('requestfinished', (request) => {
        const id =
          browserLifecycleAuditByRequest.get(request) ??
          request.headers()['x-careerscope-ui-lifecycle-id'];
        if (id) browserLifecycleAudit.get(id)?.events.push('playwright-finished');
      });
      page.on('requestfailed', (request) => {
        const id =
          browserLifecycleAuditByRequest.get(request) ??
          request.headers()['x-careerscope-ui-lifecycle-id'];
        if (id) browserLifecycleAudit.get(id)?.events.push('playwright-failed');
      });
      let fixtureCredential = password;
      await page.route('**/api/session', async (route) => {
        if (profilePhotoOnly) {
          const response = await route.fetch();
          const body = await response.json();
          if (body.authenticated !== false) {
            await route.fulfill({ response });
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            json: {
              ...body,
              registrationEnabled: false,
              emailOtpEnabled: false,
              testUsersEnabled: true,
              testAccounts: [accountEmail, 'ui@example.test', 'foreign-owner@example.test'].map(
                (email) => ({ email, role: 'candidate' }),
              ),
            },
          });
          return;
        }
        const response = await route.fetch();
        const body = await response.json();
        if (body.authenticated === false) {
          await route.fulfill({
            response,
            json: {
              ...body,
              testUsersEnabled: true,
              testAccounts: [accountEmail, 'ui@example.test', 'foreign-owner@example.test'].map(
                (email) => ({ email, role: 'candidate' }),
              ),
            },
          });
        } else await route.fulfill({ response });
      });
      await page.route('**/api/login', (route) => {
        const { email } = route.request().postDataJSON();
        if (profilePhotoOnly) {
          return route
            .fetch({
              postData: JSON.stringify({ email, password: fixtureCredential }),
            })
            .then((response) => route.fulfill({ response }));
        }
        return route.continue({ postData: JSON.stringify({ email, password: fixtureCredential }) });
      });
      const selectFixtureAccount = async (email: string, credential = password) => {
        fixtureCredential = credential;
        const accountButton = page.getByRole('button').filter({ hasText: email });
        if ((await accountButton.count()) === 0) {
          assert.fail(
            `${engine} test account ${email} is unavailable at ${new URL(page.url()).pathname}; ` +
              `rendered page: ${(await page.locator('body').innerText()).slice(0, 500) || 'empty'}; ` +
              `browser errors: ${errors.slice(-8).join(' | ') || 'none'}; ` +
              `recent requests: ${recentRequestEvents.slice(-8).join(' | ') || 'none'}`,
          );
        }
        await accountButton.first().click();
      };
      const errors: string[] = [];
      let injectedInterviewFailure: { url: string; pending: number } | undefined;
      const warningDiagnostics =
        engine === 'firefox' && process.env.CAREERSCOPE_UI_WARNING_DIAGNOSTICS === '1';
      const observedWarnings: {
        at: number;
        epoch: number;
        category: string;
        locationPath: string | null;
        pagePath: string | null;
        paths: string[];
      }[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') {
          const error = browserConsoleErrorKind(message);
          if (
            injectedInterviewFailure &&
            injectedInterviewFailure.pending > 0 &&
            message.location().url === injectedInterviewFailure.url &&
            error === 'resource HTTP 503 at /api/leads/:id/interviews'
          ) {
            injectedInterviewFailure.pending--;
          } else {
            errors.push(error);
          }
        }
        if (warningDiagnostics && message.type() === 'warning') {
          const paths = browserWarningPaths(message.text(), message.location().url, origin);
          if (paths.length > 0) {
            observedWarnings.push({
              at: Date.now(),
              epoch: routeEpoch,
              category: browserWarningCategory(message.text()),
              locationPath: sameOriginBrowserPath(message.location().url, origin),
              pagePath: sameOriginBrowserPath(page.url(), origin),
              paths,
            });
          }
        }
      });
      page.on('pageerror', (error) => {
        // WebKit can report an in-flight same-host fetch cancelled by a
        // full-document navigation as an access-control page error. The OTP
        // workflow above is kept strict and explicitly waits for its requests;
        // retain only the existing narrow WebKit/loopback diagnostic filter
        // for this older, longer navigation scenario.
        const isWebKitNavigationArtifact =
          engine === 'webkit' &&
          error.message.includes('due to access control checks.') &&
          error.message.includes('/localhost:5280/');
        if (!isWebKitNavigationArtifact) errors.push(error.message);
      });
      page.on('crash', () => errors.push('page crashed'));
      // A full-document navigation (goto/reload) that lands while the current
      // client-side route is still issuing its data fetches strands those
      // fetches, and WebKit reports a fetch started against a document that is
      // being replaced as "Fetch API cannot load <url> due to access control
      // checks" — which Playwright surfaces as a page error. The gate remains
      // strict in every engine, so the test settles requests before document
      // navigation rather than filtering that page error.
      //
      // page.waitForLoadState('networkidle') cannot express this: it resolves
      // immediately once the *current document* has reached that state once,
      // so on a long-lived single-page document it returns without waiting at
      // all (measured returning ~180ms after the last response, 30ms before
      // the reload that then stranded two /api/resumes fetches). The set below
      // tracks in-flight requests directly. EventSource streams (the search
      // progress feed) are excluded because they stay open by design and would
      // never let the page look idle.
      const inflight = new Map<import('playwright').Request, number>();
      let routeEpoch = 0;
      let nextDiagnosticRequestId = 0;
      const diagnosticRequests = new Map<
        import('playwright').Request,
        {
          id: number;
          method: string;
          path: string;
          resourceType: string;
          isNavigation: boolean;
          epoch: number;
          pagePath: string | null;
          events: { kind: string; at: number }[];
        }
      >();
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) routeEpoch += 1;
      });
      const activeRequests = () =>
        [...inflight].filter(
          ([request, epoch]) =>
            !staleSavedRead(request.method(), new URL(request.url()).pathname, epoch, routeEpoch) &&
            !staleSearchRead(
              request.method(),
              new URL(request.url()).pathname,
              epoch,
              routeEpoch,
            ) &&
            !staleEarlierRouteRead(
              request.method(),
              request.resourceType(),
              epoch,
              routeEpoch,
              engine,
              new URL(request.url()).pathname,
              request.headers()['next-router-prefetch'] === '1',
            ),
        );
      const recentRequestEvents: string[] = [];
      const sharedRoutePrefetches: string[] = [];
      const sharedRoutePaths = new Set([
        '/dashboard',
        '/jobs',
        '/applications',
        '/saved',
        '/resume',
        '/skills',
        '/insights',
        '/ai-assistant',
        '/settings',
        '/career-resources',
        '/preparation',
      ]);
      const recordRequestEvent = (request: import('playwright').Request, event: string) => {
        const rawPath = new URL(request.url()).pathname;
        const path = rawPath
          .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '/:id')
          .replace(/\/[0-9a-f]{24,}/gi, '/:id');
        recentRequestEvents.push(`${Date.now()} ${request.method()} ${path} ${event}`);
        if (recentRequestEvents.length > 40) recentRequestEvents.shift();
        const diagnostic = diagnosticRequests.get(request);
        if (diagnostic) diagnostic.events.push({ kind: event, at: Date.now() });
      };
      page.on('request', (request) => {
        const pathname = new URL(request.url()).pathname;
        if (sharedRoutePaths.has(pathname) && request.headers()['next-router-prefetch'] === '1') {
          sharedRoutePrefetches.push(pathname);
        }
        const isSearchEventStream = /^\/api\/searches\/[^/]+\/events$/.test(pathname);
        if (request.resourceType() !== 'eventsource' && !isSearchEventStream) {
          inflight.set(request, routeEpoch);
          const sameOriginPath = sameOriginBrowserPath(request.url(), origin);
          if (warningDiagnostics && sameOriginPath?.startsWith('/_next/static/chunks/')) {
            diagnosticRequests.set(request, {
              id: ++nextDiagnosticRequestId,
              method: request.method(),
              path: sameOriginPath,
              resourceType: request.resourceType(),
              isNavigation: request.isNavigationRequest(),
              epoch: routeEpoch,
              pagePath: sameOriginBrowserPath(page.url(), origin),
              events: [],
            });
          }
          recordRequestEvent(request, 'started');
        }
      });
      page.on('response', (response) => {
        const request = response.request();
        if (inflight.has(request)) recordRequestEvent(request, `response-${response.status()}`);
      });
      page.on('requestfinished', (request) => {
        inflight.delete(request);
        recordRequestEvent(request, 'finished');
      });
      page.on('requestfailed', (request) => {
        inflight.delete(request);
        recordRequestEvent(
          request,
          `failed-${browserRequestFailureCategory(request.failure()?.errorText ?? '')}`,
        );
      });
      const settled = async (label: string) => {
        const deadline = Date.now() + 45000;
        let quietSince = Date.now();
        while (Date.now() < deadline) {
          if (activeRequests().length > 0) quietSince = Date.now();
          else if (Date.now() - quietSince >= 250) return;
          await page.waitForTimeout(25);
        }
        const active = activeRequests();
        const pendingAuditIds = new Set<string>();
        const pending = active.map(([request, epoch]) => {
          const url = new URL(request.url());
          const id =
            browserLifecycleAuditByRequest.get(request) ??
            request.headers()['x-careerscope-ui-lifecycle-id'];
          if (id) pendingAuditIds.add(id);
          const audit = id ? browserLifecycleAudit.get(id) : undefined;
          const server = id ? requestLifecycleAudit.get(id) : undefined;
          const headers = request.headers();
          const routePrefetch = {
            rsc: headers.rsc ?? 'none',
            nextRouterPrefetch: headers['next-router-prefetch'] ?? 'none',
            purpose: headers.purpose ?? headers['sec-purpose'] ?? 'none',
          };
          return `${request.method()} ${url.pathname} (${request.resourceType()}, navigation=${request.isNavigationRequest()}, route ${epoch}/${routeEpoch}, responseEnd ${request.timing().responseEnd}, failure ${request.failure()?.errorText ?? 'none'}, id=${id?.slice(-6) ?? 'none'}, routePrefetch=${JSON.stringify(routePrefetch)}, browser=${JSON.stringify(audit ?? null)}, server=${JSON.stringify(server ?? null)})`;
        });
        const unresolvedLifecycle = [...browserLifecycleAudit]
          .filter(([id]) => pendingAuditIds.has(id))
          .map(([id, value]) => ({
            id: id.slice(-6),
            ...value,
            cdpRequestIds: value.cdpRequestIds.map((requestId) => requestId.slice(-8)),
            server: requestLifecycleAudit.get(id) ?? null,
          }));
        const chromiumMatchingLifecycle: Array<{
          method: string;
          path: string;
          fingerprint: string;
          playwrightActiveCount: number;
          cdpMatches: {
            requestId: string;
            lifecycleId: string | null;
            active: boolean;
            initiatorType: string;
            events: string[];
          }[];
        }> = [];
        if (engine === 'chromium') {
          const activeGroups = new Map<string, (typeof chromiumMatchingLifecycle)[number]>();
          for (const [request] of active) {
            const path = new URL(request.url()).pathname;
            const fingerprint = safeRequestFingerprint(request.method(), request.url());
            let group = activeGroups.get(fingerprint);
            if (!group) {
              group = {
                method: request.method(),
                path,
                fingerprint,
                playwrightActiveCount: 0,
                cdpMatches: [...cdpRequestDetails.entries()]
                  .filter(
                    ([, details]) =>
                      details.method === request.method() &&
                      details.path === path &&
                      details.fingerprint === fingerprint,
                  )
                  .map(([requestId, { active: cdpActive, initiatorType, events }]) => ({
                    requestId: requestId.slice(-8),
                    lifecycleId: cdpRequestIds.get(requestId)?.slice(-6) ?? null,
                    active: cdpActive,
                    initiatorType,
                    events: [...events],
                  })),
              };
              activeGroups.set(fingerprint, group);
            }
            group.playwrightActiveCount += 1;
          }
          chromiumMatchingLifecycle.push(...activeGroups.values());
        }
        let proxyProbe: Record<string, string | number>;
        try {
          const response = await fetch(`${origin}/api/notifications`, {
            cache: 'no-store',
            signal: AbortSignal.timeout(3000),
          });
          proxyProbe = {
            status: response.status,
            contentType: response.headers.get('content-type') ?? 'none',
            contentLength: response.headers.get('content-length') ?? 'none',
          };
          await response.body?.cancel();
        } catch (error) {
          proxyProbe = {
            error: error instanceof Error ? error.name : 'unknown',
          };
        }
        throw new Error(
          `${engine}: ${label} never stopped issuing requests (${pending.join(', ') || 'none'}); ` +
            `recent request events: ${recentRequestEvents.join(' | ') || 'none'}; ` +
            `request lifecycle audit: ${JSON.stringify(unresolvedLifecycle)}; ` +
            `Chromium matching network lifecycle: ${JSON.stringify(chromiumMatchingLifecycle)}; ` +
            `Chromium lifecycle records omitted at cap: ${cdpLifecycleOverflow}; ` +
            `unauthenticated same-origin proxy probe: ${JSON.stringify(proxyProbe)}`,
        );
      };
      // Search selection keeps polling enabled. All finite requests must finish
      // before reload; the quiet window does not require polling to stop.
      const settledSearchPage = settled;
      const waitForSearchStatusResponse = (runId: string, expectedStatus: string) =>
        page.waitForResponse(
          async (response) => {
            if (
              response.request().method() !== 'GET' ||
              response.url() !== `${origin}/api/searches/${runId}` ||
              response.status() !== 200
            )
              return false;
            // Chromium can evict a response body before it is read on a loaded
            // runner ("No data found for resource"). That response then does not
            // match; the next poll answers, so keep waiting instead of failing.
            try {
              return (await response.json()).status === expectedStatus;
            } catch {
              return false;
            }
          },
          { timeout: 15000 },
        );
      // CS-54: check the production hash policy itself and match every inline
      // script in the rendered page to a hash in the response header.
      const documentResponse = await page.goto(`${origin}/sign-in`);
      const csp = (await documentResponse?.headerValue('content-security-policy')) ?? '';
      const directives = new Map(
        csp
          .split(';')
          .map((directive) => directive.trim())
          .filter(Boolean)
          .map((directive) => [directive.split(/\s+/)[0]!, directive]),
      );
      const scriptSource = directives.get('script-src');
      assert.ok(scriptSource, `${engine} document response carries no script-src directive`);
      const scriptSources = scriptSource.split(/\s+/).slice(1);
      assert.ok(scriptSources.includes("'self'"), `${engine} script-src does not allow self`);
      assert.ok(
        !scriptSources.includes("'unsafe-inline'"),
        `${engine} production script-src allows unsafe-inline`,
      );
      assert.ok(
        !scriptSources.includes("'unsafe-eval'"),
        `${engine} production script-src allows unsafe-eval`,
      );
      const inlineScriptBodies = await page
        .locator('script:not([src])')
        .evaluateAll((scripts) =>
          scripts.map((script) => script.textContent ?? '').filter(Boolean),
        );
      const inlineScriptHashes = inlineScriptBodies.map(
        (body) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`,
      );
      assert.ok(inlineScriptHashes.length > 0, `${engine} page has no inline scripts to validate`);
      for (const hash of inlineScriptHashes) {
        assert.ok(scriptSources.includes(hash), `${engine} script-src omits an inline script hash`);
      }
      for (const [name, expected] of [
        ['default-src', "default-src 'self'"],
        ['object-src', "object-src 'none'"],
        ['base-uri', "base-uri 'self'"],
        ['frame-ancestors', "frame-ancestors 'none'"],
        ['form-action', "form-action 'self'"],
      ] as const) {
        assert.equal(
          directives.get(name),
          expected,
          `${engine} ${name} is not "${expected}": ${directives.get(name) ?? 'absent'}`,
        );
      }
      if (!profilePhotoOnly) {
        const skipLink = page.getByRole('link', { name: 'Skip to content', exact: true });
        const hiddenSkip = await skipLink.boundingBox();
        assert.ok(hiddenSkip && hiddenSkip.width === 1 && hiddenSkip.height === 1);
        assert.equal(
          await skipLink.evaluate((element) => getComputedStyle(element).clipPath),
          'inset(50%)',
        );
        await skipLink.focus();
        const focusedSkip = await skipLink.boundingBox();
        assert.ok(
          focusedSkip && focusedSkip.y >= 0 && focusedSkip.width > 40 && focusedSkip.height > 40,
        );
        await skipLink.press('Enter');
        assert.equal(
          await page.locator('main').evaluate((element) => element === document.activeElement),
          true,
        );
        await accessible(page, engine, 'test account selector', 'Select test account');
        for (const width of responsiveWidthsEndingAt(320)) {
          await page.setViewportSize({ width, height: 900 });
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
            false,
          );
          if (engine === 'chromium')
            await page.screenshot({
              path: screenshotPath(`account-${width}.png`),
              fullPage: true,
            });
        }
      }
      await page.route(
        '**/api/login',
        (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }),
        { times: 1 },
      );
      await selectFixtureAccount(accountEmail);
      // The sign-in screen renders the localised apiError503 copy, not the API
      // client's English message.
      await page
        .getByRole('alert')
        .getByText('The service is temporarily unavailable. Please try again shortly.', {
          exact: true,
        })
        .waitFor();
      const initialNotificationsLoaded = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/notifications') &&
          response.request().method() === 'GET' &&
          response.status() === 200,
      );
      await selectFixtureAccount(accountEmail);
      await page.getByText('No searches yet.', { exact: true }).waitFor();
      assert.equal((await initialNotificationsLoaded).status(), 200);
      await settled('dashboard after login');
      assert.deepEqual(
        sharedRoutePrefetches,
        [],
        `${engine}: dashboard content and global navigation must not leave speculative RSC prefetches open`,
      );
      if (profilePhotoOnly) {
        // The selected account is the newly registered browser fixture, so
        // seed that account's profile rather than the separate API owner used
        // by the broad cross-owner scenario below.
        const profileOwnerId = (
          await database.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [
            accountEmail,
          ])
        ).rows[0]!.id;
        const profileFixture = new ProfileRepository(database);
        await profileFixture.save(profileOwnerId, {
          revision: 0,
          profile: {
            candidate: {
              fullName: 'Existing Candidate',
              email: 'candidate@example.test',
              location: 'Hyderabad',
            },
            preferences: { titles: ['React Engineer'], techStack: ['React', 'TypeScript'] },
            application: {},
            accessibility: {},
          },
        });
        await page.goto(`${origin}/resume`);
        await page.getByRole('heading', { name: 'Candidate Profile', exact: true }).waitFor();
        await page.getByLabel('Full Name', { exact: true }).waitFor();
        const uploadInput = page.getByLabel('Upload picture');
        await uploadInput.focus();
        assert.equal(
          await uploadInput.evaluate((element) => element === document.activeElement),
          true,
          'profile photo upload control must be reachable by keyboard',
        );
        await uploadInput.setInputFiles({
          name: 'unsupported.svg',
          mimeType: 'image/svg+xml',
          buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
        });
        await page
          .getByRole('alert')
          .filter({ hasText: 'Choose a JPEG, PNG, or WebP image.' })
          .waitFor();
        assert.equal(await new ProfilePhotoRepository(database).get(profileOwnerId), null);
        await uploadInput.setInputFiles({
          name: 'oversized.png',
          mimeType: 'image/png',
          buffer: Buffer.alloc(5 * 1024 * 1024 + 1),
        });
        await page
          .getByRole('alert')
          .filter({ hasText: 'Choose an image no larger than 5 MB.' })
          .waitFor();
        assert.equal(await new ProfilePhotoRepository(database).get(profileOwnerId), null);

        const failUpload = (route: import('playwright').Route) => {
          if (route.request().method() !== 'PUT') return route.fallback();
          return route.fulfill({
            status: 503,
            contentType: 'application/json',
            json: {
              code: 'SERVICE_UNAVAILABLE',
              message: 'Service temporarily unavailable. Please try again shortly.',
              requestId: randomUUID(),
            },
          });
        };
        await page.route('**/api/profile/photo', failUpload);
        await uploadInput.setInputFiles({
          name: 'profile-failure.png',
          mimeType: 'image/png',
          buffer: profilePhotoFixture,
        });
        await page
          .getByRole('alert')
          .filter({ hasText: 'The service is temporarily unavailable. Please try again shortly.' })
          .waitFor();
        await page.unroute('**/api/profile/photo', failUpload);
        assert.equal(await new ProfilePhotoRepository(database).get(profileOwnerId), null);

        let sharedAvatarRefreshReads = 0;
        const countSharedAvatarRefresh = (request: import('playwright').Request) => {
          const url = new URL(request.url());
          if (
            request.method() === 'GET' &&
            url.pathname === '/api/profile/photo' &&
            url.searchParams.get('v') === '1'
          )
            sharedAvatarRefreshReads += 1;
        };
        page.on('request', countSharedAvatarRefresh);
        const uploadResponse = page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/profile/photo') && response.request().method() === 'PUT',
        );
        await uploadInput.setInputFiles({
          name: 'profile.png',
          mimeType: 'image/png',
          buffer: profilePhotoFixture,
        });
        const uploadResult = await uploadResponse;
        assert.equal(
          uploadResult.status(),
          204,
          `profile upload failed with HTTP ${uploadResult.status()} (request origin: ${uploadResult.request().headers().origin ?? 'absent'}, expected origin: ${origin}, CSRF header: ${uploadResult.request().headers()['x-csrf-token'] ? 'present' : 'absent'})`,
        );
        await page.getByRole('status').filter({ hasText: 'Profile picture saved.' }).waitFor();
        const photoRepository = new ProfilePhotoRepository(database);
        assert.ok(
          await photoRepository.get(profileOwnerId),
          'profile photo must be stored privately',
        );
        const avatars = page.locator('img[src^="data:image/webp;base64,"]');
        await page.waitForFunction(
          () => document.querySelectorAll('img[src^="data:image/webp;base64,"]').length === 1,
        );
        assert.equal(await avatars.count(), 1);
        assert.equal(
          sharedAvatarRefreshReads,
          1,
          'topbar avatar must make one profile photo refresh request',
        );
        page.off('request', countSharedAvatarRefresh);
        await page.reload();
        await page.getByLabel('Full Name', { exact: true }).waitFor();
        await page.waitForFunction(
          () => document.querySelectorAll('img[src^="data:image/webp;base64,"]').length === 1,
        );
        assert.equal(await avatars.count(), 1, 'profile picture must persist after reload');
        const removePicture = page.getByRole('button', { name: 'Remove picture', exact: true });
        await removePicture.focus();
        await removePicture.press('Enter');
        await page.getByRole('status').filter({ hasText: 'Profile picture removed.' }).waitFor();
        assert.equal(await photoRepository.get(profileOwnerId), null);
        await page.waitForFunction(
          () => document.querySelectorAll('img[src^="data:image/webp;base64,"]').length === 0,
        );
        assert.equal(await avatars.count(), 0, 'removed picture must not remain in the avatar');
        assert.deepEqual(
          await page.locator(`span[title="${accountEmail}"]`).allTextContents(),
          ['SC'],
          'removing a photo must restore the signed-in owner’s initials avatar',
        );
        process.stdout.write(
          `${engine}: profile photo upload, avatar, reload and removal passed\n`,
        );
        continue;
      }

      // The shared shell can receive refresh requests from focus, visibility,
      // polling, and panel-open events. Hold one real same-origin response
      // while delivering a burst of lifecycle events; only one API read may
      // be outstanding for this shell instance.
      let notificationRefreshRequests = 0;
      let releaseNotificationRefresh!: () => void;
      const notificationRefreshGate = new Promise<void>((resolve) => {
        releaseNotificationRefresh = resolve;
      });
      const holdNotificationRefresh = async (route: import('playwright').Route) => {
        notificationRefreshRequests += 1;
        if (notificationRefreshRequests === 1) {
          await notificationRefreshGate;
        }
        await route.fallback();
      };
      try {
        await page.route('**/api/notifications', holdNotificationRefresh);
        const notificationRefreshRequest = page.waitForRequest(
          (request) => request.url().endsWith('/api/notifications') && request.method() === 'GET',
        );
        const notificationRefreshResponse = page.waitForResponse(
          (response) =>
            response.url().endsWith('/api/notifications') &&
            response.request().method() === 'GET' &&
            response.status() === 200,
        );
        await page.evaluate(() => {
          for (let index = 0; index < 20; index += 1) {
            window.dispatchEvent(new Event('focus'));
            window.dispatchEvent(new Event('visibilitychange'));
          }
        });
        await notificationRefreshRequest;
        await page.evaluate(() => {
          for (let index = 0; index < 20; index += 1) {
            window.dispatchEvent(new Event('focus'));
            window.dispatchEvent(new Event('visibilitychange'));
          }
        });
        releaseNotificationRefresh();
        assert.equal((await notificationRefreshResponse).status(), 200);
        await settled('notification refresh coalescing');
      } finally {
        releaseNotificationRefresh();
        await page.unroute('**/api/notifications', holdNotificationRefresh);
      }
      assert.equal(
        notificationRefreshRequests,
        1,
        `${engine}: concurrent shell lifecycle signals issued duplicate notification reads`,
      );
      await page.goto(`${origin}/matching`);
      await page.getByRole('heading', { name: 'How job matching works', exact: true }).waitFor();
      const matchingDimensions = page.getByTestId('matching-dimension');
      assert.deepEqual(
        await matchingDimensions.evaluateAll((elements) =>
          elements.map((element) => {
            const label = element.querySelector('dt span')?.textContent?.trim();
            const weight = element.querySelector('dt strong')?.textContent?.trim();
            return `${label}:${weight}`;
          }),
        ),
        [
          'Skills:36%',
          'Role title:13%',
          'Seniority:12%',
          'Experience:9%',
          'Education:5%',
          'Location:9%',
          'Industry fit:5%',
          'Compensation:7%',
          'Freshness:4%',
        ],
        `${engine} matching transparency does not reflect the canonical scoring dimensions`,
      );
      await page.getByText(/missing information stays unknown/i).waitFor();
      await page.getByText(/capped at 80%/i).waitFor();
      await page.getByText(/does not change these scores/i).waitFor();
      await accessible(page, engine, 'matching transparency', 'How job matching works');
      await openAccountMenu(page);
      await page.getByRole('button', { name: 'Switch to dark theme' }).click();
      await page.locator('[data-theme="dark"]').waitFor();
      await accessible(page, engine, 'matching transparency dark theme', 'How job matching works');
      await openAccountMenu(page);
      await page.getByRole('button', { name: 'Switch to light theme' }).click();
      await page.locator('[data-theme="light"]').waitFor();
      for (const width of requiredResponsiveWidths) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} matching transparency overflows at ${width}px`,
        );
      }
      await page.goto(`${origin}/dashboard`);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      syntheticPermittedSources.clear();
      syntheticPermittedSources.add('greenhouse');
      const jobSources = await page.request.get(`${origin}/api/job-sources`);
      assert.equal(jobSources.status(), 200);
      assert.deepEqual(
        (await jobSources.json()).items.map(
          (source: { id: string; available: boolean; unavailableReason: string | null }) => [
            source.id,
            source.available,
            source.unavailableReason !== null,
          ],
        ),
        [
          ['greenhouse', true, false],
          ['lever', false, true],
          ['ashby', false, true],
          ['workable', false, true],
        ],
        `${engine} source catalog did not expose exact per-source permission state`,
      );
      const beforeDeniedSearch = Number(
        (await database.pool.query<{ count: string }>('SELECT count(*) FROM search_runs')).rows[0]!
          .count,
      );
      const session = await (await page.request.get(`${origin}/api/session`)).json();
      const deniedSearch = await page.request.post(`${origin}/api/searches`, {
        headers: {
          origin,
          'x-csrf-token': session.csrf,
          'idempotency-key': `policy-${randomUUID()}`,
        },
        data: { query: 'Synthetic policy rejection', sources: ['lever'] },
      });
      assert.equal(deniedSearch.status(), 503);
      const afterDeniedSearch = Number(
        (await database.pool.query<{ count: string }>('SELECT count(*) FROM search_runs')).rows[0]!
          .count,
      );
      assert.equal(afterDeniedSearch, beforeDeniedSearch, 'denied source created a search record');
      await page.getByRole('link', { name: 'Jobs', exact: true }).click();
      await page.getByRole('heading', { name: 'Find Your Next Role' }).waitFor();
      const unavailableLever = page.getByRole('checkbox', { name: 'Lever', exact: true });
      await unavailableLever.waitFor();
      assert.equal(await unavailableLever.isDisabled(), true);
      // The reference only exists once the source catalog has answered; the checkbox renders before that.
      await page
        .locator('input[type="checkbox"][aria-label="Lever"][aria-describedby]')
        .waitFor({ state: 'attached' });
      const leverReasonId = await unavailableLever.getAttribute('aria-describedby');
      assert.ok(leverReasonId, `${engine} unavailable Lever source lacks an accessible reason`);
      assert.equal(
        await page.locator(`#${leverReasonId}`).textContent(),
        JOB_SOURCE_PERMISSION_PENDING_MESSAGE,
        `${engine} unavailable Lever source does not render its exact permission reason`,
      );
      syntheticPermittedSources.add('lever');
      syntheticPermittedSources.add('ashby');
      syntheticPermittedSources.add('workable');
      await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByRole('navigation', { name: 'CareerScope', exact: true }).waitFor();
      // WCAG 1.4.10 reflow: 320px at 200% zoom must not force horizontal scrolling.
      await page.setViewportSize({ width: 320, height: 512 });
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '32px';
      });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        true,
        `${engine} reflow at 200% zoom causes horizontal scrolling`,
      );
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '';
      });
      await page.setViewportSize({ width: 1440, height: 900 });
      // The shared authenticated navigation (dashboard-shell.tsx), exercised
      // against what CareerScope actually renders today: real Next.js routes
      // behind <Link>s in a single sidebar, not the pre-CS-6 in-page view
      // switcher this block used to assert against (its
      // `nav[aria-label="Career workspace"]` selector matched nothing after
      // the routing migration, so it silently collected an empty array and
      // every assertion below it stopped running — test-health remediation,
      // 2026-09-24). This one block now covers presence, destination
      // correctness, keyboard reachability, active-route marking and the
      // mobile nav, and is a strict superset of the /dashboard Tab check
      // that used to live further down this file.
      const sidebarNav = page.locator('nav[aria-label="CareerScope"]');
      const mobileNav = page.locator('nav[aria-label="CareerScope, compact"]');
      // (a) the navigation exists at all, and is exposed as a landmark with
      // an accessible name — not merely as some <div> that looks like a nav.
      assert.equal(
        await page.getByRole('navigation', { name: 'CareerScope', exact: true }).count(),
        1,
        `${engine} authenticated shell has no accessible "CareerScope" navigation landmark`,
      );
      // (b) each label leads to the route it names. A label pointing at the
      // wrong screen is not caught by any reachability check.
      const expectedDestinations = [
        { label: 'Dashboard', href: '/dashboard' },
        { label: 'Jobs', href: '/jobs' },
        { label: 'Applications', href: '/applications' },
        { label: 'Saved', href: '/saved' },
        { label: 'Resume', href: '/resume' },
        { label: 'Skills', href: '/skills' },
        { label: 'Insights', href: '/insights' },
        { label: 'AI Assistant', href: '/ai-assistant' },
        { label: 'Career Resources', href: '/career-resources' },
        { label: 'Settings', href: '/settings' },
        { label: 'Preparation', href: '/preparation' },
        { label: 'Admin', href: '/admin' },
      ];
      const readDestinations = (nav: import('playwright').Locator) =>
        nav.locator('a').evaluateAll((elements) =>
          elements.map((element) => ({
            label: element.textContent?.trim() ?? '',
            href: element.getAttribute('href') ?? '',
          })),
        );
      // Batch 141: the sidebar ends with the concept's Help & Support row
      // (the real public contact page) after the twelve workspace
      // destinations; the More sheet carries the same row.
      const expectedSidebarDestinations = [
        ...expectedDestinations,
        { label: 'Help & Support', href: '/contact' },
      ];
      assert.deepEqual(
        await readDestinations(sidebarNav),
        expectedSidebarDestinations,
        `${engine} sidebar navigation destinations do not match the real routes`,
      );
      // Every nav item is a real link now: no inert or disabled-looking
      // item may remain in the sidebar.
      assert.equal(
        await sidebarNav.locator('[aria-disabled="true"]').count(),
        0,
        `${engine} sidebar still renders a disabled navigation item`,
      );
      // (c) keyboard reachability. First, engine-independently: every
      // item must be able to take DOM focus, in navItems order. An empty
      // or renamed nav yields [] here and fails loudly
      // rather than quietly reporting nothing, which is exactly how the
      // pre-CS-6 version of this check rotted unnoticed.
      const focusOrder = await sidebarNav
        .locator('a, [aria-disabled="true"]')
        .evaluateAll((elements) =>
          elements.map((element) => {
            (element as HTMLElement).focus();
            return {
              label: element.textContent?.trim() ?? '',
              focusable: document.activeElement === element,
            };
          }),
        );
      assert.deepEqual(
        focusOrder.filter((item) => item.focusable).map((item) => item.label),
        expectedSidebarDestinations.map((destination) => destination.label),
        `${engine} sidebar focusable items do not match the real destinations, in order`,
      );
      assert.deepEqual(
        focusOrder.filter((item) => !item.focusable).map((item) => item.label),
        [],
        `${engine} every sidebar item must be focusable`,
      );
      // Then the real Tab sequence. The skip link is the first focusable node
      // in the shell, so focusing it makes the walk deterministic; the loop
      // records every focusable descendant of the nav in DOM order and stops
      // once focus has passed out the far side. The walk itself runs on every
      // engine — only the expectation differs. Safari/WebKit deliberately
      // leaves links out of the Tab sequence unless the user opts in ("Press
      // Tab to highlight each item"), a platform convention rather than an
      // application defect, so on WebKit the walk must come back empty. That
      // emptiness is asserted, not assumed: if a future Playwright WebKit
      // build (or an opt-in default) starts tabbing to links, this fails and
      // the carve-out is removed rather than silently outliving its reason.
      // The DOM-focus assertions above are what cover WebKit; they do NOT
      // substitute for Tab reachability of the twelve links, since an
      // anchor with tabindex="-1" would still pass them.
      // CS-31 (Independent Reviewer finding CS31-1, 2026-09-25): the skip-link
      // contract asserted near the top of this suite runs on `/` — the
      // SIGN-IN page, whose skip link targets `#workspace-content`. It never
      // touched the one CS-31 actually added: `AuthenticatedShell`'s link to
      // `#main-content`. The reviewer's demonstration of the gap was exact —
      // removing `tabIndex={-1}` from the shell's `#main-content` would have
      // left the entire suite green. A check pointed at the wrong element is
      // the same defect class as this suite's own `Career workspace` rot, so
      // the authenticated shell now gets the identical three-part contract:
      // visually hidden when unfocused, visible and substantial when focused,
      // and Enter moves real focus to the main landmark.
      // CS-31 AC3 requires this contract "at the affected viewport AND a narrow
      // mobile viewport" (re-review finding F-1, 2026-09-25). It previously ran
      // only at 1440 — and 320 is precisely where it is most likely to break,
      // because `.skipLink` is hidden-until-focused by positioning and the
      // focused-state assertion below is a size assertion, the property a
      // narrow media query is most likely to change. The nearby [320, 390,
      // 1440] loops assert overflow and axe, not this contract.
      //
      // F-2: select by accessible name, not by href alone. An empty
      // `<a href="#main-content"></a>` would satisfy every part of this
      // contract while being a real WCAG 2.4.4 / 4.1.2 defect; axe's link-name
      // rule on the same page mitigates that but does not eliminate it.
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        const shellSkip = page.getByRole('link', { name: 'Skip to content', exact: true });
        const shellHidden = await shellSkip.boundingBox();
        assert.ok(
          shellHidden && shellHidden.width === 1 && shellHidden.height === 1,
          `${engine} authenticated shell skip link is not visually hidden when unfocused at ${width}px`,
        );
        await shellSkip.focus();
        const shellFocused = await shellSkip.boundingBox();
        assert.ok(
          shellFocused &&
            shellFocused.y >= 0 &&
            shellFocused.width > 40 &&
            shellFocused.height > 40,
          `${engine} authenticated shell skip link does not become visible on focus at ${width}px`,
        );
        await shellSkip.press('Enter');
        assert.equal(
          await page
            .locator('#main-content')
            .evaluate((element) => element === document.activeElement),
          true,
          `${engine} authenticated shell skip link did not move focus to #main-content at ${width}px (a missing tabindex="-1" would do exactly this)`,
        );
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator('a[href="#main-content"]').focus();
      const reachable: string[] = [];
      let enteredNav = false;
      for (let step = 0; step < 40; step += 1) {
        await page.keyboard.press('Tab');
        const focused = await page.evaluate(() => {
          const element = document.activeElement;
          if (!element || !element.closest('nav[aria-label="CareerScope"]')) return null;
          // A non-link tab stop inside the nav (Firefox tabs to overflowing
          // scroll containers) is a defect: name it by tag/class instead of
          // recording its concatenated textContent as a phantom destination.
          if (element.tagName !== 'A')
            return `<${element.tagName.toLowerCase()} class="${element.className}">`;
          return element.textContent?.trim() ?? '';
        });
        if (focused === null) {
          if (enteredNav) break;
          continue;
        }
        enteredNav = true;
        if (!reachable.includes(focused)) reachable.push(focused);
      }
      assert.deepEqual(
        reachable,
        expectedSidebarDestinations.map((destination) => destination.label),
        `${engine} sidebar navigation is not fully keyboard reachable in order`,
      );
      // (d) active-route marking, checked on more than one route so a
      // hardcoded fallback cannot pass. Navigation happens through the real
      // shared nav, so this also proves the links work.
      const currentLabels = async (nav: import('playwright').Locator) =>
        nav
          .locator('[aria-current="page"]')
          .evaluateAll((elements) => elements.map((element) => element.textContent?.trim() ?? ''));
      assert.deepEqual(
        await currentLabels(sidebarNav),
        ['Dashboard'],
        `${engine} /dashboard does not mark exactly one current navigation item`,
      );
      await sidebarNav.getByRole('link', { name: 'Preparation', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Save a profile to prepare' }).waitFor();
      await page.getByText('Rules-based review | No saved profile yet', { exact: true }).waitFor();
      assert.equal(
        await page.getByText(/Saved profile revision/).count(),
        0,
        'preparation must not present the no-profile sentinel as a saved revision',
      );
      assert.equal(new URL(page.url()).pathname, '/preparation');
      assert.deepEqual(
        await currentLabels(sidebarNav),
        ['Preparation'],
        `${engine} /preparation does not mark exactly one current navigation item`,
      );
      // (e) 768px is the tablet regime (dashboard-shell.module.css): the
      // sidebar collapses to an icon rail and stays the operable
      // navigation. Below 768px the sidebar is hidden and the compact
      // tab bar is the operable navigation — with the same destinations,
      // never fewer capabilities on the narrower viewport.
      await page.setViewportSize({ width: 768, height: 900 });
      assert.equal(
        await sidebarNav.isVisible(),
        true,
        `${engine} tablet sidebar rail is not visible at 768px`,
      );
      const sidebarBox = await sidebarNav.boundingBox();
      assert.ok(
        sidebarBox && sidebarBox.width > 0 && sidebarBox.width <= 90 && sidebarBox.height > 0,
        `${engine} sidebar at 768px is not the tablet icon rail, so it is not the operable navigation there`,
      );
      // Batch 142: the rail icon is the only visible label at tablet
      // width; it once flex-shrank to 0px and every destination rendered
      // as a blank tile while this suite still passed.
      const railIconWidths = await sidebarNav.evaluate((element) =>
        Array.from(element.querySelectorAll('a svg')).map(
          (svg) => svg.getBoundingClientRect().width,
        ),
      );
      assert.ok(
        railIconWidths.length > 0 && railIconWidths.every((width) => width >= 16),
        `${engine} tablet rail icons collapsed: ${JSON.stringify(railIconWidths)}`,
      );
      assert.equal(
        await mobileNav.evaluate((element) => getComputedStyle(element).display),
        'none',
        `${engine} compact navigation is shown at 768px, in the tablet regime`,
      );
      await page.setViewportSize({ width: 767, height: 900 });
      assert.equal(
        await sidebarNav.evaluate((element) => getComputedStyle(element).display),
        'none',
        `${engine} sidebar is still displayed below the 768px tablet breakpoint`,
      );
      assert.equal(
        await mobileNav.evaluate((element) => getComputedStyle(element).display),
        'grid',
        `${engine} compact navigation is not displayed below the 768px tablet breakpoint`,
      );
      assert.equal(
        await page.getByRole('navigation', { name: 'CareerScope, compact', exact: true }).count(),
        1,
        `${engine} compact navigation is not an accessible navigation landmark`,
      );
      // Mobile 1 five-tab bar: five primary tabs plus More; opening More
      // reveals every remaining destination in sidebar order.
      assert.equal(
        await mobileNav.locator(':scope > a').count(),
        5,
        `${engine} compact navigation does not show exactly five primary tabs`,
      );
      // Mobile 1 top bar: brand, search, bell and avatar only. The theme
      // and sign-out circles are not in the bar below 768px; the same
      // actions are labelled rows in the More sheet, so no capability is
      // lost on the narrower viewport.
      const topbar = page.locator('header');
      assert.equal(
        await topbar.getByRole('button', { name: 'Switch to dark theme' }).isVisible(),
        false,
        `${engine} theme control still crowds the mobile top bar`,
      );
      assert.equal(
        await topbar.getByRole('button', { name: 'Sign out', exact: true }).isVisible(),
        false,
        `${engine} sign-out control still crowds the mobile top bar`,
      );
      await mobileNav.getByRole('button', { name: 'More workspace sections' }).click();
      assert.deepEqual(
        await readDestinations(mobileNav),
        expectedSidebarDestinations,
        `${engine} compact navigation offers different destinations than the sidebar`,
      );
      assert.equal(
        await mobileNav.getByRole('button', { name: 'Switch to dark theme' }).isVisible(),
        true,
        `${engine} More sheet does not offer the theme action on mobile`,
      );
      assert.equal(
        await mobileNav.getByRole('button', { name: 'Sign out', exact: true }).isVisible(),
        true,
        `${engine} More sheet does not offer sign-out on mobile`,
      );
      assert.deepEqual(
        await currentLabels(mobileNav),
        ['Preparation'],
        `${engine} compact navigation does not mark exactly one current item`,
      );
      await mobileNav.getByRole('link', { name: 'Dashboard', exact: true }).click();
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      assert.equal(new URL(page.url()).pathname, '/dashboard');
      assert.deepEqual(
        await currentLabels(mobileNav),
        ['Dashboard'],
        `${engine} compact navigation does not follow the active route`,
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      await accessible(page, engine, 'dashboard', /^Good (morning|afternoon|evening)(!|,.*)$/);
      for (const width of responsiveWidthsEndingAt(1440)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          true,
        );
        await page.screenshot({
          path: screenshotPath(`dashboard-${engine}-${width}.png`),
          fullPage: true,
        });
      }
      // CS-49: the real `/dashboard` route (distinct from the `view==='dashboard'`
      // state pane exercised just above) — restyled shell matching the owner's
      // supplied design image, real data only, no invented metrics (see
      // docs/FRONTEND-ADMIN-ROADMAP.md, "Planning snapshot: 2026-09-23").
      await page.setViewportSize({ width: 1440, height: 900 });
      // Every full-document navigation in this run waits for the current route
      // to stop fetching first — see `settled` above.
      await settled('workspace');
      await page.goto(`${origin}/dashboard`);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      await page.getByText('Run a search to see recommended jobs.', { exact: true }).waitFor();
      assert.ok((await page.getByText('Saved jobs', { exact: true }).count()) >= 1);
      // Stat card plus the Application Pipeline stage of the same name. The
      // stat label renders immediately, but the pipeline stages only render
      // once the pipeline query resolves, so wait for the second occurrence
      // instead of reading the count mid-load (CI #1535 read 1 of 2).
      await page.getByText('Applied', { exact: true }).nth(1).waitFor();
      assert.equal(await page.getByText('Applied', { exact: true }).count(), 2);
      assert.ok((await page.getByText('Not available yet', { exact: true }).count()) <= 1);
      await accessible(
        page,
        engine,
        'dashboard route',
        /^Good (morning|afternoon|evening)(!|,.*)$/,
      );
      for (const width of responsiveWidthsEndingAt(1440)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          true,
          `${engine} /dashboard at ${width}px causes horizontal scrolling`,
        );
        await page.screenshot({
          path: screenshotPath(`dashboard-route-${engine}-${width}.png`),
          fullPage: true,
        });
      }
      // CS-15: /jobs, /saved, /applications, /resume and /settings were real,
      // reachable routes (CS-6/CS-50) with no automated accessibility check
      // anywhere in this suite before this - an unmeasured route is
      // indistinguishable from an inaccessible one. One axe pass per route,
      // reusing the already-authenticated `page` rather than opening a new
      // session per route.
      for (const [route, routeHeading] of [
        ['/jobs', 'Find Your Next Role'],
        ['/saved', 'Saved Leads'],
        ['/applications', 'Applications'],
        ['/resume', 'Candidate Profile'],
        ['/settings', 'Settings'],
      ] as const) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await settled(`route ${route}`);
        await page.goto(`${origin}${route}`);
        await page.waitForLoadState('networkidle');
        await accessible(page, engine, route.slice(1), routeHeading);
        if (route === '/settings') {
          // Settings panels use the base tokens (--surface, --ink), which only have light values of
          // their own; the dark shell must map them, or the panels are light cards with light text.
          await openAccountMenu(page);
          await page.getByRole('button', { name: 'Switch to dark theme' }).click();
          await page.locator('[data-theme="dark"]').waitFor();
          await accessible(page, engine, 'settings dark theme', routeHeading);
          const panelBackground = await page
            .locator('section[aria-labelledby="interface-language-heading"]')
            .evaluate((element) => getComputedStyle(element).backgroundColor);
          assert.notEqual(
            panelBackground,
            'rgb(255, 255, 255)',
            `${engine} settings panel stays white in the dark theme`,
          );
          await openAccountMenu(page);
          await page.getByRole('button', { name: 'Switch to light theme' }).click();
          await page.locator('[data-theme="light"]').waitFor();
        }
        if (route === '/saved') {
          const exportAllLink = page.getByRole('link', { name: 'Export all leads CSV' });
          await exportAllLink.waitFor({ state: 'visible' });
          assert.equal(
            await exportAllLink.getAttribute('download'),
            'careerscope-leads.csv',
            `${engine}: all-leads export link must carry a download filename`,
          );
        }
        if (route === '/applications') {
          const exportLink = page.getByRole('link', { name: 'Export applications CSV' });
          await exportLink.waitFor({ state: 'visible' });
          assert.equal(await exportLink.getAttribute('href'), '/api/applications/export');
          // WebKit does not start a download for a plain navigation to the
          // attachment response; the download attribute is what makes the
          // CSV save in place in every engine (see saved-leads.tsx).
          assert.equal(
            await exportLink.getAttribute('download'),
            'careerscope-applications.csv',
            `${engine}: applications export link must carry a download filename`,
          );
          for (const width of requiredResponsiveWidths) {
            await page.setViewportSize({ width, height: 900 });
            const layout = await page.evaluate(() => ({
              viewportWidth: window.innerWidth,
              documentWidth: document.documentElement.scrollWidth,
              shell: (() => {
                const element = document.querySelector('[data-theme]');
                if (!element) return null;
                const rect = element.getBoundingClientRect();
                return { width: Math.round(rect.width), right: Math.round(rect.right) };
              })(),
              mobileNav: (() => {
                const element = document.querySelector('nav[aria-label="CareerScope, compact"]');
                if (!element) return null;
                const rect = element.getBoundingClientRect();
                const style = getComputedStyle(element);
                return {
                  width: Math.round(rect.width),
                  right: Math.round(rect.right),
                  clientWidth: element.clientWidth,
                  scrollWidth: element.scrollWidth,
                  minWidth: style.minWidth,
                  overflowX: style.overflowX,
                };
              })(),
              overflowingElements: Array.from(document.querySelectorAll('body *'))
                .filter((element) => element.getBoundingClientRect().right > window.innerWidth + 1)
                .slice(0, 5)
                .map((element) => ({
                  tag: element.tagName.toLowerCase(),
                  className: typeof element.className === 'string' ? element.className : '',
                  right: Math.round(element.getBoundingClientRect().right),
                })),
              nonNavigationOverflowingElements: Array.from(document.querySelectorAll('body *'))
                .filter(
                  (element) =>
                    !element.closest('nav[aria-label="CareerScope, compact"]') &&
                    element.getBoundingClientRect().right > window.innerWidth + 1,
                )
                .slice(0, 8)
                .map((element) => ({
                  tag: element.tagName.toLowerCase(),
                  className: typeof element.className === 'string' ? element.className : '',
                  right: Math.round(element.getBoundingClientRect().right),
                })),
            }));
            assert.ok(
              layout.documentWidth <= layout.viewportWidth,
              `${engine} applications/export surface overflows at ${width}px: ${JSON.stringify(layout)}`,
            );
          }
          await page.setViewportSize({ width: 1440, height: 900 });
        }
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await settled('route /settings');
      await page.goto(`${origin}/settings`);
      const languageSelect = page.locator('#interface-language');
      // `page.goto` can finish before the authenticated client shell has
      // resolved its session and mounted route content, especially in WebKit.
      // Wait for the actual settings control rather than asserting against a
      // transient loading frame; the exact-one assertion remains strict.
      await languageSelect.waitFor({ state: 'visible', timeout: 10000 });
      assert.equal(
        await languageSelect.count(),
        1,
        `${engine} expected one interface-language control on /settings; observed ${new URL(page.url()).pathname}`,
      );
      assert.equal(
        await page.locator('label[for="interface-language"]').textContent(),
        'Choose interface language',
      );
      await languageSelect.selectOption('te');
      await page.waitForFunction(
        () =>
          document.querySelector('a[href="/jobs"][lang="te"]') !== null &&
          document.documentElement.lang === 'te',
      );
      await sidebarNav.getByRole('link', { name: 'ఉద్యోగాలు', exact: true }).waitFor();
      await page.getByRole('heading', { name: 'ఖాతా భద్రత', exact: true }).waitFor();
      await page.getByRole('heading', { name: 'క్రియాశీల సెషన్‌లు', exact: true }).waitFor();
      assert.equal(
        await page.locator('section[aria-labelledby="security-heading"]').getAttribute('lang'),
        'te',
      );
      await page.route(
        '**/api/account/sessions/revoke-others',
        (route) =>
          route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'SERVICE_UNAVAILABLE',
              message: 'Synthetic private service detail',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          }),
        { times: 1 },
      );
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'ఇతర సెషన్‌ల నుంచి సైన్ అవుట్ చేయండి' }).click();
      await page
        .getByRole('alert')
        .filter({
          hasText: 'సేవ తాత్కాలికంగా అందుబాటులో లేదు. కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
        })
        .waitFor();
      assert.equal(
        await page.getByText('Synthetic private service detail', { exact: true }).count(),
        0,
      );
      await page.getByRole('heading', { name: 'ఇంటర్‌ఫేస్ భాష', exact: true }).waitFor();
      await page.getByRole('heading', { name: 'నోటిఫికేషన్ ప్రాధాన్యతలు', exact: true }).waitFor();
      const teluguReminderPreference = page.getByRole('checkbox', {
        name: 'CareerScope‌లో రాబోయే ఇంటర్వ్యూ రిమైండర్‌లను చూపించండి',
      });
      await teluguReminderPreference.waitFor();
      assert.equal(await teluguReminderPreference.isChecked(), true);
      assert.equal(
        await page
          .locator('section[aria-labelledby="notification-preferences-heading"]')
          .getAttribute('lang'),
        'te',
      );
      await page
        .getByText(
          'మార్పులు కొత్త నోటిఫికేషన్‌లకే వర్తిస్తాయి. ఇప్పటికే ఉన్నవి మీ జాబితాలో ఉంటాయి.',
          { exact: true },
        )
        .waitFor();
      assert.equal(
        await page
          .locator('section[aria-labelledby="interface-language-heading"]')
          .getAttribute('lang'),
        'te',
      );
      await page
        .locator('details')
        .filter({ has: page.locator('summary[title="నోటిఫికేషన్‌లు"]') })
        .locator('summary')
        .click();
      assert.equal(
        await page.locator('section[aria-label="నోటిఫికేషన్‌లు"]').getAttribute('lang'),
        'te',
      );
      await page
        .getByText(
          'ప్రైవేట్ వివరాలు లేకుండా నోటిఫికేషన్‌లు ఇక్కడ కనిపిస్తాయి. మరింత చూడటానికి లింక్ చేసిన అంశాన్ని తెరవండి.',
          {
            exact: true,
          },
        )
        .waitFor();
      await sidebarNav.getByRole('link', { name: 'ఉద్యోగాలు', exact: true }).click();
      await page.waitForURL('**/jobs');
      await page
        .getByRole('heading', { name: 'మీ తదుపరి పాత్రను కనుగొనండి', exact: true })
        .waitFor();
      assert.equal(await page.locator('aside.history').getAttribute('lang'), 'te');
      assert.equal(
        await page.locator('fieldset[aria-describedby="source-availability"]').getAttribute('lang'),
        'te',
      );
      await page.getByPlaceholder('ఉద్యోగ పాత్ర లేదా సాంకేతికత').waitFor();
      await accessible(page, engine, 'Telugu job-search controls', 'మీ తదుపరి పాత్రను కనుగొనండి');
      await page.goto(`${origin}/settings`);
      await languageSelect.waitFor({ state: 'visible' });
      await page.reload();
      await page.waitForFunction(
        () =>
          document.querySelector('a[href="/jobs"][lang="te"]') !== null &&
          document.documentElement.lang === 'te',
      );
      await sidebarNav.getByRole('link', { name: 'ఉద్యోగాలు', exact: true }).waitFor();
      await page.setViewportSize({ width: 320, height: 900 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
        false,
        `${engine} Telugu workspace shell causes horizontal page overflow at 320px`,
      );
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(() => {
        const original = Storage.prototype.setItem;
        Object.defineProperty(window, '__careerscopeOriginalStorageSetItem', {
          value: original,
          configurable: true,
        });
        Storage.prototype.setItem = function (key: string, value: string) {
          if (key === 'careerscope:interface-language') {
            throw new DOMException('Storage unavailable in test', 'QuotaExceededError');
          }
          return original.call(this, key, value);
        };
      });
      await languageSelect.selectOption('hi');
      await page.waitForFunction(
        () =>
          document.querySelector('a[href="/jobs"][lang="hi"]') !== null &&
          document.documentElement.lang === 'hi',
      );
      await sidebarNav.getByRole('link', { name: 'नौकरियाँ', exact: true }).waitFor();
      await page.getByRole('heading', { name: 'खाता सुरक्षा', exact: true }).waitFor();
      await page.getByRole('heading', { name: 'सक्रिय सत्र', exact: true }).waitFor();
      assert.equal(
        await page.locator('section[aria-labelledby="security-heading"]').getAttribute('lang'),
        'hi',
      );
      await page.route(
        '**/api/account/sessions/revoke-others',
        (route) =>
          route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'SERVICE_UNAVAILABLE',
              message: 'Synthetic private service detail',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          }),
        { times: 1 },
      );
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'अन्य सत्रों से साइन आउट करें' }).click();
      await page
        .getByRole('alert')
        .filter({ hasText: 'सेवा अस्थायी रूप से उपलब्ध नहीं है। थोड़ी देर बाद फिर कोशिश करें।' })
        .waitFor();
      assert.equal(
        await page.getByText('Synthetic private service detail', { exact: true }).count(),
        0,
      );
      await page.getByRole('heading', { name: 'सूचना प्राथमिकताएँ', exact: true }).waitFor();
      const hindiReminderPreference = page.getByRole('checkbox', {
        name: 'CareerScope में आने वाले इंटरव्यू रिमाइंडर दिखाएँ',
      });
      await hindiReminderPreference.waitFor();
      assert.equal(await hindiReminderPreference.isChecked(), true);
      assert.equal(
        await page
          .locator('section[aria-labelledby="notification-preferences-heading"]')
          .getAttribute('lang'),
        'hi',
      );
      await page
        .getByText(
          'ब्राउज़र संग्रहण उपलब्ध नहीं है। यह प्राथमिकता इस पृष्ठ को रीफ़्रेश या बंद करने तक सक्रिय रहेगी।',
          { exact: true },
        )
        .waitFor();
      await page.evaluate(() => {
        const target = window as Window & {
          __careerscopeOriginalStorageSetItem?: typeof Storage.prototype.setItem;
        };
        if (target.__careerscopeOriginalStorageSetItem) {
          Storage.prototype.setItem = target.__careerscopeOriginalStorageSetItem;
          delete target.__careerscopeOriginalStorageSetItem;
        }
      });
      await sidebarNav.getByRole('link', { name: 'नौकरियाँ', exact: true }).click();
      await page.waitForURL('**/jobs');
      await page.getByRole('heading', { name: 'अपनी अगली भूमिका खोजें', exact: true }).waitFor();
      assert.equal(await page.locator('aside.history').getAttribute('lang'), 'hi');
      assert.equal(
        await page.locator('fieldset[aria-describedby="source-availability"]').getAttribute('lang'),
        'hi',
      );
      await page.getByPlaceholder('भूमिका या तकनीक').waitFor();
      await accessible(page, engine, 'Hindi job-search controls', 'अपनी अगली भूमिका खोजें');
      await sidebarNav.getByRole('link', { name: 'सेटिंग्स', exact: true }).click();
      await page.waitForURL('**/settings');
      await languageSelect.waitFor({ state: 'visible' });
      await languageSelect.selectOption('en');
      await page.waitForFunction(
        () => document.querySelector('a[href="/jobs"][lang="en"]') !== null,
      );
      await sidebarNav.getByRole('link', { name: 'Jobs', exact: true }).waitFor();
      await page.goto(`${origin}/dashboard`);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      // The CS-15 Tab check that used to sit here (it asserted the first six
      // focusable sidebar items on /dashboard) is now folded into the single
      // navigation block earlier in this run: that block walks the *whole*
      // sidebar — all twelve items in DOM order, not just the first
      // six — and additionally asserts each destination's href, the
      // aria-current marking on two different routes, and the compact
      // navigation below 768px. Strictly more coverage, asserted once.
      await sidebarNav.getByRole('link', { name: 'Career Resources', exact: true }).click();
      await page.getByRole('heading', { name: 'Career Links', exact: true }).waitFor();

      // CS-39 AC3: "keep resource provenance and static/curated scope explicit"
      // and "preserve safe external-link behavior". Both are asserted here
      // because both are silently losable — the provenance line is one deletion
      // away, and rel="noopener noreferrer" is the kind of attribute an
      // unrelated refactor drops without anyone noticing. A tab opened with
      // target="_blank" and no rel can reach back through window.opener.
      await page
        .getByText('A fixed, hand-picked list that ships with CareerScope.', { exact: false })
        .waitFor();
      // CI #1153 (Firefox): evaluateAll does not wait, so reading the list
      // before React commits it returns [] and the emptiness assertion below
      // fails on a list that was merely not painted yet. Wait for the first
      // link, then pin the full curated count before reading attributes.
      await page.locator('.resource-list a').first().waitFor();
      await page.waitForFunction(() => document.querySelectorAll('.resource-list a').length === 8);
      const externalLinks = await page.locator('.resource-list a').evaluateAll((elements) =>
        elements.map((element) => ({
          href: element.getAttribute('href') ?? '',
          rel: element.getAttribute('rel') ?? '',
          target: element.getAttribute('target') ?? '',
        })),
      );
      assert.ok(
        externalLinks.length > 0,
        `${engine} Career Links renders no resources at all, so its link safety is untested`,
      );
      for (const link of externalLinks) {
        assert.ok(
          link.href.startsWith('https://'),
          `${engine} career resource is not https: ${link.href}`,
        );
        assert.equal(
          link.target,
          '_blank',
          `${engine} career resource does not open in a new tab: ${link.href}`,
        );
        assert.ok(
          link.rel.includes('noopener') && link.rel.includes('noreferrer'),
          `${engine} career resource lacks noopener/noreferrer: ${link.href} rel="${link.rel}"`,
        );
      }

      await page.getByLabel('Find resources', { exact: true }).fill('MDN');
      // Filtering is a React state update; count() does not wait for it
      // (Firefox commits it after fill() resolves).
      await page.waitForFunction(() => document.querySelectorAll('.resource-list a').length === 1);
      assert.equal(await page.locator('.resource-list a').count(), 1);
      assert.equal(
        await page.getByRole('link', { name: 'MDN Web Docs' }).getAttribute('href'),
        'https://developer.mozilla.org/',
      );
      await page.getByLabel('Find resources', { exact: true }).fill('no-such-resource');
      // CS-13 AC3: the message must distinguish "nothing matches your filter"
      // from "nothing yet". This list is a fixed constant and can only be
      // emptied by the search box, so the message names the term and the way
      // back — the previous "No resources found." said neither.
      await page
        .getByRole('status')
        .filter({
          hasText:
            'No resources match “no-such-resource”. Clear the search box above to see all 8 resources.',
        })
        .waitFor();
      await page.getByLabel('Find resources', { exact: true }).fill('');
      await page.waitForFunction(() => document.querySelectorAll('.resource-list a').length === 8);
      await accessible(page, engine, 'career links', 'Career Links');
      for (const width of responsiveWidthsEndingAt(1440)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          true,
        );
        await page.screenshot({
          path: screenshotPath(`resources-${engine}-${width}.png`),
          fullPage: true,
        });
      }
      await sidebarNav.getByRole('link', { name: 'Jobs', exact: true }).click();
      await page.waitForURL(`${origin}/jobs`);
      // `exact: true` matters here specifically: Playwright matches an
      // accessible name by SUBSTRING by default, so a rename to
      // "Search history renamed" would still satisfy this locator and the
      // emptiness assertion below would keep passing against a nav that is no
      // longer the one it names (demonstrated during the CS-15 remediation).
      // This is the landmark whose absence the next lines prove, so it is the
      // one that must be pinned.
      const history = page.getByRole('navigation', { name: 'Search history', exact: true });
      // An empty history renders no navigation landmark at all (CI #1152:
      // the always-rendered empty nav was hidden, so waiting for it to be
      // visible timed out). Wait for the empty state, then assert absence.
      // CI #1153 (Firefox): the runs fetch can land in its error state when
      // navigation aborts it, so the empty state never renders. Wait for
      // the workspace heading first, then take the same Retry a user would
      // if the history panel shows its error instead of the empty state.
      await page.getByRole('heading', { name: 'Find Your Next Role', exact: true }).waitFor();
      const historyPanel = page.locator('aside.history');
      await historyPanel
        .getByText(/^(No searches yet\.|Could not load your search history)$/)
        .waitFor();
      if (
        (await historyPanel
          .getByText('Could not load your search history', { exact: true })
          .count()) > 0
      ) {
        await historyPanel.getByRole('button', { name: 'Retry', exact: true }).click();
      }
      await historyPanel.getByText('No searches yet.', { exact: true }).waitFor();
      assert.equal(
        await history.count(),
        0,
        `${engine} /jobs renders an empty Search history navigation`,
      );
      // The resume/profile workspace is its own route behind the shared nav
      // now (CS-6) — the old "Candidate profile" view-switch button inside
      // the search view no longer exists.
      await sidebarNav.getByRole('link', { name: 'Resume', exact: true }).click();
      await page.getByRole('heading', { name: 'Candidate Profile', exact: true }).waitFor();
      // A transient background list failure must not clear the native file input.
      const pollResumeUrl = '**/api/resumes';
      const pollFile = page.getByLabel('Resume file (PDF or DOCX, up to 5 MiB)');
      let pollState: 'queued' | 'failing' | 'recovered' = 'queued';
      let failedPollReads = 0;
      const synthResumePoll = async (route: import('playwright').Route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        const headers = { 'access-control-allow-origin': origin };
        if (pollState === 'failing') {
          failedPollReads += 1;
          return route.fulfill({
            status: 500,
            headers,
            json: { code: 'SERVICE_UNAVAILABLE' },
          });
        }
        return route.fulfill({
          headers,
          json: {
            enabled: true,
            items:
              pollState === 'queued'
                ? [
                    {
                      id: '00000000-0000-4000-8000-000000000100',
                      bytes: 30,
                      contentType: 'application/pdf',
                      createdAt: '2026-01-01T00:00:00Z',
                      targetRole: 'Synthetic polling role',
                      versionGroupId: '00000000-0000-4000-8000-000000000101',
                      versionNumber: 1,
                      status: 'queued',
                    },
                  ]
                : [],
          },
        });
      };
      await page.route(pollResumeUrl, synthResumePoll);
      try {
        await page.reload();
        const resumeRegion = page.getByRole('region', { name: 'Resume', exact: true });
        await resumeRegion
          .getByRole('button', { name: /^Synthetic polling role · Version 1/ })
          .waitFor();
        await pollFile.setInputFiles({
          name: 'synthetic-poll.pdf',
          mimeType: 'application/pdf',
          buffer: Buffer.from('%PDF-1.7'),
        });
        pollState = 'failing';
        const retryAlert = resumeRegion.getByRole('alert').filter({
          hasText: 'Could not refresh your resumes.',
        });
        await retryAlert.waitFor({ timeout: 15000 });
        assert.ok(failedPollReads > 0, `${engine}: expected a failed resume background read`);
        const fileName = () =>
          pollFile.evaluate((input: HTMLInputElement) => input.files?.[0]?.name);
        assert.equal(await fileName(), 'synthetic-poll.pdf');
        pollState = 'recovered';
        await retryAlert.getByRole('button', { name: 'Retry', exact: true }).press('Enter');
        await resumeRegion.getByText('No resumes uploaded.', { exact: true }).waitFor();
        assert.equal(await fileName(), 'synthetic-poll.pdf');
        await pollFile.setInputFiles([]);
      } finally {
        await page.unroute(pollResumeUrl, synthResumePoll);
      }
      const archive = new JSZip();
      archive.file(
        '[Content_Types].xml',
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      );
      archive.file(
        'word/document.xml',
        '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Synthetic Candidate</w:t></w:r></w:p><w:p><w:r><w:t>TECHNICAL SKILLS</w:t></w:r></w:p><w:p><w:r><w:t>React, TypeScript, Accessible interfaces</w:t></w:r></w:p></w:body></w:document>',
      );
      await page.getByLabel('Target role (optional)', { exact: true }).fill('Software Engineer');
      await page.getByLabel('Resume file (PDF or DOCX, up to 5 MiB)').setInputFiles({
        name: 'synthetic.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
      });
      const capacityRoute = async (route: import('playwright').Route) => {
        // Only the upload POST is being simulated here. Anything else that
        // happens to hit this URL while the handler is installed (the resume
        // list refetch) is handed back to the default handling rather than
        // continued through the interceptor: WebKit reports a continued
        // same-origin request as "Fetch API cannot load ... due to access
        // control checks", a route-interception artefact that would
        // otherwise surface as a fake page error.
        if (route.request().method() !== 'POST') return route.fallback();
        await route.fulfill({
          status: 507,
          contentType: 'application/json',
          // WebKit rejects an intercepted response that carries no
          // Access-Control-Allow-Origin even for a same-origin request, and
          // reports it as a page error ("due to access control checks").
          // That is a route-interception artefact, not app behaviour, so the
          // synthetic response states the page's own origin rather than the
          // page-error assertion being loosened to ignore it.
          headers: { 'access-control-allow-origin': origin },
          body: JSON.stringify({
            code: 'SERVICE_UNAVAILABLE',
            message: 'Synthetic internal storage details',
            requestId: '00000000-0000-4000-8000-000000000000',
          }),
        });
      };
      await page.route('**/api/resumes', capacityRoute);
      await page.getByRole('button', { name: 'Upload resume', exact: true }).click();
      await page.getByRole('alert').filter({ hasText: 'Resume storage is full.' }).waitFor();
      assert.equal(
        await page.getByText('Synthetic internal storage details', { exact: true }).count(),
        0,
      );
      await page
        .locator('button:enabled')
        .filter({ hasText: /^Upload resume$/ })
        .waitFor();
      assert.equal(
        await page.getByRole('button', { name: 'Upload resume', exact: true }).isEnabled(),
        true,
      );
      await page.unroute('**/api/resumes', capacityRoute);
      const uploaded = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/resumes') && response.request().method() === 'POST',
      );
      await database.pool
        .query(`CREATE OR REPLACE FUNCTION reject_browser_upload() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'synthetic upload publication failure'; END $$`);
      await database.pool.query(`CREATE TRIGGER reject_browser_upload BEFORE INSERT ON outbox_events
        FOR EACH ROW EXECUTE FUNCTION reject_browser_upload()`);
      await page.getByRole('button', { name: 'Upload resume', exact: true }).click();
      assert.equal((await uploaded).status(), 500);
      await database.pool.query('DROP TRIGGER reject_browser_upload ON outbox_events');
      await page.getByRole('button', { name: 'Recover upload', exact: true }).waitFor();
      const recoveredUpload = page.waitForResponse(
        (response) => response.url().endsWith('/recover') && response.request().method() === 'POST',
      );
      const recoveryGate = Promise.withResolvers<void>();
      await page.route(
        '**/api/resumes/*/recover',
        async (route) => {
          await recoveryGate.promise;
          await route.continue();
        },
        { times: 1 },
      );
      await page.getByRole('button', { name: 'Recover upload', exact: true }).click();
      try {
        await page.getByRole('status').filter({ hasText: 'Recovering upload...' }).waitFor();
        assert.equal(
          await page.getByRole('button', { name: 'Recover upload', exact: true }).isDisabled(),
          true,
        );
      } finally {
        recoveryGate.resolve();
      }
      assert.equal((await recoveredUpload).status(), 200);
      await publishPending(database, { 'resume.parse': filesQueue });
      await page
        .getByRole('status')
        .filter({ hasText: 'Resume ready for review.' })
        .waitFor({ timeout: 45000 });
      const markBrowserResumeParsed = async (id: string, format: 'docx' | 'pdf' = 'docx') => {
        await database.pool.query(
          `INSERT INTO resume_results (upload_id, owner_id, command_id, status, parsed)
           SELECT id, owner_id, command_id, 'parsed', $2::jsonb FROM resume_uploads WHERE id = $1`,
          [
            id,
            JSON.stringify({
              format,
              text: Array.from(
                { length: 56 },
                (_, index) => `Synthetic extracted resume line ${index + 1}: React and TypeScript.`,
              ).join('\n'),
              derived: {
                fullName: 'Synthetic Candidate',
                email: 'parsed-only@example.test',
                techStack: ['React'],
                yearsOfExperience: null,
              },
            }),
          ],
        );
      };
      const firstVersionList = await (await page.request.get(`${origin}/api/resumes`)).json();
      const firstVersion = firstVersionList.items.find(
        (item: { targetRole: string | null; versionNumber: number }) =>
          item.targetRole === 'Software Engineer' && item.versionNumber === 1,
      );
      assert.ok(firstVersion, `${engine}: first role-labelled resume version was not listed`);
      const parsedResumeList = await (await page.request.get(`${origin}/api/resumes`)).json();
      const parsedFirstVersion = parsedResumeList.items.find(
        (item: { id: string }) => item.id === firstVersion.id,
      );
      assert.equal(parsedFirstVersion?.status, 'parsed');
      assert.equal(parsedFirstVersion?.targetRole, 'Software Engineer');
      const account = await database.pool.query<{ id: string }>(
        'SELECT id FROM users WHERE email = $1',
        [accountEmail],
      );
      const browserOwner = account.rows[0];
      assert.ok(browserOwner, 'Signed-in browser fixture owner is missing');
      const readFirstVersionParse = async () => {
        const result = await database.pool.query<{
          status: string;
          parsed: unknown;
          fullName: string;
        }>(
          `SELECT status, parsed, parsed#>>'{derived,fullName}' AS "fullName"
           FROM resume_results WHERE upload_id = $1 AND owner_id = $2`,
          [firstVersion.id, browserOwner.id],
        );
        const record = result.rows[0];
        assert.ok(record, 'Signed-in owner has no stored parse for version 1');
        assert.equal(record.status, 'parsed');
        return record;
      };
      const initialFirstVersionParse = await readFirstVersionParse();
      assert.equal(initialFirstVersionParse.fullName, 'Synthetic Candidate');
      await page.route(
        '**/api/resumes',
        async (route) => {
          if (route.request().method() !== 'GET') return route.fallback();
          const response = await route.fetch();
          const body = await response.json();
          await route.fulfill({
            response,
            body: JSON.stringify({
              ...body,
              items: body.items.map((item: { id: string; status: string }) =>
                item.id === firstVersion.id ? { ...item, status: 'parsed' } : item,
              ),
            }),
          });
        },
        { times: 1 },
      );
      await page.reload();
      await page.getByRole('heading', { name: 'Candidate Profile', exact: true }).waitFor();
      const versionSeries = page.getByLabel(/Add as a new version of/);
      await page.waitForFunction(
        (id) =>
          Array.from(document.querySelectorAll<HTMLSelectElement>('select'))
            .flatMap((select) => Array.from(select.options))
            .some((option) => option.value === id),
        firstVersion.versionGroupId,
        { timeout: 45000 },
      );
      await versionSeries.selectOption(firstVersion.versionGroupId);
      assert.equal(
        await page.getByLabel('Target role (optional)', { exact: true }).isDisabled(),
        true,
        `${engine}: a version upload can change its target role`,
      );
      await page.getByLabel('Resume file (PDF or DOCX, up to 5 MiB)').setInputFiles({
        name: 'synthetic-v2.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
      });
      const secondVersionUpload = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/resumes') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Upload resume', exact: true }).click();
      assert.equal((await secondVersionUpload).status(), 202);
      const secondVersionList = await (await page.request.get(`${origin}/api/resumes`)).json();
      const secondVersion = secondVersionList.items.find(
        (item: { targetRole: string | null; versionNumber: number }) =>
          item.targetRole === 'Software Engineer' && item.versionNumber === 2,
      );
      assert.ok(secondVersion, `${engine}: second role-labelled resume version was not listed`);
      await markBrowserResumeParsed(secondVersion.id);
      await page
        .getByRole('status')
        .filter({ hasText: 'Resume ready for review.' })
        .waitFor({ timeout: 45000 });
      await page.getByLabel(/Filter resumes by target role/).selectOption('Software Engineer');
      const roleVersions = page.locator('.resume-list > li');
      await page
        .getByRole('button', { name: /^Software Engineer · Version 2 · Uploaded / })
        .waitFor({ timeout: 45000 });
      assert.equal(await roleVersions.count(), 2, `${engine}: role filter lost a resume version`);
      const versionButtons = [
        page.getByRole('button', { name: /^Software Engineer · Version 1 · Uploaded / }),
        page.getByRole('button', { name: /^Software Engineer · Version 2 · Uploaded / }),
      ];
      // After the new upload, Version 2 is selected and Version 1's detail is still unread.
      assert.equal(await versionButtons[1]!.getAttribute('aria-pressed'), 'true');
      assert.equal(await versionButtons[0]!.getAttribute('aria-pressed'), 'false');
      // An invalid résumé detail payload must not cost the candidate their unsaved edits.
      const draftEmail = page.locator('input[name="email"]');
      const savedDraftEmail = await draftEmail.inputValue();
      const unsavedDraftEmail = 'review-retry-draft@example.test';
      await draftEmail.fill(unsavedDraftEmail);
      const firstDetailUrl = `**/api/resumes/${firstVersion.id}`;
      let failFirstDetail = true;
      let rejectedDetailReads = 0;
      await page.route(firstDetailUrl, async (route) => {
        if (route.request().method() !== 'GET' || !failFirstDetail) return route.continue();
        rejectedDetailReads += 1;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: secondVersion.id, status: 'processing', result: null }),
        });
      });
      try {
        await versionButtons[0]!.click();
        const retryDetails = page.getByRole('button', {
          name: 'Retry resume details',
          exact: true,
        });
        await retryDetails.waitFor({ timeout: 15000 });
        assert.ok(rejectedDetailReads > 0, `${engine}: must exercise a mismatched résumé version`);
        assert.equal(await draftEmail.inputValue(), unsavedDraftEmail);
        failFirstDetail = false;
        await clickReResolving(retryDetails, 'Retry resume details');
        await page
          .getByRole('status')
          .filter({ hasText: 'Resume ready for review.' })
          .waitFor({ timeout: 15000 });
        assert.equal(await versionButtons[0]!.getAttribute('aria-pressed'), 'true');
        assert.equal(await draftEmail.inputValue(), unsavedDraftEmail);
      } finally {
        await page.unroute(firstDetailUrl);
        await draftEmail.fill(savedDraftEmail);
      }
      for (const versionButton of versionButtons) {
        await versionButton.click();
        assert.equal(await versionButton.getAttribute('aria-pressed'), 'true');
        await page
          .getByRole('status')
          .filter({ hasText: 'Resume ready for review.' })
          .waitFor({ timeout: 45000 });
      }
      const originalResumeLink = page.getByRole('link', {
        name: 'Download original résumé',
        exact: true,
      });
      assert.equal(
        await originalResumeLink.getAttribute('href'),
        `/api/resumes/${secondVersion.id}/file`,
        `${engine}: original attachment URL must follow the selected resume version`,
      );
      const resumeReviewUrl = page.url();
      const originalFilePath = `/api/resumes/${secondVersion.id}/file`;
      // Stage 4.06: a DOCX resume gets the extracted-text preview, not the
      // PDF preview. The toggle must expose the parsed text, labelled as
      // extracted text only, and close again without leaving the review.
      const docxPreviewToggle = page.getByRole('button', {
        name: 'Preview DOCX text',
        exact: true,
      });
      assert.equal(await docxPreviewToggle.getAttribute('aria-expanded'), 'false');
      await docxPreviewToggle.focus();
      await page.keyboard.press('Enter');
      const docxPreviewRegion = page.getByRole('region', {
        name: 'DOCX extracted text preview',
        exact: true,
      });
      await docxPreviewRegion.waitFor();
      await docxPreviewRegion
        .getByText(
          'Extracted text preview. Layout, fonts, tables and images from the DOCX are not shown; download the original to see the document as written.',
          { exact: true },
        )
        .waitFor();
      const docxPreviewText = docxPreviewRegion.getByRole('textbox', {
        name: 'Extracted DOCX résumé text',
        exact: true,
      });
      assert.match(
        await docxPreviewText.inputValue(),
        /Synthetic extracted resume line 1: React and TypeScript\./,
        `${engine}: DOCX preview must show the parsed extracted text`,
      );
      await page
        .getByRole('button', { name: 'Close DOCX text preview', exact: true })
        .press('Enter');
      assert.equal(await docxPreviewToggle.getAttribute('aria-expanded'), 'false');
      assert.equal(page.url(), resumeReviewUrl);
      const originalDownload = page.waitForEvent('download');
      await originalResumeLink.focus();
      await page.keyboard.press('Enter');
      const originalAttachment = await originalDownload;
      assert.equal(originalAttachment.suggestedFilename(), 'resume.docx');
      assert.equal(await originalAttachment.failure(), null);
      assert.equal(page.url(), resumeReviewUrl, `${engine}: download must keep the review open`);
      const pdfBytes = Buffer.from(
        await readFile(
          new URL('./fixtures/resume-preview-fiction.pdf.base64', import.meta.url),
          'ascii',
        ),
        'base64',
      );
      await page.getByLabel(/Filter resumes by target role/).selectOption('');
      await versionSeries.selectOption('');
      await page.getByLabel('Target role (optional)', { exact: true }).fill('PDF Test');
      await page.getByLabel('Resume file (PDF or DOCX, up to 5 MiB)').setInputFiles({
        name: 'synthetic-preview.pdf',
        mimeType: 'application/pdf',
        buffer: pdfBytes,
      });
      const pdfUpload = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/resumes' &&
          response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Upload resume', exact: true }).click();
      assert.equal((await pdfUpload).status(), 202);
      const pdfUploadList = await (await page.request.get(`${origin}/api/resumes`)).json();
      const pdfVersion = pdfUploadList.items.find(
        (item: { targetRole: string }) => item.targetRole === 'PDF Test',
      );
      assert.ok(pdfVersion);
      await markBrowserResumeParsed(pdfVersion.id, 'pdf');
      await page
        .getByRole('status')
        .filter({ hasText: 'Resume ready for review.' })
        .waitFor({ timeout: 45000 });
      const pdfFilePath = `/api/resumes/${pdfVersion.id}/file`;
      assert.equal(await originalResumeLink.getAttribute('href'), pdfFilePath);
      const distinctEmail = `pdf-boundary-${engine}@example.test`;
      const pdfBoundaryAuth = new Auth(database);
      await pdfBoundaryAuth.register(distinctEmail, password);
      const distinctSession = await pdfBoundaryAuth.loginSession(distinctEmail, password);
      assert.ok(distinctSession);
      const otherOwnerContext = await browser.newContext();
      try {
        await otherOwnerContext.addCookies([
          {
            name: 'careerscope_v2_session',
            value: distinctSession.accessToken,
            url: origin,
          },
        ]);
        const distinctIdentity = await otherOwnerContext.request.get(`${origin}/api/session`);
        assert.equal(distinctIdentity.status(), 200);
        assert.equal((await distinctIdentity.json()).email, distinctEmail);
        const deniedOriginal = await otherOwnerContext.request.get(`${origin}${pdfFilePath}`);
        assert.equal(deniedOriginal.status(), 404);
        assert.doesNotMatch(deniedOriginal.headers()['content-type'] ?? '', /application\/pdf/);
      } finally {
        await otherOwnerContext.close();
      }
      const pdfResponsePromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === pdfFilePath &&
          response.request().resourceType() === 'fetch',
      );
      const pdfPreviewToggle = page.getByRole('button', {
        name: 'Preview PDF',
        exact: true,
      });
      assert.equal(await pdfPreviewToggle.getAttribute('aria-expanded'), 'false');
      await pdfPreviewToggle.press('Enter');
      const pdfResponse = await pdfResponsePromise;
      assert.equal(pdfResponse.status(), 200);
      assert.match(pdfResponse.headers()['content-type'] ?? '', /^application\/pdf/);
      assert.match(pdfResponse.headers()['cache-control'] ?? '', /no-store/);
      await page.getByText('Page 1 of 2 ready.', { exact: false }).waitFor({ timeout: 20000 });
      const paintedPreview = page.locator('canvas[aria-hidden="true"]:visible');
      assert.ok(
        await paintedPreview.evaluate((canvas: HTMLCanvasElement) => {
          const context = canvas.getContext('2d');
          if (!context || !canvas.width || !canvas.height) return false;
          return context
            .getImageData(0, 0, canvas.width, canvas.height)
            .data.some((channel, index) => index % 4 !== 3 && channel < 240);
        }),
      );
      const pageWidth = await paintedPreview.evaluate((canvas: HTMLCanvasElement) => canvas.width);
      const nextPdfPage = page.getByRole('button', { name: 'Next PDF page' });
      const previousPdfPage = page.getByRole('button', { name: 'Previous PDF page' });
      assert.equal(await previousPdfPage.getAttribute('aria-disabled'), 'true');
      await nextPdfPage.focus();
      await page.keyboard.press('Enter');
      await page.getByText('Page 2 of 2 ready.', { exact: false }).waitFor();
      assert.equal(await nextPdfPage.getAttribute('aria-disabled'), 'true');
      assert.equal(await nextPdfPage.evaluate((button) => document.activeElement === button), true);
      assert.ok(
        (await paintedPreview.evaluate((canvas: HTMLCanvasElement) => canvas.width)) > pageWidth,
        'second page must render with its own landscape dimensions',
      );
      await previousPdfPage.focus();
      await page.keyboard.press('Enter');
      await page.getByText('Page 1 of 2 ready.', { exact: false }).waitFor();
      assert.equal(
        await paintedPreview.evaluate((canvas: HTMLCanvasElement) => canvas.width),
        pageWidth,
      );
      await versionButtons[1]!.click();
      assert.equal(await paintedPreview.count(), 0);
      await page
        .getByRole('status')
        .filter({ hasText: 'Resume ready for review.' })
        .waitFor({ timeout: 45000 });
      assert.equal(await originalResumeLink.getAttribute('href'), originalFilePath);
      await page.getByRole('button', { name: /^PDF Test · Version 1 · Uploaded / }).click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Resume ready for review.' })
        .waitFor({ timeout: 45000 });
      const pdfOriginal = page.waitForEvent('download');
      await originalResumeLink.press('Enter');
      const pdfDownload = await pdfOriginal;
      assert.equal(pdfDownload.suggestedFilename(), 'resume.pdf');
      assert.deepEqual(await readFile((await pdfDownload.path())!), pdfBytes);
      page.once('dialog', (dialog) => dialog.accept());
      await page
        .getByRole('button', { name: /^Delete resume: PDF Test · Version 1 · Uploaded / })
        .click();
      await page
        .getByRole('button', { name: /^PDF Test · Version 1 · Uploaded / })
        .waitFor({ state: 'detached' });
      await page.getByLabel(/Filter resumes by target role/).selectOption('Software Engineer');
      await versionButtons[1]!.click();
      console.log(
        `${engine}: signed-in PDF rendered, selection reset and original PDF bytes matched`,
      );

      const parserResult = await database.pool.query<{
        parsed: { derived?: { fullName?: string } };
      }>(
        `SELECT result.parsed FROM resume_results result
         JOIN resume_uploads upload ON upload.id = result.upload_id
         JOIN users ON users.id = upload.owner_id
         WHERE upload.id = $1 AND result.status = 'parsed'
         LIMIT 1`,
        [firstVersion.id],
      );
      assert.equal(
        parserResult.rows[0]?.parsed.derived?.fullName,
        'Synthetic Candidate',
        `${engine}: isolated parser did not persist the synthetic candidate name`,
      );
      const qualityReport = page.getByRole('region', { name: 'Resume quality check', exact: true });
      await qualityReport.waitFor();
      assert.equal(
        await qualityReport.getByText('Skills', { exact: true }).count(),
        1,
        `${engine}: quality report must name the skills check`,
      );
      assert.equal(
        await qualityReport.getByText('Contact details', { exact: true }).count(),
        1,
        `${engine}: quality report must name the contact check`,
      );
      // The synthetic parse carries an email and a React tech stack, so the
      // contact and skills checks are detected; experience and education are
      // not (asserted below).
      assert.equal(
        await qualityReport.getByText('Detected by parser', { exact: true }).count(),
        2,
        `${engine}: contact and skills detections must be reported from the parser output`,
      );
      assert.equal(
        await qualityReport.getByText('Not detected by parser', { exact: true }).count(),
        2,
        `${engine}: missing parser evidence must be reported without claiming the source lacks it`,
      );
      assert.match(await qualityReport.innerText(), /characters were extracted\./);
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        const resumeOverflow = await page.locator('.resume-section').evaluate((element) => {
          const right = element.getBoundingClientRect().right;
          return {
            scrollWidth: element.scrollWidth,
            clientWidth: element.clientWidth,
            // Report only layout metadata, never the candidate field values or DOM text.
            overflowing: Array.from(element.querySelectorAll('*'))
              .map((node) => ({
                tag: node.tagName,
                overBy: node.getBoundingClientRect().right - right,
              }))
              .filter(({ overBy }) => overBy > 1)
              .slice(0, 10),
          };
        });
        assert.equal(
          resumeOverflow.scrollWidth > resumeOverflow.clientWidth,
          false,
          `${engine} /resume panel overflow at ${width}px: ${JSON.stringify(resumeOverflow)}`,
        );
        if (engine === 'chromium')
          await page.screenshot({
            path: screenshotPath(`resume-${width}.png`),
            fullPage: true,
          });
      }
      const extractedToggle = page
        .locator('.resume-review summary')
        .filter({ hasText: 'Extracted text' });
      await extractedToggle.focus();
      await page.keyboard.press('Enter');
      const extractedText = page
        .locator('.resume-review details[open] > summary + textarea[readonly]')
        .and(page.getByRole('textbox', { name: 'Extracted résumé text' }));
      await extractedText.waitFor();
      assert.equal(
        await extractedToggle.evaluate((element) => document.activeElement === element),
        true,
        `${engine}: opening the disclosure keeps focus on the summary before Tab`,
      );
      await page.keyboard.press('Tab');
      assert.equal(
        await extractedText.evaluate((element) => document.activeElement === element),
        true,
        `${engine}: keyboard Tab must reach the extracted text after expansion`,
      );
      assert.equal(
        await extractedText.evaluate((element) => element.scrollHeight > element.clientHeight),
        true,
        `${engine}: long fixture must overflow the extracted text preview`,
      );
      // A controlled textarea can receive focus with its caret and scroll already at the
      // end. Start inside the range so the keyboard test has room in both directions.
      // The caret must move too: WebKit ties PageDown scrolling to the caret, so with
      // the caret left at the end PageDown cannot advance and scrollTop never changes
      // (CI #1182 timeout at this wait).
      const initialScroll = await extractedText.evaluate((element: HTMLTextAreaElement) => {
        const middle = Math.floor(element.value.length / 2);
        element.setSelectionRange(middle, middle);
        element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
        return element.scrollTop;
      });
      const preview = await extractedText.elementHandle();
      await page.keyboard.press('PageDown');
      await page.waitForFunction(
        ({ element, before }) => document.activeElement === element && element.scrollTop > before,
        { element: preview, before: initialScroll },
      );
      const scrolledDown = await extractedText.evaluate((element) => element.scrollTop);
      await page.keyboard.press('PageUp');
      await page.waitForFunction(
        ({ element, before }) => document.activeElement === element && element.scrollTop < before,
        { element: preview, before: scrolledDown },
      );
      await page.keyboard.press('Shift+Tab');
      assert.equal(
        await extractedToggle.evaluate((element) => document.activeElement === element),
        true,
      );
      await page.keyboard.press('Enter');
      await extractedText.waitFor({ state: 'hidden' });
      const profileEmail = page.locator('input[name="email"]');
      const emailBeforeReview = await profileEmail.inputValue();
      assert.notEqual(emailBeforeReview, 'parsed-only@example.test');
      const checkedDraftFields = page.getByRole('group', {
        name: 'Choose extracted fields for your profile draft',
      });
      const nameProposal = checkedDraftFields.getByRole('checkbox', { name: /^Full name:/ });
      const emailProposal = checkedDraftFields.getByRole('checkbox', { name: /^Email:/ });
      const skillProposal = checkedDraftFields.getByRole('checkbox', { name: /^Skills:/ });
      assert.equal(await emailProposal.isChecked(), true);
      const selectedProposals = checkedDraftFields.getByRole('checkbox', { checked: true });
      assert.equal(await selectedProposals.count(), 3, 'fixture extracts name, email, and skills');
      await nameProposal.uncheck();
      await emailProposal.uncheck();
      await skillProposal.uncheck();
      assert.equal(await selectedProposals.count(), 0, 'no proposal remains selected');
      const openResumeDraft = page.getByRole('button', {
        name: 'Review profile draft',
        exact: true,
      });
      assert.equal(await openResumeDraft.isDisabled(), true);
      await skillProposal.check();
      assert.equal(await openResumeDraft.isEnabled(), true);
      // The retry test made a real local edit; restoring its value does not clear the dirty flag.
      const replaceDraftConfirmation = page.waitForEvent('dialog');
      const openDraft = openResumeDraft.click();
      const confirmation = await replaceDraftConfirmation;
      const message = confirmation.message();
      await confirmation.accept();
      await openDraft;
      assert.equal(message, 'Replace unsaved edits with the resume draft?');
      assert.equal(await profileEmail.inputValue(), emailBeforeReview);
      assert.match(await page.locator('textarea[name="techStack"]').inputValue(), /React/);
      const firstVersionButton = versionButtons[0]!;
      await firstVersionButton.click();
      assert.equal(await firstVersionButton.getAttribute('aria-pressed'), 'true');
      await page
        .getByRole('status')
        .filter({ hasText: 'Resume ready for review.' })
        .waitFor({ timeout: 45000 });
      // Version 1 is worker-parsed from a DOCX without an email address.
      await skillProposal.waitFor({ state: 'visible' });
      assert.equal(await emailProposal.count(), 0, 'version 1 has no extracted email');
      const secondVersionButton = versionButtons[1]!;
      await secondVersionButton.click();
      assert.equal(await secondVersionButton.getAttribute('aria-pressed'), 'true');
      await emailProposal.waitFor({ state: 'visible' });
      assert.equal(
        await emailProposal.isChecked(),
        true,
        'reselecting version 2 resets its prior email opt-out',
      );
      await firstVersionButton.click();
      assert.equal(await firstVersionButton.getAttribute('aria-pressed'), 'true');
      await skillProposal.waitFor({ state: 'visible' });
      assert.equal(await emailProposal.count(), 0, 'correction must start from version 1');
      const correctionDialog = page.waitForEvent('dialog');
      const openCorrection = page
        .getByRole('button', { name: 'Correct extracted fields', exact: true })
        .click();
      const dirtyDraftWarning = await correctionDialog;
      assert.equal(dirtyDraftWarning.message(), 'Replace unsaved edits with the resume draft?');
      await dirtyDraftWarning.accept();
      await openCorrection;
      await page
        .getByRole('heading', { name: 'Review extracted information', exact: true })
        .waitFor();
      assert.match(await page.getByLabel('Correct Skills', { exact: true }).inputValue(), /React/);
      for (const versionNumber of [2]) {
        const versionRow = page
          .locator('.resume-list li')
          .filter({ hasText: `Software Engineer · Version ${versionNumber}` });
        const deleteVersion = versionRow.getByRole('button', {
          name: new RegExp(
            `^Delete resume: Software Engineer · Version ${versionNumber} · Uploaded `,
          ),
        });
        const confirmation = page.waitForEvent('dialog');
        const deleting = deleteVersion.click();
        const dialog = await confirmation;
        await dialog.dismiss();
        await deleting;
        assert.match(dialog.message(), new RegExp(`Software Engineer · Version ${versionNumber}`));
        await versionRow.waitFor({ state: 'visible' });
        page.once('dialog', (dialog) => dialog.accept());
        await deleteVersion.click();
        await versionRow.waitFor({ state: 'detached' });
        assert.equal(
          await firstVersionButton.getAttribute('aria-pressed'),
          'true',
          `${engine}: deleting another resume version must preserve the current selection`,
        );
      }
      await page.waitForFunction(
        (id) =>
          Array.from(document.querySelectorAll<HTMLSelectElement>('select'))
            .flatMap((select) => Array.from(select.options))
            .some(
              (option) =>
                option.value === id && /continue from version 1/i.test(option.textContent ?? ''),
            ),
        firstVersion.versionGroupId,
        { timeout: 45000 },
      );
      await page.getByLabel(/Add as a new version of/).selectOption(firstVersion.versionGroupId);
      await page.getByLabel('Resume file (PDF or DOCX, up to 5 MiB)').setInputFiles({
        name: 'synthetic-v3-after-delete.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        buffer: await archive.generateAsync({ type: 'nodebuffer' }),
      });
      const thirdVersionUpload = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/resumes') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Upload resume', exact: true }).click();
      assert.equal((await thirdVersionUpload).status(), 202);
      const thirdVersionList = await (await page.request.get(`${origin}/api/resumes`)).json();
      const thirdVersion = thirdVersionList.items.find(
        (item: { targetRole: string | null; versionNumber: number }) =>
          item.targetRole === 'Software Engineer' && item.versionNumber === 3,
      );
      assert.ok(
        thirdVersion,
        `${engine}: deleting version 2 must not block or renumber the next append`,
      );
      await markBrowserResumeParsed(thirdVersion.id);
      await page
        .getByRole('status')
        .filter({ hasText: 'Resume ready for review.' })
        .waitFor({ timeout: 45000 });
      const thirdVersionRow = page
        .locator('.resume-list li')
        .filter({ hasText: 'Software Engineer · Version 3' });
      const thirdVersionButton = thirdVersionRow.getByRole('button', {
        name: /^Software Engineer · Version 3 · Uploaded /,
      });
      assert.equal(await thirdVersionButton.getAttribute('aria-pressed'), 'true');
      page.once('dialog', (dialog) => dialog.accept());
      await thirdVersionRow
        .getByRole('button', { name: /^Delete resume: Software Engineer · Version 3 · Uploaded / })
        .click();
      await thirdVersionRow.waitFor({ state: 'detached' });
      await qualityReport.waitFor({ state: 'hidden' });
      await page
        .getByRole('heading', { name: 'Review extracted information', exact: true })
        .waitFor();
      for (const width of [320, 375, 480, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          true,
          `${engine}: resume correction review overflows at ${width}px`,
        );
      }
      await page.setViewportSize({ width: 320, height: 900 });
      const applyResumeFields = page.getByRole('button', {
        name: 'Use selected fields in profile draft',
        exact: true,
      });
      assert.equal(
        await applyResumeFields.isDisabled(),
        true,
        `${engine}: fields were accepted implicitly`,
      );
      await page
        .getByLabel('Correct Full Name', { exact: true })
        .fill('Corrected Synthetic Candidate');
      const acceptedName = page
        .getByRole('group', { name: 'Full Name', exact: true })
        .getByRole('checkbox');
      await acceptedName.focus();
      await page.keyboard.press('Space');
      assert.equal(
        await acceptedName.isChecked(),
        true,
        `${engine}: correction checkbox is not keyboard operable`,
      );
      await page.getByLabel('Correct Skills', { exact: true }).fill(`x`.repeat(121));
      const skillsReview = page.getByRole('group', { name: 'Skills', exact: true });
      await skillsReview.getByLabel('Use this corrected value in my profile draft').check();
      await page
        .getByText('Check the value or entries for Skills and correct the highlighted limits.')
        .waitFor();
      assert.equal(
        await applyResumeFields.isDisabled(),
        true,
        `${engine}: invalid skill correction was allowed to apply`,
      );
      await page
        .getByLabel('Correct Skills', { exact: true })
        .fill('React\nTypeScript\nAccessible interfaces');
      await applyResumeFields.focus();
      await page.keyboard.press('Enter');
      assert.equal(
        await page.getByLabel('Full Name', { exact: true }).inputValue(),
        'Corrected Synthetic Candidate',
        `${engine}: corrected resume field did not populate the profile draft`,
      );
      assert.match(
        await page.locator('textarea[name="techStack"]').inputValue(),
        /Accessible interfaces/,
      );
      await page
        .getByRole('button', { name: /^Software Engineer · Version 1 · Uploaded / })
        .click();
      await page
        .getByRole('status')
        .filter({ hasText: 'Resume ready for review.' })
        .waitFor({ timeout: 45000 });
      const replaceDraftPrompt = page.waitForEvent('dialog');
      const replaceDraftClick = page
        .getByRole('button', { name: 'Correct extracted fields', exact: true })
        .click();
      const replaceDraftDialog = await replaceDraftPrompt;
      assert.equal(replaceDraftDialog.message(), 'Replace unsaved edits with the resume draft?');
      await replaceDraftDialog.accept();
      await replaceDraftClick;
      await page
        .getByRole('heading', { name: 'Review extracted information', exact: true })
        .waitFor();
      const uncommittedCorrection = page.getByLabel('Correct Full Name', { exact: true });
      await uncommittedCorrection.fill('Synthetic Uncommitted Correction');
      const cancelCorrection = page.getByRole('button', { name: 'Cancel review', exact: true });
      page.once('dialog', (dialog) => dialog.dismiss());
      await cancelCorrection.click();
      assert.equal(await uncommittedCorrection.inputValue(), 'Synthetic Uncommitted Correction');
      page.once('dialog', (dialog) => dialog.accept());
      await cancelCorrection.click();
      await page.getByLabel('Full Name', { exact: true }).waitFor();
      assert.deepEqual(await readFirstVersionParse(), initialFirstVersionParse);
      const parsedResume = await database.pool.query<{ id: string }>(
        `SELECT upload.id FROM resume_uploads upload
         JOIN resume_results result ON result.upload_id = upload.id
         WHERE upload.owner_id = $1 AND result.status = 'parsed'
         ORDER BY upload.created_at DESC LIMIT 1`,
        [account.rows[0]!.id],
      );
      assert.ok(parsedResume.rows[0]?.id, `${engine}: parsed resume fixture is missing`);
      assert.equal(await new ProfileRepository(database).get(account.rows[0]!.id), null);
      // First-time profile creation uses guided onboarding. Verify step
      // validation focus, back-navigation preservation, and the actual final
      // submit control before checking the persisted profile.
      await page.locator('form.profile-form').evaluate((form) => {
        form.addEventListener(
          'submit',
          (event) => {
            const submitEvent = event as SubmitEvent;
            window.name = `careerScopeProfileSubmit:${
              (submitEvent.submitter as HTMLElement | null)?.innerText ?? 'implicit'
            }`;
          },
          true,
        );
      });
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      assert.equal(
        await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name),
        'fullName',
        `${engine}: invalid contact step did not focus its first missing field`,
      );
      await page.getByLabel('Full Name', { exact: true }).fill('Saved Synthetic Candidate');
      await page
        .locator('form.profile-form')
        .getByLabel('Email', { exact: true })
        .fill(accountEmail);
      await page
        .locator('form.profile-form')
        .getByLabel('Location', { exact: true })
        .fill('Hyderabad');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByText('Step 2 of 5: Your background', { exact: true }).waitFor();
      await page
        .getByRole('combobox', { name: 'Career stage', exact: true })
        .selectOption('experienced');
      await page.locator('textarea[name="experience"]').fill('Frontend Engineer at Example Co');
      await page.getByText(/changing careers, list transferable skills/i).waitFor();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByText('Step 3 of 5: Job preferences', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Back', exact: true }).click();
      await page.getByText('Step 2 of 5: Your background', { exact: true }).waitFor();
      assert.equal(
        await page.getByRole('combobox', { name: 'Career stage', exact: true }).inputValue(),
        'experienced',
        `${engine}: returning to an earlier onboarding step lost the selected career stage`,
      );
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByText('Step 3 of 5: Job preferences', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      assert.equal(
        await page.evaluate(() => (document.activeElement as HTMLTextAreaElement | null)?.name),
        'titles',
        `${engine}: invalid job-preferences step did not focus its first missing field`,
      );
      await page.locator('textarea[name="titles"]').fill('React Engineer');
      await page.locator('textarea[name="techStack"]').fill('React');
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByText('Step 4 of 5: Application details', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByText('Step 5 of 5: Accessibility', { exact: true }).waitFor();
      assert.equal(
        await page.evaluate(() => window.name),
        '',
        `${engine}: onboarding submitted before the final button was clicked`,
      );
      const finishButton = page.locator('form.profile-form button[type="submit"]');
      assert.equal(
        await finishButton.isEnabled(),
        true,
        `${engine}: finish button was not ready; form submit source: ${await page.evaluate(() => window.name)}`,
      );
      await finishButton.click();
      await page.getByText('Profile saved.', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Save Profile', exact: true }).waitFor();
      const persistedOnboardingProfile = await new ProfileRepository(database).get(
        account.rows[0]!.id,
      );
      assert.deepEqual(
        persistedOnboardingProfile?.profile.candidate.experience,
        ['Frontend Engineer at Example Co'],
        `${engine}: saved onboarding profile must retain the background used by completeness`,
      );
      assert.equal(
        persistedOnboardingProfile?.profile.resumeId,
        null,
        `${engine}: cancelling an unsaved replacement review must clear pending resume provenance`,
      );
      assert.deepEqual(
        persistedOnboardingProfile?.profile.resumeImportFields,
        [],
        `${engine}: cancelling an unsaved replacement review must not attribute unrelated fields`,
      );
      assert.ok(persistedOnboardingProfile);
      await new ProfileRepository(database).save(account.rows[0]!.id, {
        revision: persistedOnboardingProfile.revision,
        profile: {
          ...persistedOnboardingProfile.profile,
          preferences: {
            ...persistedOnboardingProfile.profile.preferences,
            locations: ['Hyderabad, India'],
          },
        },
      });
      await page.reload();
      await firstVersionButton.click();
      assert.equal(await firstVersionButton.getAttribute('aria-pressed'), 'true');
      await page.getByRole('button', { name: 'Correct extracted fields', exact: true }).click();
      await page
        .getByRole('heading', { name: 'Review extracted information', exact: true })
        .waitFor();
      await page
        .getByText('Current saved value: Saved Synthetic Candidate', { exact: true })
        .waitFor();
      await page.getByText(/Selected resume: Software Engineer · Version 1/).waitFor();
      await page.getByText(/If the profile changed elsewhere, the save is rejected/).waitFor();
      await page.getByRole('button', { name: 'Cancel review', exact: true }).click();
      assert.equal(
        await page.getByLabel('Full Name', { exact: true }).inputValue(),
        'Saved Synthetic Candidate',
        `${engine}: cancelling a new review must preserve the previously saved profile`,
      );
      await page.getByRole('button', { name: 'Correct extracted fields', exact: true }).click();
      await page
        .getByRole('heading', { name: 'Review extracted information', exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByRole('button', { name: 'Apply selected values to profile', exact: true })
          .isDisabled(),
        true,
        `${engine}: resume synchronization must require an explicit field choice`,
      );
      const concurrentProject = 'Concurrent profile project\r\nSecond line\rLast line';
      const profileRepository = new ProfileRepository(database);
      const beforeCompetingWrite = await profileRepository.get(account.rows[0]!.id);
      assert.ok(beforeCompetingWrite);
      await profileRepository.save(account.rows[0]!.id, {
        revision: beforeCompetingWrite.revision,
        profile: {
          ...beforeCompetingWrite.profile,
          candidate: {
            ...beforeCompetingWrite.profile.candidate,
            projects: [concurrentProject],
          },
        },
      });
      await page.getByLabel('Correct Full Name', { exact: true }).fill('Do not save this value');
      await page.getByLabel('Use this value to update my profile').nth(0).check();
      await page
        .getByRole('button', { name: 'Apply selected values to profile', exact: true })
        .click();
      const saveConflict = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/profile' &&
          response.request().method() === 'PUT',
      );
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      assert.equal(
        (await saveConflict).status(),
        409,
        `${engine}: a stale resume sync must not save`,
      );
      const afterRejectedSync = await profileRepository.get(account.rows[0]!.id);
      assert.equal(afterRejectedSync?.profile.candidate.fullName, 'Saved Synthetic Candidate');
      assert.deepEqual(afterRejectedSync?.profile.candidate.projects, [concurrentProject]);
      await page.getByRole('button', { name: 'Discard Edits and Reload', exact: true }).click();
      await page.waitForFunction(
        (expectedValue) =>
          document.querySelector<HTMLTextAreaElement>('textarea[name="projects"]')?.value ===
          expectedValue,
        concurrentProject.replace(/\r\n?/g, '\n'),
      );
      await page.getByRole('button', { name: 'Correct extracted fields', exact: true }).click();
      await page
        .getByLabel('Correct Full Name', { exact: true })
        .fill('Corrected Synthetic Candidate');
      await page.getByLabel('Use this value to update my profile').nth(0).check();
      await page
        .getByLabel('Correct Skills', { exact: true })
        .fill('React\nTypeScript\nAccessible interfaces');
      const savedProfileSkillsReview = page.getByRole('group', { name: 'Skills', exact: true });
      await savedProfileSkillsReview.getByLabel('Use this value to update my profile').check();
      await page
        .getByRole('button', { name: 'Apply selected values to profile', exact: true })
        .click();
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await page.getByText('Profile saved.', { exact: true }).waitFor();
      const synchronizedProfile = await new ProfileRepository(database).get(account.rows[0]!.id);
      assert.equal(
        synchronizedProfile?.profile.candidate.fullName,
        'Corrected Synthetic Candidate',
        `${engine}: selected resume value was not saved to the profile`,
      );
      assert.equal(
        synchronizedProfile?.profile.resumeId,
        firstVersion.id,
        `${engine}: saved provenance must identify the exact selected resume version`,
      );
      assert.deepEqual(
        synchronizedProfile?.profile.preferences.locations,
        ['Hyderabad, India'],
        `${engine}: untouched profile entries must not be split by commas`,
      );
      assert.deepEqual(
        synchronizedProfile?.profile.candidate.projects,
        [concurrentProject],
        `${engine}: untouched profile entries must retain CRLF and lone CR bytes`,
      );
      assert.deepEqual(
        synchronizedProfile?.profile.resumeImportFields.sort(),
        ['fullName', 'techStack'],
        `${engine}: synchronized field selection was not retained`,
      );
      await page.goto(`${origin}/dashboard`);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      const completenessPanel = page.locator('section[aria-label="Profile completeness"]');
      await completenessPanel.getByText('Profile completeness 100%', { exact: true }).waitFor();
      await completenessPanel.getByRole('progressbar', { name: 'Profile completeness' }).waitFor();
      assert.equal(
        await completenessPanel.locator('[data-done="true"]').count(),
        5,
        `${engine}: saved onboarding profile must complete each profile-only checklist item`,
      );
      assert.equal(
        await completenessPanel
          .getByRole('progressbar', { name: 'Profile completeness' })
          .getAttribute('aria-valuenow'),
        '100',
        `${engine}: completed profile progressbar must expose the current value`,
      );
      let failedProfileReads = 0;
      await page.route('**/api/profile', async (route) => {
        if (failedProfileReads < 2) {
          failedProfileReads += 1;
          await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
          return;
        }
        await route.continue();
      });
      await page.goto(`${origin}/dashboard`);
      const failedCompletenessPanel = page.locator('section[aria-label="Profile completeness"]');
      await failedCompletenessPanel
        .getByRole('alert')
        .filter({ hasText: 'Could not load your profile completeness.' })
        .waitFor();
      assert.equal(
        failedProfileReads,
        2,
        `${engine}: the error state must follow the two intentionally failed profile reads`,
      );
      assert.equal(
        await failedCompletenessPanel.getByRole('progressbar').count(),
        0,
        `${engine}: failed profile reads must not show a calculated completeness value`,
      );
      await failedCompletenessPanel.getByRole('button', { name: /retry/i }).click();
      await failedCompletenessPanel
        .getByRole('progressbar', { name: 'Profile completeness' })
        .waitFor();
      assert.equal(
        failedProfileReads,
        2,
        `${engine}: retry should recover using the third profile read`,
      );
      assert.equal(
        await failedCompletenessPanel.getByRole('alert').count(),
        0,
        `${engine}: retrying a failed profile read must recover the completeness panel`,
      );
      await page.unroute('**/api/profile');
      errors.splice(
        0,
        errors.length,
        ...errors.filter((error) => !error.startsWith('resource HTTP 503 at /api/profile')),
      );

      assert.equal(
        await page.getByRole('status').filter({ hasText: 'Step ' }).count(),
        0,
        `${engine}: successful save did not leave first-time onboarding mode`,
      );
      const reviewed = await new ProfileRepository(database).get(account.rows[0]!.id);
      // `get` returns null when no profile exists. Three later assertions read
      // `reviewed.revision`; without this the suite would die with a TypeError
      // in the middle of a browser run and look like a UI failure rather than
      // a missing fixture.
      assert.ok(
        reviewed,
        'the reviewed profile must exist before the preparation screen is driven',
      );
      assert.ok(reviewed?.profile.preferences.techStack.includes('React'));
      assert.ok(reviewed?.profile.preferences.techStack.includes('Accessible interfaces'));
      assert.equal(reviewed?.profile.candidate.fullName, 'Corrected Synthetic Candidate');
      assert.equal(reviewed?.profile.resumeId, firstVersion.id);
      assert.deepEqual(
        reviewed?.profile.resumeImportFields.slice().sort(),
        ['fullName', 'techStack'].sort(),
        `${engine}: saved import provenance does not match individually accepted fields`,
      );
      assert.equal(reviewed?.profile.candidate.segment, 'experienced');
      // The sidebar is hidden below 768px and the screenshot loop above left
      // the viewport at 320px, so widen before navigating through it.
      await page.setViewportSize({ width: 1440, height: 900 });
      await sidebarNav.getByRole('link', { name: 'Preparation', exact: true }).click();
      await page.getByRole('heading', { name: 'Interview Practice', exact: true }).waitFor();
      await accessible(page, engine, 'preparation', 'Resume & Interview Prep');
      await page
        .getByText(`Rules-based review | Saved profile revision ${reviewed.revision}`, {
          exact: true,
        })
        .waitFor();
      // Removed provider functionality must not leave an actionable coaching control.
      assert.equal(
        await page.getByRole('button', { name: 'Get AI coaching' }).count(),
        0,
        `${engine} the AI coaching trigger renders while the server reports no AI provider`,
      );
      assert.ok((await page.locator('.preparation-evidence').count()) > 0);
      for (const width of responsiveWidthsEndingAt(1440)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
          true,
        );
        await page.screenshot({
          path: screenshotPath(`preparation-${engine}-${width}.png`),
          fullPage: true,
        });
      }
      await page.route(
        '**/api/preparation',
        (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{}' }),
        { times: 1 },
      );
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await page
        .getByRole('alert')
        .getByText(
          'Could not prepare your review. Showing the last available review. Use Refresh above to try again.',
          { exact: true },
        )
        .waitFor();
      assert.ok(
        await page.getByRole('heading', { name: 'Interview Practice', exact: true }).isVisible(),
        `${engine} must preserve the last available report during a failed refresh`,
      );
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await page.getByRole('heading', { name: 'Interview Practice', exact: true }).waitFor();
      await page.getByRole('button', { name: 'Edit profile', exact: true }).click();
      await page.getByRole('button', { name: /^Delete resume:/ }).waitFor();
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: /^Delete resume:/ }).click();
      await page.getByText('No resumes uploaded.', { exact: true }).waitFor();
      // "Back to Search" returns to the workspace home (/dashboard) now that
      // search is its own route; the search form itself is reached through
      // the shared navigation.
      await settled('profile before back');
      await page.goto(`${origin}/dashboard`);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      await sidebarNav.getByRole('link', { name: 'Jobs', exact: true }).click();
      await page.waitForURL(`${origin}/jobs`);
      await page.getByLabel('Role or technology').fill('React Engineer');
      const matchedSearch = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/searches') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      const matchedRun = (await (await matchedSearch).json()).runId;
      const captured = await database.getSearch(account.rows[0]!.id, matchedRun);
      assert.equal(captured?.profileRevision, reviewed.revision);
      assert.ok(captured?.matchingProfile?.preferences.techStack.includes('React'));
      await database.cancelSearch(account.rows[0]!.id, matchedRun);
      await page
        .getByRole('status')
        .filter({ hasText: /^cancelled$/ })
        .waitFor();
      const securityAuth = new Auth(database);
      const secondSession = await securityAuth.login(accountEmail, password);
      assert.ok(secondSession);
      const deviceSession = await securityAuth.loginSession(
        accountEmail,
        password,
        undefined,
        'Test device',
      );
      assert.ok(deviceSession);
      // Account security is the /settings route behind the shared nav now.
      await sidebarNav.getByRole('link', { name: 'Settings', exact: true }).click();
      await page.getByRole('heading', { name: 'Account security', exact: true }).waitFor();
      const reminderPreference = page.getByRole('checkbox', {
        name: 'Show upcoming interview reminders in CareerScope',
      });
      await reminderPreference.waitFor();
      assert.equal(await reminderPreference.isChecked(), true);
      await page
        .getByText('You are not opted in to optional product updates.', { exact: true })
        .waitFor();
      await page.getByRole('button', { name: 'Opt in to product updates', exact: true }).click();
      await page
        .getByText(/You opted in to optional product updates under version test-marketing-1/)
        .waitFor();
      await page.getByRole('button', { name: 'Withdraw marketing consent', exact: true }).click();
      await page
        .getByText('You are not opted in to optional product updates.', { exact: true })
        .waitFor();
      const activeSessions = page.getByRole('list', { name: 'Active devices and sessions' });
      await activeSessions.getByText('Test device', { exact: true }).waitFor();
      assert.equal(await activeSessions.getByRole('listitem').count(), 3);
      assert.equal(await activeSessions.getByRole('button').count(), 2);
      page.once('dialog', (dialog) => dialog.accept());
      await activeSessions
        .getByRole('button', { name: 'Sign out Test device', exact: true })
        .click();
      await page.getByRole('status').filter({ hasText: 'Test device signed out.' }).waitFor();
      assert.equal(await securityAuth.session(deviceSession.accessToken), null);
      await activeSessions.getByText('Test device', { exact: true }).waitFor({ state: 'detached' });
      assert.equal(await activeSessions.getByRole('listitem').count(), 2);
      page.once('dialog', (dialog) => dialog.dismiss());
      await page.getByRole('button', { name: 'Sign out other sessions', exact: true }).click();
      assert.ok(await securityAuth.session(secondSession));
      let releaseRevocation!: () => void;
      const revocationGate = new Promise<void>((resolve) => {
        releaseRevocation = resolve;
      });
      await page.route(
        '**/api/account/sessions/revoke-others',
        async (route) => {
          await revocationGate;
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'SERVICE_UNAVAILABLE',
              message: 'Synthetic private session detail',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          });
        },
        { times: 1 },
      );
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Sign out other sessions', exact: true }).click();
      try {
        const pendingRevocation = page.getByRole('button', {
          name: 'Signing out other sessions',
          exact: true,
        });
        await pendingRevocation.waitFor();
        // Wait for the disabled state instead of sampling it once: React commits the label and
        // the disabled attribute together, but a one-shot read can race the commit on a slow runner.
        await page.waitForFunction(
          () =>
            Array.from(document.querySelectorAll('button')).some(
              (button) =>
                button.textContent?.includes('Signing out other sessions') === true &&
                button.disabled,
            ),
          undefined,
          { timeout: 10_000 },
        );
        await page.waitForFunction(
          () =>
            Array.from(document.querySelectorAll('button')).some(
              (button) => button.textContent?.trim() === 'Back to search' && button.disabled,
            ),
          undefined,
          { timeout: 10_000 },
        );
      } finally {
        releaseRevocation();
      }
      // CS-13 re-review: filtering on the substring 'Request failed. Please
      // try again.' passed identically before and after the operation name was
      // added — the invisible-substring shape F-1 was raised for. Assert the
      // WHOLE string so removing the "what failed" half fails here too, not
      // only at the type level.
      const revocationAlert = page
        .getByRole('alert')
        .filter({ hasText: 'Request failed. Please try again.' });
      await revocationAlert.waitFor();
      assert.equal(
        (await revocationAlert.innerText()).trim(),
        'Could not sign out other sessions. Request failed. Please try again.',
      );
      assert.equal(
        await page.getByText('Synthetic private session detail', { exact: true }).count(),
        0,
      );
      assert.ok(await securityAuth.session(secondSession));
      assert.equal(
        await page.getByRole('status').filter({ hasText: 'Other sessions signed out.' }).count(),
        0,
      );
      await page.route(
        '**/api/account/sessions/revoke-others',
        (route) => route.fulfill({ status: 429, contentType: 'application/json', body: '{}' }),
        { times: 1 },
      );
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Sign out other sessions', exact: true }).click();
      await page
        .getByRole('alert')
        .filter({ hasText: 'Too many requests. Try again shortly.' })
        .waitFor();
      assert.equal(
        await page
          .getByRole('button', { name: 'Sign out other sessions', exact: true })
          .isEnabled(),
        true,
      );
      assert.ok(await securityAuth.session(secondSession));
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Sign out other sessions', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Other sessions signed out.' }).waitFor();
      assert.equal(await securityAuth.session(secondSession), null);
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
        if (engine === 'chromium')
          await page.screenshot({
            path: screenshotPath(`security-${width}.png`),
            fullPage: true,
          });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await settled('security before back');
      await page.goto(`${origin}/dashboard`);
      // Signed in again: the shared authenticated shell (its greeting heading
      // on /dashboard) is the current proof, replacing the old single-page
      // header's "Account security" button.
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      assert.equal(
        (await new ProfileRepository(database).get(account.rows[0]!.id))?.revision,
        reviewed.revision,
      );
      // Sign out through the shared topbar, which confirms before discarding
      // the session.
      page.once('dialog', (dialog) => dialog.accept());
      await openAccountMenu(page);
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await page.getByRole('heading', { name: 'Select test account', exact: true }).waitFor();
      await selectFixtureAccount('ui@example.test', password);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      await page.setViewportSize({ width: 1440, height: 900 });
      await sidebarNav.getByRole('link', { name: 'Jobs', exact: true }).click();
      await page.waitForURL(`${origin}/jobs`);
      await page
        .getByRole('navigation', { name: 'Search history' })
        .getByRole('button', { name: /^React.*partial/s })
        .click();
      await page.getByRole('heading', { name: 'Senior React Engineer' }).waitFor();
      for (const source of ['Greenhouse', 'Lever', 'Ashby', 'Workable']) {
        const control = page.getByRole('checkbox', { name: source, exact: true });
        await control.check();
        assert.equal(await control.isChecked(), true);
        await control.uncheck();
      }
      const resultResponse = await page.request.get(`${origin}/api/searches/${search.id}`);
      assert.equal(resultResponse.status(), 200);
      const resultBody = await resultResponse.json();
      assert.equal(resultBody.status, 'partial');
      await page
        .getByText('Partial results. Some sources did not finish.', { exact: true })
        .waitFor();
      await page
        .getByRole('list', { name: 'Source outcomes' })
        .getByText('Himalayas: 1 accepted; permission review pending', { exact: true })
        .waitFor();
      assert.equal(
        await page.getByRole('button', { name: 'Retry failed sources', exact: true }).count(),
        0,
      );
      assert.equal(
        await page
          .getByRole('button', { name: 'Run again with current profile', exact: true })
          .count(),
        0,
        'archived runs with unavailable sources must not offer a fresh search',
      );
      assert.equal(resultBody.jobs[0].data.title, 'Scored React Engineer');
      const scoredMatch = resultBody.jobs[0].data.match;
      assert.ok(scoredMatch);
      assert.deepEqual([...scoredMatch.matchedSkills].sort(), ['React', 'TypeScript']);
      assert.deepEqual(scoredMatch.missingSkills, ['PostgreSQL']);
      assert.equal(resultBody.jobs[1].data.match, null);
      await page.getByText('Not scored', { exact: true }).waitFor();
      const scoredHeading = page.getByRole('heading', {
        name: 'Scored React Engineer',
        exact: true,
      });
      const scoredJobCard = page.locator('details.job').filter({ has: scoredHeading });
      await scoredHeading.click();
      const scoredEvidence = scoredJobCard.getByRole('region', { name: 'Match evidence' });
      await scoredEvidence.waitFor();
      const observationDates = scoredJobCard
        .locator('p')
        .filter({ hasText: 'First seen in your searches:' });
      await observationDates.waitFor();
      assert.equal(await observationDates.locator('time[datetime]').count(), 2);
      assert.match(await observationDates.innerText(), /Last seen in your searches:/);
      await scoredJobCard
        .getByText(
          'The posting date was reported as newer in a later search. This does not confirm a new vacancy.',
          { exact: true },
        )
        .waitFor();
      for (const [label, skills] of [
        ['Matched Skills', scoredMatch.matchedSkills],
        ['Missing Skills', scoredMatch.missingSkills],
      ] as const) {
        const skillRow = scoredEvidence
          .locator('dl.match-skills > div')
          .filter({ has: page.getByText(label, { exact: true }) });
        // 7.08: skills render under Required/Preferred labels, not one list.
        for (const skill of skills) {
          await skillRow
            .getByText(new RegExp(skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
            .first()
            .waitFor();
        }
      }
      // 7.03: the experience dimension shows its reason, not just a score.
      await scoredEvidence
        .getByText('Your 4 years sit inside the 3–5 year ask', { exact: true })
        .waitFor();
      // CS-18 copy: the low-confidence flag now explains itself instead of
      // reading "Limited Description" (match-evidence.tsx) — the assertion
      // text was stale, the behaviour it checks is unchanged.
      await page
        .getByText('Limited description — score capped, treat as low-confidence', { exact: true })
        .waitFor();
      await page.getByText('Do Not Apply', { exact: true }).waitFor();
      const feedbackReason = scoredJobCard.getByLabel('Report a posting issue');
      const feedbackForm = scoredJobCard.locator('form.job-feedback');
      const feedbackStatus = feedbackForm.getByRole('status');
      await feedbackForm.evaluate((element) => {
        element.setAttribute('data-feedback-identity', 'before-save');
      });
      await feedbackStatus.evaluate((element) => {
        element.setAttribute('data-feedback-status-identity', 'before-save');
      });
      const priorFeedbackReason = resultBody.jobs[0].feedbackReason;
      const firstFeedbackReason =
        priorFeedbackReason === 'suspicious' ? 'irrelevant' : 'suspicious';
      await feedbackReason.selectOption(firstFeedbackReason);
      const firstFeedbackResponse = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/search-jobs/${resultBody.jobs[0].id}/feedback`) &&
          response.request().method() === 'PUT',
      );
      await scoredJobCard
        .getByRole('button', {
          name: priorFeedbackReason ? 'Update feedback' : 'Send feedback',
          exact: true,
        })
        .click();
      const firstFeedbackResult = await firstFeedbackResponse;
      assert.equal(firstFeedbackResult.status(), 200);
      assert.deepEqual(firstFeedbackResult.request().postDataJSON(), {
        reason: firstFeedbackReason,
      });
      assert.deepEqual(await firstFeedbackResult.json(), {
        reason: firstFeedbackReason,
        reportedForReview: firstFeedbackReason === 'suspicious',
      });
      await scoredJobCard
        .getByRole('status')
        .filter({
          hasText:
            firstFeedbackReason === 'suspicious'
              ? 'Your report was sent for review.'
              : 'Your feedback was recorded.',
        })
        .waitFor();
      assert.equal(await feedbackForm.getAttribute('data-feedback-identity'), 'before-save');
      assert.equal(
        await feedbackStatus.getAttribute('data-feedback-status-identity'),
        'before-save',
      );
      assert.equal(await feedbackReason.inputValue(), firstFeedbackReason);
      let feedbackRows = await database.pool.query(
        'SELECT owner_id, job_id, reason FROM job_feedback WHERE owner_id = $1 AND job_id = $2',
        [ownerId, resultBody.jobs[0].id],
      );
      assert.deepEqual(feedbackRows.rows, [
        { owner_id: ownerId, job_id: resultBody.jobs[0].id, reason: firstFeedbackReason },
      ]);
      const secondFeedbackReason = firstFeedbackReason === 'suspicious' ? 'incorrect' : 'duplicate';
      await feedbackReason.selectOption(secondFeedbackReason);
      const secondFeedbackResponse = page.waitForResponse(
        (response) =>
          response.url().includes(`/api/search-jobs/${resultBody.jobs[0].id}/feedback`) &&
          response.request().method() === 'PUT',
      );
      await scoredJobCard.getByRole('button', { name: 'Update feedback', exact: true }).click();
      const secondFeedbackResult = await secondFeedbackResponse;
      assert.equal(secondFeedbackResult.status(), 200);
      assert.deepEqual(secondFeedbackResult.request().postDataJSON(), {
        reason: secondFeedbackReason,
      });
      assert.deepEqual(await secondFeedbackResult.json(), {
        reason: secondFeedbackReason,
        reportedForReview: false,
      });
      await scoredJobCard
        .getByRole('status')
        .filter({ hasText: 'Your feedback was recorded.' })
        .waitFor();
      assert.equal(await feedbackForm.getAttribute('data-feedback-identity'), 'before-save');
      assert.equal(
        await feedbackStatus.getAttribute('data-feedback-status-identity'),
        'before-save',
      );
      assert.equal(await feedbackReason.inputValue(), secondFeedbackReason);
      feedbackRows = await database.pool.query(
        'SELECT owner_id, job_id, reason FROM job_feedback WHERE owner_id = $1 AND job_id = $2',
        [ownerId, resultBody.jobs[0].id],
      );
      assert.deepEqual(feedbackRows.rows, [
        { owner_id: ownerId, job_id: resultBody.jobs[0].id, reason: secondFeedbackReason },
      ]);
      assert.equal(
        (await database.pool.query('SELECT id FROM job_feedback WHERE owner_id = $1', [ownerId]))
          .rowCount,
        1,
        'changing feedback updates the existing owner/job row instead of creating a duplicate',
      );
      assert.equal(
        (
          await database.pool.query(
            `SELECT id FROM moderation_cases
             WHERE reporter_id = $1 AND subject_type = 'job' AND reason = 'suspicious'`,
            [ownerId],
          )
        ).rowCount,
        firstFeedbackReason === 'suspicious' ? 1 : 0,
        'only a suspicious report opens a moderation case, and changing the reason later does not duplicate or withdraw it',
      );
      await page.getByText('Senior React Engineer', { exact: true }).click();
      const noDateChangeCard = page
        .locator('details.job')
        .filter({ hasText: 'Senior React Engineer' });
      assert.equal(
        await noDateChangeCard.getByText(/The posting date was reported as newer/).count(),
        0,
      );
      assert.equal(
        await page
          .locator('details.job')
          .filter({ hasText: 'Senior React Engineer' })
          .getByRole('link', { name: 'Remote OK', exact: true })
          .getAttribute('href'),
        'https://remoteok.com/remote-jobs/synthetic',
      );
      assert.equal(
        await page.getByRole('link', { name: 'Himalayas', exact: true }).getAttribute('href'),
        'https://himalayas.app/jobs/synthetic',
      );
      await page
        .getByText('Build accessible interfaces using React and TypeScript.', { exact: true })
        .waitFor();
      assert.equal(
        await page
          .locator('details')
          .filter({ hasText: 'Senior React Engineer' })
          .getByRole('link', { name: 'Open Posting' })
          .getAttribute('href'),
        'https://example.test/apply',
      );
      const paginatedJobs = Array.from({ length: 45 }, (_, index) => {
        const job = structuredClone(resultBody.jobs[0]);
        job.id = randomUUID();
        job.data.title = `${job.data.title} Pagination fixture ${index + 1}`;
        return job;
      });
      const paginationTitlePrefix = resultBody.jobs[0].data.title;
      await page.route(`**/api/searches/${search.id}`, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ...resultBody, jobs: paginatedJobs }),
        }),
      );
      await page.reload();
      await page.getByText('Page 1 of 3', { exact: true }).waitFor();
      assert.equal(await page.locator('details.job').count(), 20);
      await page
        .getByText(`${paginationTitlePrefix} Pagination fixture 1`, { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByText(`${paginationTitlePrefix} Pagination fixture 21`, { exact: true })
          .count(),
        0,
      );
      const pageNavigation = page.getByRole('navigation', {
        name: 'Search result pages',
        exact: true,
      });
      const nextPageButton = pageNavigation.getByRole('button', {
        name: 'Next page',
        exact: true,
      });
      await nextPageButton.focus();
      await page.keyboard.press('Enter');
      await page.getByText('Page 2 of 3', { exact: true }).waitFor();
      assert.equal(
        await pageNavigation.getByText('Page 2 of 3', { exact: true }).getAttribute('aria-live'),
        'polite',
      );
      assert.equal(
        await nextPageButton.evaluate((element) => document.activeElement === element),
        true,
        `${engine}: keyboard focus remains on Next after paging`,
      );
      await page
        .getByText(`${paginationTitlePrefix} Pagination fixture 21`, { exact: true })
        .waitFor();
      assert.equal(
        await page
          .getByText(`${paginationTitlePrefix} Pagination fixture 1`, { exact: true })
          .count(),
        0,
      );
      await nextPageButton.press('Enter');
      await page.getByText('Page 3 of 3', { exact: true }).waitFor();
      assert.equal(await page.locator('details.job').count(), 5);
      await page
        .getByText(`${paginationTitlePrefix} Pagination fixture 45`, { exact: true })
        .waitFor();
      const previousPageButton = pageNavigation.getByRole('button', {
        name: 'Previous page',
        exact: true,
      });
      assert.equal(await nextPageButton.isDisabled(), true);
      assert.equal(
        await pageNavigation
          .getByText('Page 3 of 3', { exact: true })
          .evaluate((element) => document.activeElement === element),
        true,
        `${engine}: keyboard focus moves to the page status at the last boundary`,
      );
      await page.keyboard.press('Shift+Tab');
      assert.equal(
        await previousPageButton.evaluate((element) => document.activeElement === element),
        true,
        `${engine}: Previous is reachable from status using Shift+Tab`,
      );
      await page.keyboard.press('Enter');
      await page.getByText('Page 2 of 3', { exact: true }).waitFor();
      assert.equal(
        await previousPageButton.evaluate((element) => document.activeElement === element),
        true,
        `${engine}: keyboard focus remains on Previous after paging`,
      );
      await page.keyboard.press('Enter');
      await page.getByText('Page 1 of 3', { exact: true }).waitFor();
      assert.equal(await previousPageButton.isDisabled(), true);
      assert.equal(
        await pageNavigation
          .getByText('Page 1 of 3', { exact: true })
          .evaluate((element) => document.activeElement === element),
        true,
        `${engine}: keyboard focus moves to the page status at the first boundary`,
      );
      await page.keyboard.press('Tab');
      assert.equal(
        await nextPageButton.evaluate((element) => document.activeElement === element),
        true,
        `${engine}: Next is reachable from status using Tab`,
      );
      await page.keyboard.press('Enter');
      await page.getByText('Page 2 of 3', { exact: true }).waitFor();
      await page.keyboard.press('Enter');
      await page.getByText('Page 3 of 3', { exact: true }).waitFor();
      await page.getByLabel('Filter results').fill('No matching pagination fixture');
      await page.getByText('No matching jobs', { exact: true }).waitFor();
      assert.equal(await page.locator('details.job').count(), 0);
      assert.equal(await page.getByText('Page 3 of 3', { exact: true }).count(), 0);
      await page.getByLabel('Filter results').fill('');
      await page.getByText('Page 1 of 3', { exact: true }).waitFor();
      assert.equal(await page.locator('details.job').count(), 20);

      // A second run must start on page 1 rather than inheriting page 3 from
      // the first run. Switching back also starts the original run at page 1.
      await nextPageButton.click();
      await page.getByText('Page 2 of 3', { exact: true }).waitFor();
      await nextPageButton.click();
      await page.getByText('Page 3 of 3', { exact: true }).waitFor();
      const historyResponse = await page.request.get(`${origin}/api/searches`);
      assert.equal(historyResponse.status(), 200);
      const historyBody = (await historyResponse.json()) as {
        items: Array<{
          id: string;
          status: string;
          createdAt: string;
          request: { query: string };
        }>;
      };
      assert.ok(Array.isArray(historyBody.items));
      const originalRun = historyBody.items.find((item) => item.id === search.id);
      assert.ok(originalRun, 'the original pagination search is present in history');
      const originalRunForHistory = {
        ...originalRun,
        request: { ...originalRun.request, query: 'Original pagination run' },
      };
      const isolatedRunId = randomUUID();
      const isolatedRun = {
        ...originalRun,
        id: isolatedRunId,
        request: { ...originalRun.request, query: 'Pagination state isolation' },
        createdAt: new Date(Date.now() + 1000).toISOString(),
      };
      const isolatedJobs = paginatedJobs.map((job, index) => {
        const isolatedJob = structuredClone(job);
        isolatedJob.id = randomUUID();
        isolatedJob.data.title = `${paginationTitlePrefix} Isolated run ${index + 1}`;
        return isolatedJob;
      });
      await page.route('**/api/searches', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: [isolatedRun, originalRunForHistory] }),
        }),
      );
      await page.route(`**/api/searches/${isolatedRunId}`, (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ...resultBody,
            id: isolatedRunId,
            request: { ...resultBody.request, query: 'Pagination state isolation' },
            jobs: isolatedJobs,
          }),
        }),
      );
      await page.reload();
      await page.getByText('Page 1 of 3', { exact: true }).waitFor();
      const historyNavigation = page.getByRole('navigation', {
        name: 'Search history',
        exact: true,
      });
      // Anchored: the per-run delete button's accessible name also contains
      // the query ("Delete this search: Pagination state isolation").
      const isolatedRunButton = historyNavigation.getByRole('button', {
        name: /^Pagination state isolation/,
      });
      await isolatedRunButton.waitFor();
      const originalPaginationUrl = page.url();
      const filterResults = page.getByLabel('Filter results');
      await filterResults.fill('Pagination fixture');
      await nextPageButton.press('Enter');
      await page.getByText('Page 2 of 3', { exact: true }).waitFor();
      await isolatedRunButton.press('Enter');
      await page.waitForURL((url) => url.searchParams.get('run') === isolatedRunId);
      await page.getByText(`${paginationTitlePrefix} Isolated run 1`, { exact: true }).waitFor();
      await page.getByText('Page 1 of 3', { exact: true }).waitFor();
      assert.equal(await filterResults.inputValue(), '');
      assert.equal(await page.locator('details.job').count(), 20);
      // Do not interact with B's filter or pagination. It must not be necessary
      // to overwrite the state cell to reset A after browser Back.
      await page.goBack();
      await page.waitForURL(originalPaginationUrl);
      await page
        .getByText(`${paginationTitlePrefix} Pagination fixture 1`, { exact: true })
        .waitFor();
      await page.getByText('Page 1 of 3', { exact: true }).waitFor();
      assert.equal(await filterResults.inputValue(), '');

      await nextPageButton.press('Enter');
      await page.getByText('Page 2 of 3', { exact: true }).waitFor();
      await isolatedRunButton.press('Enter');
      await page.getByText(`${paginationTitlePrefix} Isolated run 1`, { exact: true }).waitFor();
      await historyNavigation
        .getByRole('button', { name: /^Original pagination run/ })
        .press('Enter');
      await page.getByText('Page 1 of 3', { exact: true }).waitFor();
      assert.equal(await page.locator('details.job').count(), 20);
      await page
        .getByText(`${paginationTitlePrefix} Pagination fixture 1`, { exact: true })
        .waitFor();
      assert.equal(
        await page.getByText(`${paginationTitlePrefix} Isolated run 1`, { exact: true }).count(),
        0,
      );

      await page.evaluate(() => localStorage.setItem('careerscope:interface-language', 'te'));
      await page.reload();
      await page.getByRole('navigation', { name: 'శోధన ఫలితాల పేజీలు', exact: true }).waitFor();
      await page.getByText('పేజీ 1 లో 3', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'తదుపరి పేజీ', exact: true }).press('Enter');
      await page.getByText('పేజీ 2 లో 3', { exact: true }).waitFor();
      await page.evaluate(() => localStorage.setItem('careerscope:interface-language', 'hi'));
      await page.reload();
      await page.getByRole('navigation', { name: 'खोज परिणाम पृष्ठ', exact: true }).waitFor();
      await page.getByText('पृष्ठ 1 में से 3', { exact: true }).waitFor();
      await page.evaluate(() => localStorage.setItem('careerscope:interface-language', 'en'));
      await page.unroute('**/api/searches');
      await page.unroute(`**/api/searches/${isolatedRunId}`);
      await page.unroute(`**/api/searches/${search.id}`);
      await page.reload();
      await page.getByRole('heading', { name: 'Senior React Engineer' }).waitFor();
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} ${width}px overflow`,
        );
        const exportBounds = await page
          .getByRole('button', { name: 'Download all results as JSON', exact: true })
          .boundingBox();
        assert.ok(
          exportBounds && exportBounds.x >= 0 && exportBounds.x + exportBounds.width <= width,
        );
        if (engine === 'chromium')
          await page.screenshot({
            path: screenshotPath(`workspace-${width}.png`),
            fullPage: true,
          });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.unroute(`**/api/searches/${search.id}`);
      await page.reload();
      await page.getByRole('heading', { name: 'Senior React Engineer' }).waitFor();
      await page.getByLabel('Filter results').fill('NoSuchCompany');
      // CS-13's shared EmptyState renders its title as a styled <p>, not a
      // heading (it is embedded at varying heading depths), so this checks
      // the real empty-filter state — title and its actionable description —
      // rather than the pre-CS-13 heading that no longer exists.
      await page.getByText('No matching jobs', { exact: true }).waitFor();
      await page
        .getByText('Nothing in this search matches your filter. Try clearing it.', { exact: true })
        .waitFor();
      const exportButton = page.getByRole('button', {
        name: 'Download all results as JSON',
        exact: true,
      });
      const exportStarted = page.waitForRequest((request) =>
        request.url().endsWith(`/searches/${search.id}/export`),
      );
      let releaseExport!: () => void;
      const exportGate = new Promise<void>((resolve) => {
        releaseExport = resolve;
      });
      await page.route(
        '**/api/searches/*/export',
        async (route) => {
          await exportGate;
          await route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'SERVICE_UNAVAILABLE',
              message: 'Synthetic export outage',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          });
        },
        { times: 1 },
      );
      await exportButton.click();
      await exportStarted;
      await exportButton.and(page.locator(':disabled')).waitFor();
      releaseExport();
      // CS-13 criterion 2: an error must say WHAT FAILED and offer a next
      // action, never a bare message. This asserts the full string rather than
      // the generic tail, so reverting to a bare `{error.message}` fails here.
      await page
        .getByRole('alert')
        .getByText(
          'Could not export this search. The service is temporarily unavailable. Please try again shortly.',
          {
            exact: true,
          },
        )
        .waitFor();
      assert.equal(await exportButton.isEnabled(), true);
      const downloaded = page.waitForEvent('download');
      await exportButton.focus();
      await page.keyboard.press('Enter');
      const download = await downloaded;
      assert.equal(download.suggestedFilename(), `careerscope-search-${search.id}.json`);
      assert.equal(await download.failure(), null);
      const downloadedPath = await download.path();
      assert.ok(downloadedPath);
      const exported = JSON.parse(await readFile(downloadedPath, 'utf8'));
      assert.deepEqual(Object.keys(exported).sort(), [
        'jobs',
        'request',
        'runId',
        'schemaVersion',
        'sourceOutcomes',
        'status',
      ]);
      assert.equal(exported.status, 'partial');
      assert.deepEqual(exported.sourceOutcomes, sourceOutcomes);
      const sourceHistory = page.getByRole('region', { name: 'Recent source outcomes' });
      await sourceHistory.getByText('Remote OK', { exact: true }).waitFor();
      await sourceHistory
        .getByRole('listitem')
        .filter({ has: page.getByText('Remote OK', { exact: true }) })
        .getByText('Latest collection time: 0 ms', { exact: true })
        .waitFor();
      assert.equal(
        await sourceHistory
          .getByRole('listitem')
          .filter({ has: page.getByText('Himalayas', { exact: true }) })
          .getByText(/Latest collection time/)
          .count(),
        0,
      );
      await sourceHistory
        .getByText(
          'Based on your last 50 searches; this does not show live provider availability.',
          {
            exact: true,
          },
        )
        .waitFor();
      await sourceHistory
        .getByRole('listitem')
        .filter({ has: page.getByText('Himalayas', { exact: true }) })
        .getByText(/permission pending/)
        .first()
        .waitFor();
      assert.equal(exported.schemaVersion, 1);
      assert.equal(exported.runId, search.id);
      assert.deepEqual(exported.request.sources, ['himalayas', 'remoteok']);
      assert.deepEqual(
        exported.jobs,
        resultBody.jobs.map((job: { data: unknown }) => job.data),
      );
      await download.delete();
      await page.getByText('Download started.', { exact: true }).waitFor();
      await page
        .getByText(
          'Could not export this search. The service is temporarily unavailable. Please try again shortly.',
          { exact: true },
        )
        .waitFor({ state: 'hidden' });
      // An expiry the server actually agrees with: CS-6's shared shell
      // re-checks the session on `/`, so a *synthetic* 401 against a session
      // that is still valid server-side would simply bounce straight back to
      // /dashboard and prove nothing. Removing the session row makes the
      // export request 401 for real, which is the case this check exists for.
      await database.pool.query('DELETE FROM sessions WHERE owner_id = $1', [ownerId]);
      const errorsBeforeExpiry = errors.length;
      await exportButton.click();
      await page.getByRole('heading', { name: 'Select test account', exact: true }).waitFor();
      await selectFixtureAccount('ui@example.test', password);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      // The Jobs page polls /api/searches every 5 seconds, so a poll that lands in the expiry window
      // gets the same real 401 as the export request. The shell must route it through the shared
      // expiry handler, which the waits above prove. Allow exactly one such poll here and no other
      // /api/searches 401 anywhere in the journey.
      const expiryWindow = errors.splice(errorsBeforeExpiry);
      let pollExpiries = 0;
      for (const error of expiryWindow) {
        if (error === 'resource HTTP 401 at /api/searches' && pollExpiries === 0) {
          pollExpiries += 1;
          continue;
        }
        errors.push(error);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await sidebarNav.getByRole('link', { name: 'Jobs', exact: true }).click();
      await page.waitForURL(`${origin}/jobs`);
      await page
        .getByRole('navigation', { name: 'Search history' })
        .getByRole('button', { name: /^React.*partial/s })
        .click();
      await page.getByLabel('Filter results').fill('');
      await page.getByLabel('Role or technology').fill('TypeScript');
      await page.getByRole('checkbox', { name: 'Greenhouse', exact: true }).uncheck();
      assert.equal(
        await page.getByRole('button', { name: 'Search', exact: true }).isDisabled(),
        true,
      );
      await page.getByRole('checkbox', { name: 'Greenhouse', exact: true }).check();
      await page.getByRole('checkbox', { name: 'Lever', exact: true }).check();
      const submitted = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/searches') && response.request().method() === 'POST',
      );
      const progressStream = page.waitForResponse(
        (response) =>
          response.url().includes('/api/searches/') && response.url().endsWith('/events'),
      );
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      const submission = await submitted;
      assert.equal(submission.status(), 202);
      const submittedId = (await submission.json()).runId;
      assert.deepEqual((await database.getSearch(ownerId, submittedId))?.request.sources, [
        'greenhouse',
        'lever',
      ]);
      await page.getByText('Search in progress', { exact: true }).waitFor();
      assert.equal((await progressStream).status(), 200);
      // The publisher can mark the durable outbox row as published before the
      // browser assertion runs. Read by aggregate id instead of depending on
      // it still appearing in the pending-only unpublished() queue.
      const startedCommandResult = await database.pool.query<{ command: unknown }>(
        `SELECT command FROM outbox_events
         WHERE command->>'aggregateId' = $1 AND command->>'type' = 'search.collect'
         ORDER BY created_at DESC LIMIT 1`,
        [submittedId],
      );
      const startedCommand = commandSchema.parse(startedCommandResult.rows[0]?.command);
      const startedFence = await database.claim(startedCommand.id);
      assert.ok(startedFence);
      assert.equal(await database.startSearch(startedCommand, startedFence), true);
      await page
        .locator('.result-toolbar .status')
        .filter({ hasText: /^running$/ })
        .waitFor({ timeout: 5000 });
      assert.equal(await exportButton.count(), 0);
      const cancellation = page.getByRole('button', { name: 'Cancel search', exact: true });
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
        const bounds = await cancellation.boundingBox();
        assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
        if (engine === 'chromium')
          await page.screenshot({
            path: screenshotPath(`cancel-${width}.png`),
            fullPage: true,
          });
      }
      page.once('dialog', (dialog) => dialog.dismiss());
      await cancellation.click();
      await page.getByText('Search in progress', { exact: true }).waitFor();
      assert.equal(await cancellation.isEnabled(), true);
      await page.route(
        '**/api/searches/*/cancel',
        (route) =>
          route.fulfill({
            status: 503,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'SERVICE_UNAVAILABLE',
              message: 'Synthetic cancellation outage',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          }),
        { times: 1 },
      );
      page.once('dialog', (dialog) => dialog.accept());
      await cancellation.click();
      await page
        .getByText('The service is temporarily unavailable. Please try again shortly.', {
          exact: true,
        })
        .waitFor();
      await page.getByText('Search in progress', { exact: true }).waitFor();
      assert.equal(await cancellation.isEnabled(), true);
      page.once('dialog', (dialog) => dialog.accept());
      const cancelledDetail = waitForSearchStatusResponse(submittedId, 'cancelled');
      const cancelledList = page.waitForResponse(async (response) => {
        if (
          response.request().method() !== 'GET' ||
          response.url() !== `${origin}/api/searches` ||
          response.status() !== 200
        )
          return false;
        // Same evicted-body race as waitForSearchStatusResponse: keep waiting.
        let body: { items: { id: string; status: string }[] };
        try {
          body = await response.json();
        } catch {
          return false;
        }
        return body.items.some(
          (run: { id: string; status: string }) =>
            run.id === submittedId && run.status === 'cancelled',
        );
      });
      await cancellation.click();
      await Promise.all([cancelledDetail, cancelledList]);
      await page
        .getByRole('status')
        .filter({ hasText: /^cancelled$/ })
        .waitFor();
      assert.equal(await cancellation.count(), 0);
      assert.equal((await database.getSearch(ownerId, submittedId))?.status, 'cancelled');
      // Both refreshed read models and durable state now prove cancellation.
      // An obsolete request for another selected run is not a persistence gate.
      await page.reload();
      await page
        .getByLabel('Search sources', { exact: true })
        .getByText('Greenhouse + Lever', { exact: true })
        .waitFor();
      await page
        .getByRole('status')
        .filter({ hasText: /^cancelled$/ })
        .waitFor();
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
      }
      assert.equal(
        (
          await database.pool.query('SELECT id FROM search_runs WHERE owner_id = $1 AND id <> $2', [
            ownerId,
            search.id,
          ])
        ).rowCount! > 0,
        true,
      );
      await page
        .getByRole('navigation', { name: 'Search history' })
        .getByRole('button', { name: /^React.*partial/s })
        .click();
      await page.getByRole('heading', { name: 'Senior React Engineer', exact: true }).click();
      const savedJob = page.locator('details.job').filter({ hasText: 'Senior React Engineer' });
      // 8.11 mobile job cards: at each phone width the opened card itself —
      // not just the page around it — must stay inside the viewport with its
      // company, title, location and match summary readable and its Save /
      // posting actions reachable. Emulated widths only; real-device
      // verification remains open (see traceability 8.11).
      for (const width of mobileViewportWidths) {
        await page.setViewportSize({ width, height: 900 });
        await assertNoMobilePageOverflow(page, `${engine} 8.11 mobile job card`, width);
        assert.equal(
          await savedJob.evaluate((element) => (element as HTMLDetailsElement).open),
          true,
          `${engine} 8.11 job card is not open at ${width}px`,
        );
        await assertMobileElement(savedJob, `${engine} 8.11 mobile job card`, width);
        await assertMobileElement(
          savedJob.locator('summary'),
          `${engine} 8.11 card summary`,
          width,
          {
            minHeight: 44,
          },
        );
        await assertMobileElement(
          savedJob.getByRole('heading', { name: 'Senior React Engineer', exact: true }),
          `${engine} 8.11 card title`,
          width,
        );
        await assertMobileElement(
          savedJob.locator('.company'),
          `${engine} 8.11 card company`,
          width,
        );
        await assertMobileElement(
          savedJob.locator('.location'),
          `${engine} 8.11 card location`,
          width,
        );
        await assertMobileElement(
          savedJob.locator('.job-match'),
          `${engine} 8.11 card match summary`,
          width,
        );
        await assertMobileElement(
          savedJob.getByRole('button', { name: 'Save Job', exact: true }),
          `${engine} 8.11 card Save Job action`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          savedJob.getByRole('link', { name: 'Open Posting', exact: true }),
          `${engine} 8.11 card posting link`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          savedJob.locator('.job-links a').first(),
          `${engine} 8.11 card source link`,
          width,
          { minHeight: 44 },
        );
      }
      await page.setViewportSize({ width: 320, height: 900 });
      await page.route(
        '**/api/leads',
        (route) =>
          route.request().method() === 'POST'
            ? route.fulfill({
                status: 503,
                contentType: 'application/json',
                body: JSON.stringify({
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Synthetic lead outage',
                  requestId: '00000000-0000-4000-8000-000000000000',
                }),
              })
            : route.continue(),
        { times: 1 },
      );
      await savedJob.getByRole('button', { name: 'Save Job', exact: true }).click();
      // CS-13 criterion 2: SaveJob's inline error must name what failed, not
      // just relay the transport message. Asserting the full string means a
      // regression to a bare `{error.message}` fails here.
      await savedJob
        .getByText(
          'Could not save this job. The service is temporarily unavailable. Please try again shortly.',
          { exact: true },
        )
        .waitFor();
      const leadCreated = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/leads') && response.request().method() === 'POST',
      );
      await savedJob.getByRole('button', { name: 'Save Job', exact: true }).click();
      const leadResult = await leadCreated;
      assert.equal(leadResult.status(), 200);
      const leadId = (await leadResult.json()).id;
      await savedJob.getByRole('button', { name: 'Open Saved Lead', exact: true }).click();
      await page.getByRole('heading', { name: 'Saved Leads', exact: true }).waitFor();
      // Forensic audit F-1a/F-2: "Open Saved Lead" must land on the lead it
      // just saved, identified by id — not on the bare list. Both halves are
      // asserted: the id reaches the URL, and the destination actually opens
      // that lead (its details panel is present with no list click at all).
      await page.waitForURL(`${origin}/saved?lead=${leadId}`);
      const openedLead = page.getByRole('article', { name: 'Lead details' });
      await openedLead.waitFor();
      await openedLead.getByText('Senior React Engineer', { exact: true }).first().waitFor();
      assert.equal(
        await page
          .getByRole('navigation', { name: 'Saved lead list' })
          .getByRole('button', { name: /Senior React Engineer/ })
          .getAttribute('aria-current'),
        'true',
        `${engine} /saved?lead= did not open the lead it was given`,
      );
      await page
        .getByRole('navigation', { name: 'Saved lead list' })
        .getByRole('button', { name: /Senior React Engineer/ })
        .click();
      // 9.14 mobile application workflow (saved surface): at each phone
      // width the lead list entry, the opened lead, and every control the
      // workflow needs next — posting link, status, record-application,
      // archive, tags and notes — must stay inside the viewport at a usable
      // touch size. Emulated widths only; real-device verification of the
      // full workflow remains open (see traceability 9.14).
      for (const width of mobileViewportWidths) {
        await page.setViewportSize({ width, height: 900 });
        await assertNoMobilePageOverflow(page, `${engine} 9.14 saved workflow`, width);
        await assertMobileElement(
          page
            .getByRole('navigation', { name: 'Saved lead list' })
            .getByRole('button', { name: /Senior React Engineer/ }),
          `${engine} 9.14 saved lead list entry`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(openedLead, `${engine} 9.14 lead details`, width);
        await assertMobileElement(
          openedLead.getByRole('link', { name: 'Open job posting' }).first(),
          `${engine} 9.14 open posting action`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          openedLead.getByRole('combobox', { name: 'Status' }),
          `${engine} 9.14 status control`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          openedLead.getByRole('button', { name: 'Record application', exact: true }),
          `${engine} 9.14 record application action`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          openedLead.getByRole('button', { name: 'Archive in CareerScope', exact: true }),
          `${engine} 9.14 archive action`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          openedLead.getByLabel('Comma-separated tags'),
          `${engine} 9.14 tags field`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          openedLead.locator('textarea[name="notes"]'),
          `${engine} 9.14 notes field`,
          width,
          { minHeight: 44 },
        );
      }
      await page.setViewportSize({ width: 320, height: 900 });
      // The primary CTA keeps its existing destination. Each recorded source
      // should also stay visible after saving without being a live availability claim.
      const leadDetails = page.getByRole('article', { name: 'Lead details' });
      const postingHrefs = await leadDetails
        .getByRole('link', { name: 'Open job posting' })
        .evaluateAll((elements) => elements.map((element) => element.getAttribute('href')));
      assert.ok(
        postingHrefs.length > 0,
        `${engine} saved lead details exposes no posting link at all`,
      );
      assert.deepEqual([...new Set(postingHrefs)], ['https://himalayas.app/jobs/synthetic']);
      const leadRepository = new LeadRepository(database);
      const linkedLead = await leadRepository.get(ownerId, leadId);
      assert.equal(linkedLead?.status, 'saved');
      const leadJobDetails = leadDetails.getByRole('region', { name: 'Job details' });
      const assertSavedPostingSources = async () => {
        const sourceList = leadJobDetails.getByRole('list', { name: 'Recorded posting sources' });
        const expectedLinks = [
          ['Himalayas', 'https://himalayas.app/jobs/synthetic'],
          ['Remote OK', 'https://remoteok.com/remote-jobs/synthetic'],
        ];
        assert.equal(await sourceList.getByRole('link').count(), expectedLinks.length);
        for (const [name, href] of expectedLinks) {
          const link = sourceList.getByRole('link', { name, exact: true });
          assert.equal(await link.getAttribute('href'), href);
          assert.equal(await link.getAttribute('target'), '_blank');
          assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
        }
      };
      await assertSavedPostingSources();
      // 6.06: the liveness label and its honest wording come from the
      // en/te/hi catalogue; English is asserted here, parity in locale tests.
      await leadJobDetails.getByText('Application link check', { exact: true }).waitFor();
      await leadJobDetails.getByText('Not checked', { exact: true }).waitFor();
      // Seed only this synthetic saved lead; no liveness worker or external link is used for this check.
      await leadRepository.recordLivenessCheck(ownerId, leadId, 'stale');
      const seededCheckedAt = (await leadRepository.get(ownerId, leadId))?.livenessCheckedAt;
      assert.ok(seededCheckedAt);
      await page.reload();
      await page.waitForURL(`${origin}/saved?lead=${leadId}`);
      await leadJobDetails
        .getByText('Application URL returned not found at the last check.', { exact: false })
        .waitFor();
      await assertSavedPostingSources();
      const checkedAt = await leadJobDetails.locator('time').getAttribute('datetime');
      assert.equal(checkedAt, seededCheckedAt.toISOString());
      assert.deepEqual(
        [
          ...new Set(
            await leadDetails
              .getByRole('link', { name: 'Open job posting' })
              .evaluateAll((links) => links.map((link) => link.getAttribute('href'))),
          ),
        ],
        ['https://himalayas.app/jobs/synthetic'],
        `${engine}: a historical link observation must not hide or change the posting link`,
      );
      const postingUrl = 'https://himalayas.app/jobs/synthetic';
      const interceptPosting = (route: import('playwright').Route) =>
        route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: '<!doctype html><title>Synthetic destination</title><p>Synthetic external destination</p>',
        });
      await page.context().route(postingUrl, interceptPosting);
      const externalPostingLink = leadDetails
        .getByRole('link', { name: 'Open job posting' })
        .first();
      assert.equal(await externalPostingLink.getAttribute('target'), '_blank');
      assert.match((await externalPostingLink.getAttribute('rel')) ?? '', /\bnoopener\b/);
      const destinationOpened = page.waitForEvent('popup');
      await externalPostingLink.click();
      const destination = await destinationOpened;
      await destination.waitForURL(postingUrl);
      await destination.getByText('Synthetic external destination', { exact: true }).waitFor();
      await destination.close();
      assert.equal(
        (await leadRepository.get(ownerId, leadId))?.status,
        'saved',
        `${engine}: opening the external destination changed application status`,
      );
      await openedLead.getByLabel('Comma-separated tags').fill('audit, preserve');
      // Application journey (20.05): recording an application is
      // candidate-confirmed only. Declining the confirmation opens no
      // evidence form and changes nothing in durable state (no auto-apply);
      // accepting it below is the candidate's own report, never a
      // CareerScope submission.
      page.once('dialog', (dialog) => dialog.dismiss());
      await openedLead.getByRole('combobox', { name: 'Status' }).selectOption('applied');
      assert.equal(
        (await leadRepository.get(ownerId, leadId))?.status,
        'saved',
        `${engine}: declining the application confirmation must not change the status`,
      );
      assert.equal(
        await openedLead.getByRole('heading', { name: 'Record your application' }).count(),
        0,
        `${engine}: declining the application confirmation must not open the evidence form`,
      );
      page.once('dialog', (dialog) => dialog.accept());
      await openedLead.getByRole('combobox', { name: 'Status' }).selectOption('applied');
      // The lead article hosts several forms (stage, email text, tags,
      // notes); scope to the record-application form by its heading so
      // element-level assertions are not strict-mode ambiguous (CI run
      // 51633111592: locator('form') resolved to 5 elements).
      const evidenceForm = openedLead
        .locator('form')
        .filter({ has: page.getByRole('heading', { name: 'Record your application' }) });
      await evidenceForm.getByRole('heading', { name: 'Record your application' }).waitFor();
      await evidenceForm.getByLabel('Application method', { exact: true }).fill('Employer website');
      const confirmationSelect = evidenceForm
        .locator('label')
        .filter({ hasText: 'Did you receive a confirmation?' })
        .locator('select');
      assert.equal(await confirmationSelect.count(), 1);
      await confirmationSelect.selectOption('received');
      await evidenceForm
        .getByLabel('Evidence source (optional)', { exact: true })
        .fill('Synthetic candidate report');
      const confidenceSelect = evidenceForm
        .locator('label')
        .filter({ hasText: 'Your confidence in this record' })
        .locator('select');
      assert.equal(await confidenceSelect.count(), 1);
      await confidenceSelect.selectOption('medium');
      // 9.14 (record-application form): the evidence form the mobile
      // workflow opens must itself fit each phone width with every field
      // and its submit action reachable, before it is submitted below.
      for (const width of mobileViewportWidths) {
        await page.setViewportSize({ width, height: 900 });
        await assertNoMobilePageOverflow(page, `${engine} 9.14 record application form`, width);
        await assertMobileElement(evidenceForm, `${engine} 9.14 evidence form`, width);
        await assertMobileElement(
          evidenceForm.getByLabel('Application method', { exact: true }),
          `${engine} 9.14 application method field`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          evidenceForm.getByLabel('Date and time you applied', { exact: true }),
          `${engine} 9.14 applied-at field`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(confirmationSelect, `${engine} 9.14 confirmation field`, width, {
          minHeight: 44,
        });
        await assertMobileElement(
          evidenceForm.getByLabel('Evidence source (optional)', { exact: true }),
          `${engine} 9.14 evidence source field`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(confidenceSelect, `${engine} 9.14 confidence field`, width, {
          minHeight: 44,
        });
        await assertMobileElement(
          evidenceForm.getByRole('button', { name: 'Record I applied', exact: true }),
          `${engine} 9.14 record applied action`,
          width,
          { minHeight: 44 },
        );
      }
      await page.setViewportSize({ width: 320, height: 900 });
      assert.match(
        (await openedLead.textContent()) ?? '',
        /This records your report only\. CareerScope does not submit the application or verify an employer response\./,
      );
      const applicationRecorded = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}`) && response.request().method() === 'PUT',
      );
      await evidenceForm.getByRole('button', { name: 'Record I applied', exact: true }).click();
      const applicationResponse = await applicationRecorded;
      assert.equal(applicationResponse.status(), 200);
      const applicationRecord = await applicationResponse.json();
      assert.equal(applicationRecord.status, 'applied');
      assert.equal(applicationRecord.applicationEvidence.method, 'Employer website');
      assert.equal(applicationRecord.applicationEvidence.source, 'Synthetic candidate report');
      assert.deepEqual(applicationRecord.tags, ['audit', 'preserve']);
      const failedInterviewList = `${origin}/api/leads/${leadId}/interviews`;
      injectedInterviewFailure = { url: failedInterviewList, pending: 0 };
      let failedInterviewReads = 0;
      let allowInterviewRead = false;
      await page.route(failedInterviewList, async (route) => {
        if (route.request().method() !== 'GET' || allowInterviewRead || !injectedInterviewFailure) {
          await route.continue();
          return;
        }
        failedInterviewReads++;
        injectedInterviewFailure.pending++;
        await route.fulfill({ status: 503, json: { message: 'Synthetic list unavailable' } });
      });
      await page.goto(`${origin}/applications`);
      await page.waitForURL(`${origin}/applications`);
      await page.getByRole('heading', { name: 'Applications', exact: true }).waitFor();
      // Follow-up queue (9.10): the dated next-actions section renders from
      // the analytics payload below the tracked applications.
      await page.getByRole('heading', { name: 'Follow-up queue', exact: true }).waitFor();
      await page
        .getByRole('navigation', { name: 'Saved lead list' })
        .getByRole('button', { name: /Senior React Engineer/ })
        .click();
      const applicationDetails = page.getByRole('article', { name: 'Lead details' });
      await applicationDetails
        .getByText('Candidate reports receiving confirmation', { exact: true })
        .waitFor();
      // 9.14 (applications surface): the recorded application must remain
      // operable at each phone width — list entry, details, status control
      // and export action inside the viewport at a usable touch size.
      for (const width of mobileViewportWidths) {
        await page.setViewportSize({ width, height: 900 });
        await assertNoMobilePageOverflow(page, `${engine} 9.14 applications workflow`, width);
        await assertMobileElement(
          page
            .getByRole('navigation', { name: 'Saved lead list' })
            .getByRole('button', { name: /Senior React Engineer/ }),
          `${engine} 9.14 application list entry`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(applicationDetails, `${engine} 9.14 application details`, width);
        await assertMobileElement(
          applicationDetails.getByRole('combobox', { name: 'Status' }),
          `${engine} 9.14 application status control`,
          width,
          { minHeight: 44 },
        );
        await assertMobileElement(
          page.getByRole('link', { name: 'Export applications CSV' }),
          `${engine} 9.14 applications export action`,
          width,
          { minHeight: 44 },
        );
      }
      await page.setViewportSize({ width: 320, height: 900 });
      // Contextual interview drawer (17.10): opened from the lead detail,
      // focus moves in, Tab stays trapped, Escape closes and focus returns
      // to the trigger; reopening hosts the same organizer.
      const interviewDrawerTrigger = applicationDetails.getByRole('button', {
        name: 'Interview rounds',
        exact: true,
      });
      await interviewDrawerTrigger.click();
      const interviewDrawer = page.getByRole('dialog', {
        name: 'Interview rounds for this application',
      });
      await interviewDrawer.waitFor();
      assert.equal(await interviewDrawer.getAttribute('aria-modal'), 'true');
      assert.equal(
        await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
        'Close interview rounds',
        `${engine}: drawer must move focus to its close button on open`,
      );
      await page.keyboard.press('Shift+Tab');
      assert.equal(
        await page.evaluate(
          () =>
            document.querySelector('[role="dialog"]')?.contains(document.activeElement) ?? false,
        ),
        true,
        `${engine}: Shift+Tab from the first control must stay inside the drawer`,
      );
      await page.keyboard.press('Escape');
      await interviewDrawer.waitFor({ state: 'detached' });
      assert.equal(
        await page.evaluate(() => document.activeElement?.textContent?.trim()),
        'Interview rounds',
        `${engine}: Escape must close the drawer and restore focus to the trigger`,
      );
      await interviewDrawerTrigger.click();
      await interviewDrawer.waitFor();
      const interviewOrganizer = applicationDetails.getByRole('region', {
        name: 'Interview organizer',
      });
      await interviewOrganizer.getByRole('heading', { name: 'Interview rounds' }).waitFor();
      const interviewReadError = interviewOrganizer
        .getByRole('alert')
        .filter({ hasText: 'Could not load interview rounds.' });
      await interviewReadError.waitFor();
      assert.ok(failedInterviewReads > 0, 'interview GET must have hit the failing route');
      assert.equal(await interviewOrganizer.getByText('No interview rounds added yet.').count(), 0);
      allowInterviewRead = true;
      injectedInterviewFailure = undefined;
      await interviewReadError
        .getByRole('button', { name: 'Retry interview rounds' })
        .press('Enter');
      await interviewOrganizer.getByText('No interview rounds added yet.').waitFor();
      assert.equal(await interviewReadError.count(), 0);
      await page.unroute(failedInterviewList);
      await interviewOrganizer.getByRole('button', { name: 'Add round' }).click();
      const interviewForm = interviewOrganizer.locator('form');
      await interviewForm.getByLabel('Round name').fill('Technical interview');
      await interviewForm.getByLabel('Date and time').fill('2030-05-10T15:00');
      await interviewForm.getByLabel('Time zone (IANA)').fill('Asia/Kolkata');
      await interviewForm.getByLabel('Format').selectOption('video');
      await interviewForm.getByLabel('Status').selectOption('scheduled');
      await interviewForm.getByRole('button', { name: 'Add contact' }).click();
      await interviewForm.getByLabel('Name', { exact: true }).fill('Synthetic interviewer');
      await interviewForm.getByLabel('Role', { exact: true }).fill('Engineering');
      await interviewForm
        .getByRole('textbox', { name: 'New preparation item' })
        .fill('Review system design notes');
      await interviewForm.getByRole('button', { name: 'Add item' }).click();
      await interviewForm.getByLabel('Reminder time (optional)').fill('2030-05-10T14:00');
      await interviewForm.getByLabel('Notes', { exact: true }).fill('Prepare examples.');
      assert.match(
        (await interviewOrganizer.textContent()) ?? '',
        /push notifications are not sent/i,
      );
      // Interview-create failure journey (20.12): a 503 on save names the
      // failure, keeps every typed field for retry, and creates no round —
      // never a false success. The retry below is the same form, unchanged.
      injectedInterviewFailure = { url: failedInterviewList, pending: 0 };
      let failedInterviewCreates = 0;
      const failInterviewCreate = async (route: import('playwright').Route) => {
        if (route.request().method() !== 'POST' || !injectedInterviewFailure) {
          await route.continue();
          return;
        }
        failedInterviewCreates++;
        injectedInterviewFailure.pending++;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            code: 'SERVICE_UNAVAILABLE',
            message: 'Synthetic interview outage',
            requestId: '00000000-0000-4000-8000-000000000000',
          }),
        });
      };
      await page.route(failedInterviewList, failInterviewCreate);
      await interviewForm.getByRole('button', { name: 'Save round' }).click();
      await interviewOrganizer.getByText('Could not save this interview round.').waitFor();
      assert.equal(
        failedInterviewCreates,
        1,
        `${engine}: interview POST must hit the failing route`,
      );
      assert.equal(
        await interviewForm.getByLabel('Round name').inputValue(),
        'Technical interview',
      );
      assert.equal(
        await interviewForm.locator('textarea').first().inputValue(),
        'Prepare examples.',
        `${engine}: a failed interview save must keep the typed notes for retry`,
      );
      assert.equal(
        (
          await database.pool.query(
            'SELECT id FROM interview_rounds WHERE owner_id = $1 AND lead_id = $2',
            [ownerId, leadId],
          )
        ).rowCount,
        0,
        `${engine}: a failed interview save must not create a round`,
      );
      await page.unroute(failedInterviewList, failInterviewCreate);
      const interviewCreated = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}/interviews`) &&
          response.request().method() === 'POST',
      );
      await interviewForm.getByRole('button', { name: 'Save round' }).click();
      const interviewCreateResponse = await interviewCreated;
      assert.equal(interviewCreateResponse.status(), 200);
      const createdRound = await interviewCreateResponse.json();
      assert.equal(createdRound.title, 'Technical interview');
      assert.equal(createdRound.timeZone, 'Asia/Kolkata');
      assert.equal(createdRound.startsAt, '2030-05-10T09:30:00.000Z');
      assert.equal(createdRound.contacts[0].name, 'Synthetic interviewer');
      assert.equal(createdRound.checklist[0].label, 'Review system design notes');
      assert.equal(createdRound.notes, 'Prepare examples.');
      assert.ok(createdRound.reminderAt);
      await database.pool.query(
        `UPDATE interview_rounds
         SET reminder_at = now() - interval '1 minute'
         WHERE owner_id = $1 AND id = $2`,
        [ownerId, createdRound.id],
      );
      assert.equal(await publishDueInterviewReminders(database), 1);
      const notificationToggle = page.locator('summary[aria-label^="Notifications"]');
      await notificationToggle.waitFor({ state: 'visible' });
      const notificationsResponse = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/notifications') && response.request().method() === 'GET',
      );
      await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
      const notificationResult = await notificationsResponse;
      assert.equal(notificationResult.status(), 200);
      const notificationBody = await notificationResult.json();
      assert.equal(
        notificationBody.items.length,
        1,
        `The authenticated UI owner did not receive the due reminder: ${JSON.stringify(notificationBody)}`,
      );
      assert.equal(notificationBody.unreadCount, 1);
      const notificationPanel = page.getByRole('region', { name: 'Notifications' });
      await page.waitForFunction(
        () =>
          document
            .querySelector('summary[aria-label^="Notifications"]')
            ?.getAttribute('aria-label') === 'Notifications, 1 unread',
      );
      await notificationToggle.click();
      await notificationPanel.getByText('You have an upcoming interview round.').waitFor();
      const notificationText = (await notificationPanel.textContent()) ?? '';
      assert.equal(notificationText.includes('Synthetic interviewer'), false);
      assert.equal(notificationText.includes('Prepare examples.'), false);

      // Reproduce the mutation/read race: capture an unread snapshot before
      // the PUT, delay delivering that response to the browser, then require
      // the post-mutation refresh to replace it with the current read state.
      await notificationToggle.click();
      await settled('notification panel close before mutation race');
      if (notificationLifecycleOnly) {
        assert.deepEqual(
          errors.filter((error) => !expectedAuthenticatedJourneyConsoleErrors.has(error)),
          [],
          'focused Chromium journey produced an unexpected runtime error',
        );
        assert.deepEqual(await unhandledRejections(page), []);
        await page.unrouteAll({ behavior: 'wait' });
        process.stdout.write(
          'Chromium focused notification panel close before mutation race: PASS; later browser scenarios were not run\n',
        );
        break;
      }
      let heldNotificationReads = 0;
      let releaseStaleNotificationRead!: () => void;
      let resolveStaleNotificationReadFetched!: () => void;
      const staleNotificationReadGate = new Promise<void>((resolve) => {
        releaseStaleNotificationRead = resolve;
      });
      let rejectStaleNotificationReadFetched!: (error: Error) => void;
      const staleNotificationReadFetched = new Promise<void>((resolve, reject) => {
        resolveStaleNotificationReadFetched = resolve;
        rejectStaleNotificationReadFetched = reject;
      });
      const holdStaleNotificationRead = async (route: import('playwright').Route) => {
        if (route.request().method() !== 'GET') return route.fallback();
        heldNotificationReads += 1;
        if (heldNotificationReads === 1) {
          try {
            const staleResponse = await route.fetch({ timeout: 15000 });
            const staleBody = (await staleResponse.json()) as {
              items: unknown[];
              unreadCount: number;
            };
            assert.ok(
              Array.isArray(staleBody.items),
              'the stale response must retain the notification items',
            );
            assert.equal(
              staleBody.unreadCount,
              1,
              'the held response must predate the read mutation',
            );
            resolveStaleNotificationReadFetched();
            await staleNotificationReadGate;
            await route.fulfill({
              status: staleResponse.status(),
              contentType: 'application/json',
              body: JSON.stringify(staleBody),
            });
          } catch (error) {
            rejectStaleNotificationReadFetched(
              error instanceof Error
                ? error
                : new Error('Could not capture the stale notification response'),
            );
            throw error;
          }
          return;
        }
        await route.fallback();
      };
      try {
        await page.route('**/api/notifications', holdStaleNotificationRead);
        await notificationToggle.click();
        await staleNotificationReadFetched;
        const markReadResponse = page.waitForResponse(
          (response) =>
            response.url().includes('/api/notifications/') &&
            response.url().endsWith('/read') &&
            response.request().method() === 'PUT',
        );
        await notificationPanel.getByRole('button', { name: 'Mark as read' }).click();
        assert.equal((await markReadResponse).status(), 204);
        releaseStaleNotificationRead();
        await page.waitForFunction(
          () =>
            document
              .querySelector('summary[aria-label^="Notifications"]')
              ?.getAttribute('aria-label') === 'Notifications',
        );
        await settled('notification post-mutation refresh');
      } finally {
        releaseStaleNotificationRead();
        await page.unroute('**/api/notifications', holdStaleNotificationRead);
      }
      assert.equal(
        heldNotificationReads,
        2,
        `${engine}: successful mark-read must issue one refresh after the older read settles`,
      );
      await notificationToggle.click();
      await interviewOrganizer.getByText('Technical interview', { exact: true }).waitFor();
      await interviewOrganizer
        .getByText('To do: Review system design notes', { exact: true })
        .waitFor();
      await interviewOrganizer.getByRole('button', { name: 'Edit round' }).click();
      const editInterviewForm = interviewOrganizer.locator('form');
      await editInterviewForm
        .getByRole('textbox', { name: /^Notes/ })
        .fill('Unsaved practice notes');
      await database.pool.query(
        `UPDATE interview_rounds SET revision = revision + 1, title = $1
         WHERE owner_id = $2 AND id = $3`,
        ['Technical interview updated', ownerId, createdRound.id],
      );
      // The browser fixture uses a one-second query stale time; fire the same visibility
      // event React Query handles when the candidate returns to this tab.
      await page.waitForFunction(
        () => {
          window.dispatchEvent(new Event('visibilitychange'));
          return Array.from(document.querySelectorAll('h3')).some(
            (heading) => heading.textContent === 'Technical interview updated',
          );
        },
        undefined,
        { polling: 250 },
      );
      await editInterviewForm.getByText(/This round changed while you were editing/).waitFor();
      assert.equal(
        await editInterviewForm.getByRole('textbox', { name: /^Notes/ }).inputValue(),
        'Unsaved practice notes',
      );
      assert.equal(
        await editInterviewForm.getByRole('button', { name: 'Save round' }).isDisabled(),
        true,
      );
      await editInterviewForm.getByRole('button', { name: 'Cancel' }).click();
      await interviewOrganizer.getByRole('button', { name: 'Edit round' }).click();
      await editInterviewForm.getByLabel('Status').selectOption('completed');
      const interviewUpdated = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/interviews/${createdRound.id}`) &&
          response.request().method() === 'PUT',
      );
      await editInterviewForm.getByRole('button', { name: 'Save round' }).click();
      assert.equal((await interviewUpdated).status(), 200);
      await interviewOrganizer.getByText('completed', { exact: true }).waitFor();
      assert.equal(
        (await leadRepository.get(ownerId, leadId))?.status,
        'applied',
        `${engine}: interview completion must not synthesize a lifecycle transition`,
      );
      await page.reload();
      await page
        .getByRole('navigation', { name: 'Saved lead list' })
        .getByRole('button', { name: /Senior React Engineer/ })
        .click();
      await page
        .getByRole('article', { name: 'Lead details' })
        .getByRole('button', { name: 'Interview rounds', exact: true })
        .click();
      const persistedOrganizer = page
        .getByRole('article', { name: 'Lead details' })
        .getByRole('region', { name: 'Interview organizer' });
      await persistedOrganizer.getByText('Technical interview updated', { exact: true }).waitFor();
      await persistedOrganizer.getByText('completed', { exact: true }).waitFor();
      await page.getByRole('button', { name: 'Close interview rounds' }).click();
      await page
        .getByRole('dialog', { name: 'Interview rounds for this application' })
        .waitFor({ state: 'detached' });
      // Application → interview → outcome (20.05): the same lead saved above,
      // recorded as applied by the candidate, and taken through a completed
      // interview round now records its outcome. The transition is
      // candidate-confirmed only: declining the confirmation changes
      // nothing in durable state (no auto-apply, no silent transition),
      // and accepting it persists the offer outcome with the original
      // application evidence intact.
      page.once('dialog', (dialog) => dialog.dismiss());
      await applicationDetails.getByRole('combobox', { name: 'Status' }).selectOption('offer');
      assert.equal(
        (await leadRepository.get(ownerId, leadId))?.status,
        'applied',
        `${engine}: declining the outcome confirmation must not change the status`,
      );
      await page.reload();
      await page
        .getByRole('navigation', { name: 'Saved lead list' })
        .getByRole('button', { name: /Senior React Engineer/ })
        .click();
      await applicationDetails.waitFor();
      page.once('dialog', (dialog) => dialog.accept());
      const outcomeRecorded = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}`) && response.request().method() === 'PUT',
      );
      await applicationDetails.getByRole('combobox', { name: 'Status' }).selectOption('offer');
      const outcomeResponse = await outcomeRecorded;
      assert.equal(outcomeResponse.status(), 200);
      assert.equal((await outcomeResponse.json()).status, 'offer');
      const outcomeLead = await leadRepository.get(ownerId, leadId);
      assert.equal(outcomeLead?.status, 'offer', `${engine}: outcome must persist as offer`);
      assert.equal(
        outcomeLead?.applicationEvidence?.method,
        'Employer website',
        `${engine}: recording an outcome must keep the application evidence`,
      );
      for (const width of responsiveWidthsEndingAt(1440)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} application outcome surface overflows horizontally at ${width}px`,
        );
      }
      // The journey ends in the candidate's own export: the CSV download
      // carries this lead's outcome row and evidence, with no internal ids.
      const applicationsDownload = page.waitForEvent('download');
      await page.getByRole('link', { name: 'Export applications CSV' }).click();
      const applicationsCsvDownload = await applicationsDownload;
      assert.equal(applicationsCsvDownload.suggestedFilename(), 'careerscope-applications.csv');
      assert.equal(await applicationsCsvDownload.failure(), null);
      const applicationsCsvPath = await applicationsCsvDownload.path();
      assert.ok(applicationsCsvPath);
      const applicationsCsv = await readFile(applicationsCsvPath, 'utf8');
      const [csvHeader, ...csvRows] = applicationsCsv.trim().split('\r\n');
      assert.match(csvHeader ?? '', /"Job title".*"Application status"/);
      const outcomeRow = csvRows.find((row) => row.includes('"Senior React Engineer"'));
      assert.ok(outcomeRow, `${engine}: applications CSV must contain the journey lead`);
      assert.match(outcomeRow, /"offer"/);
      assert.match(outcomeRow, /"Employer website","received","medium"/);
      assert.equal(
        applicationsCsv.includes(leadId) || applicationsCsv.includes(ownerId),
        false,
        `${engine}: applications CSV must not expose internal ids`,
      );
      await applicationsCsvDownload.delete();
      await page.once('dialog', (dialog) => dialog.accept());
      const archiveApplication = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}`) && response.request().method() === 'PUT',
      );
      await applicationDetails.getByRole('button', { name: 'Archive in CareerScope' }).click();
      assert.equal((await archiveApplication).status(), 200);
      assert.equal((await leadRepository.get(ownerId, leadId))?.status, 'archived');
      assert.equal(
        (await leadRepository.get(ownerId, leadId))?.applicationEvidence?.method,
        'Employer website',
      );
      await page.goto(`${origin}/saved?lead=${leadId}`);
      await page.getByRole('heading', { name: 'Saved Leads', exact: true }).waitFor();
      const archivedTab = page.getByRole('button', { name: 'Archived', exact: true });
      const archivedRow = page
        .getByRole('navigation', { name: 'Saved lead list' })
        .getByRole('button', { name: /Senior React Engineer/ });
      await archivedRow.waitFor();
      assert.equal(await archivedTab.getAttribute('aria-pressed'), 'true');
      assert.equal(await archivedRow.getAttribute('aria-current'), 'true');
      const archivedDetails = page.getByRole('article', { name: 'Lead details' });
      await archivedDetails.getByText('Employer website', { exact: true }).waitFor();
      await page.once('dialog', (dialog) => dialog.accept());
      const restoreApplication = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}`) && response.request().method() === 'PUT',
      );
      await archivedDetails.getByRole('button', { name: 'Restore Lead' }).click();
      assert.equal((await restoreApplication).status(), 200);
      assert.equal((await leadRepository.get(ownerId, leadId))?.status, 'saved');
      assert.equal(
        (await leadRepository.get(ownerId, leadId))?.applicationEvidence?.method,
        'Employer website',
      );
      await page.goto(`${origin}/saved?lead=${leadId}`);
      await page.getByRole('heading', { name: 'Saved Leads', exact: true }).waitFor();
      await openedLead.getByText('Senior React Engineer', { exact: true }).first().waitFor();
      const notes = page.getByRole('textbox', { name: 'Notes', exact: true });
      await notes.fill(`Private synthetic ${engine} notes`);
      page.once('dialog', (dialog) => dialog.dismiss());
      await page.getByRole('button', { name: 'Back to search', exact: true }).click();
      assert.equal(await notes.inputValue(), `Private synthetic ${engine} notes`);
      const notesSaved = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}`) && response.request().method() === 'PUT',
      );
      const refreshedLeads = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/leads?status=saved') && response.status() === 200,
      );
      const refreshedHistory = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}/history`) && response.status() === 200,
      );
      await page.getByRole('button', { name: 'Save Notes', exact: true }).click();
      assert.equal((await notesSaved).status(), 200);
      // Both refetches must have completed — asserted on the resolved
      // responses themselves. `Response.finished()` was used here before and
      // was observed hanging indefinitely against the proxied dev server
      // (it takes no timeout, so it stalled the entire suite rather than
      // failing); the predicates above already require a 200.
      assert.equal((await refreshedLeads).status(), 200);
      assert.equal((await refreshedHistory).status(), 200);
      const tags = page.getByRole('textbox', { name: 'Comma-separated tags', exact: true });
      assert.equal(await tags.getAttribute('maxlength'), '790');
      const maximumCodePointTag = '🙂'.repeat(32);
      await tags.fill(`Target role, ${maximumCodePointTag}, Remote`);
      const tagsSaved = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}`) && response.request().method() === 'PUT',
      );
      const tagsHistory = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}/history`) && response.status() === 200,
      );
      await page.getByRole('button', { name: 'Save Tags', exact: true }).click();
      assert.equal((await tagsSaved).status(), 200);
      assert.equal((await tagsHistory).status(), 200);
      // Exercise the shared editor on its applications surface, where tag
      // editing is unavailable: saving notes must leave the existing tags
      // untouched rather than sending them as an attempted tag mutation.
      const taggedLead = await leadRepository.get(ownerId, leadId);
      assert.ok(taggedLead?.applicationEvidence);
      await leadRepository.update(ownerId, leadId, {
        revision: taggedLead.revision,
        notes: taggedLead.notes,
        status: 'applied',
      });
      await page.goto(`${origin}/applications?lead=${leadId}`);
      const applicationLead = page.getByRole('article', { name: 'Lead details' });
      await applicationLead.waitFor();
      await page
        .getByRole('textbox', { name: 'Notes', exact: true })
        .fill(`Private synthetic ${engine} notes updated after application`);
      const appliedNoteSaved = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}`) && response.request().method() === 'PUT',
      );
      await page.getByRole('button', { name: 'Save Notes', exact: true }).click();
      const appliedNoteResponse = await appliedNoteSaved;
      assert.equal(appliedNoteResponse.status(), 200, 'Application notes save without a tag edit');
      assert.equal('tags' in appliedNoteResponse.request().postDataJSON(), false);
      assert.deepEqual((await leadRepository.get(ownerId, leadId))?.tags, [
        'Target role',
        maximumCodePointTag,
        'Remote',
      ]);
      await page
        .getByRole('button', { name: 'Save Notes', exact: true })
        .and(page.locator(':disabled'))
        .waitFor();
      // The write and both invalidated read models were asserted above. This
      // route can retain unrelated cached-query traffic in Firefox, so a
      // global network-idle condition is not a meaningful persistence gate;
      // the following full reload plus persisted-notes assertion is.
      // Re-open the same owner-scoped record on the saved surface to verify
      // that the application-surface note save preserved its non-editable tags.
      await page.goto(`${origin}/saved?lead=${leadId}`);
      await page.getByRole('heading', { name: 'Saved Leads', exact: true }).waitFor();
      await page.getByRole('article', { name: 'Lead details' }).waitFor();
      await notes.waitFor();
      assert.equal(
        await notes.inputValue(),
        `Private synthetic ${engine} notes updated after application`,
      );
      await tags.waitFor();
      assert.equal(await tags.inputValue(), `Target role, ${maximumCodePointTag}, Remote`);
      // The applied record is deep-linked from /saved but no longer belongs
      // to its saved-stage list; its tag is visible once in the details.
      assert.equal(await page.getByText('Target role', { exact: true }).count(), 1);
      const currentLead = await leadRepository.get(ownerId, leadId);
      assert.ok(currentLead);
      await leadRepository.update(ownerId, leadId, {
        revision: currentLead.revision,
        notes: 'Changed in another session',
        status: 'saved',
      });
      await notes.fill('Unsaved local lead notes');
      await page.getByRole('button', { name: 'Save Notes', exact: true }).click();
      await page
        .getByText(
          // CS-13 AC2: the save failure now names what failed before the
          // recoverable detail, instead of surfacing the bare API message.
          'Could not save this lead. This record changed in another session. Your edits have not been saved.',
          {
            exact: true,
          },
        )
        .waitFor();
      assert.equal(await notes.inputValue(), 'Unsaved local lead notes');
      page.once('dialog', (dialog) => dialog.dismiss());
      await page.getByRole('button', { name: 'Discard Edits and Reload', exact: true }).click();
      assert.equal(await notes.inputValue(), 'Unsaved local lead notes');
      page.once('dialog', (dialog) => dialog.accept());
      await page.getByRole('button', { name: 'Discard Edits and Reload', exact: true }).click();
      await page.waitForFunction(
        () =>
          (document.querySelector('textarea[name="notes"]') as HTMLTextAreaElement)?.value ===
          'Changed in another session',
      );
      // The archive control is labelled "Archive in CareerScope" now (it
      // names the system the action affects, since the lead also exists on
      // the job board it came from); its confirm-before-archiving behaviour
      // is unchanged and still asserted here.
      page.once('dialog', (dialog) => dialog.dismiss());
      await page.getByRole('button', { name: 'Archive in CareerScope', exact: true }).click();
      assert.equal((await leadRepository.get(ownerId, leadId))?.status, 'saved');
      page.once('dialog', (dialog) => dialog.accept());
      const archivedLeadHistory = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}/history`) &&
          response.request().method() === 'GET' &&
          response.status() === 200,
      );
      await page.getByRole('button', { name: 'Archive in CareerScope', exact: true }).click();
      await page.getByRole('button', { name: 'Restore Lead', exact: true }).waitFor();
      assert.equal((await archivedLeadHistory).status(), 200);
      await page
        .getByRole('group', { name: 'Lead status' })
        .getByRole('button', { name: 'Archived', exact: true })
        .click();
      await page
        .getByRole('navigation', { name: 'Saved lead list' })
        .getByRole('button', { name: /Senior React Engineer/ })
        .click();
      page.once('dialog', (dialog) => dialog.accept());
      const restoredLeadHistory = page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/leads/${leadId}/history`) &&
          response.request().method() === 'GET' &&
          response.status() === 200,
      );
      await page.getByRole('button', { name: 'Restore Lead', exact: true }).click();
      // "Restore Lead" only renders while the lead is archived, and the
      // archive button now stays rendered-but-disabled instead of being
      // removed — so its mere presence proves nothing. Wait for the restore
      // to actually land in the UI before asserting the stored status.
      await page
        .getByRole('button', { name: 'Restore Lead', exact: true })
        .waitFor({ state: 'detached' });
      await page
        .getByRole('button', { name: 'Archive in CareerScope', exact: true })
        .and(page.locator(':enabled'))
        .waitFor();
      assert.equal((await restoredLeadHistory).status(), 200);
      assert.equal((await leadRepository.get(ownerId, leadId))?.status, 'saved');
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} leads ${width}px overflow`,
        );
        if (engine === 'chromium')
          await page.screenshot({
            path: screenshotPath(`leads-${width}.png`),
            fullPage: true,
          });
      }
      const leadHistory = await leadRepository.history(ownerId, leadId, {});
      assert.ok(leadHistory?.items.some((entry) => entry.status === 'archived'));
      await page.getByRole('button', { name: 'Back to search', exact: true }).click();
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      await page.setViewportSize({ width: 1440, height: 900 });
      // This scenario covers editing and validation of an existing profile.
      // Seed it directly so it exercises the flat editor rather than the
      // separate first-time guided onboarding flow.
      const profileFixture = new ProfileRepository(database);
      const currentProfile = await profileFixture.get(ownerId);
      await profileFixture.save(ownerId, {
        revision: currentProfile?.revision ?? 0,
        profile: {
          candidate: {
            fullName: 'Existing Candidate',
            email: 'candidate@example.test',
            location: 'Hyderabad',
          },
          preferences: { titles: ['React Engineer'], techStack: ['React', 'TypeScript'] },
          application: {},
          accessibility: {},
        },
      });
      await sidebarNav.getByRole('link', { name: 'Resume', exact: true }).click();
      await page.getByRole('heading', { name: 'Candidate Profile', exact: true }).waitFor();
      await page.getByLabel('Full Name', { exact: true }).fill('Example Candidate');
      await page
        .locator('form.profile-form')
        .getByLabel('Email', { exact: true })
        .fill('candidate@example.test');
      const homeLocationField = page
        .locator('form.profile-form')
        .getByLabel('Location', { exact: true });
      await homeLocationField.fill('Pune, India');
      const preferredLocationsField = page.getByRole('textbox', {
        name: 'Preferred Locations',
        exact: true,
      });
      await preferredLocationsField.fill('Pune\nRemote');
      const remoteOnlyField = page.getByRole('checkbox', { name: 'Remote Only', exact: true });
      await remoteOnlyField.check();
      await page.getByLabel('Minimum Annual Salary', { exact: true }).fill('1800000');
      await page.getByLabel('Currency code', { exact: true }).fill('inr');
      await page.getByLabel('Expected Compensation', { exact: true }).fill('₹18–22 LPA');
      await page.getByLabel('Graduation Year', { exact: true }).fill('2024');
      await page.getByRole('checkbox', { name: 'Reduce non-essential motion' }).check();
      await page
        .locator('form.profile-form')
        .getByRole('textbox', { name: 'Education', exact: true })
        .fill('B.Tech, Computer Science');
      await page
        .getByRole('textbox', { name: 'Work Experience', exact: true })
        .fill('Frontend Engineer at Example Co (2022–2024)');
      await page
        .locator('form.profile-form')
        .getByRole('textbox', { name: 'Projects', exact: true })
        .fill('Accessible job search prototype');
      // Satisfy the profile form's existing required preference fields so the
      // submit handler reaches the education/project length validation below.
      const targetRolesField = page.getByRole('textbox', { name: 'Target Roles', exact: true });
      await targetRolesField.fill('React Engineer');
      await page.getByRole('textbox', { name: 'Skills', exact: true }).fill('React\nTypeScript');
      const educationField = page
        .locator('form.profile-form')
        .getByRole('textbox', { name: 'Education', exact: true });
      const workHistoryField = page.getByRole('textbox', {
        name: 'Work Experience',
        exact: true,
      });
      const projectsField = page
        .locator('form.profile-form')
        .getByRole('textbox', { name: 'Projects', exact: true });
      const profiles = new ProfileRepository(database);
      const profileBeforeInvalidInput = await profiles.get(ownerId);
      const currencyField = page.getByLabel('Currency code', { exact: true });
      await currencyField.fill('12R');
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      assert.equal(
        await currencyField.evaluate((element) => {
          const input = element as HTMLInputElement;
          return input.validity.patternMismatch || !input.checkValidity();
        }),
        true,
        `${engine}: malformed salary currency must show field validation`,
      );
      assert.equal(
        (await profiles.get(ownerId))?.revision ?? 0,
        profileBeforeInvalidInput?.revision ?? 0,
        `${engine}: malformed salary currency must not persist`,
      );
      await currencyField.fill('inr');
      const availabilityField = page.locator('select[name="availabilityStatus"]');
      const noticePeriodField = page.locator('input[name="noticePeriodDays"]');
      const preferredContactField = page.locator('select[name="preferredContactMethod"]');
      assert.equal(await availabilityField.count(), 1, `${engine}: availability control renders`);
      assert.equal(await noticePeriodField.count(), 1, `${engine}: notice period control renders`);
      assert.equal(
        await preferredContactField.count(),
        1,
        `${engine}: preferred contact control renders`,
      );
      await availabilityField.selectOption('notice_period');
      await noticePeriodField.fill('');
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      assert.equal(
        await noticePeriodField.evaluate(
          (element) => (element as HTMLInputElement).validity.valueMissing,
        ),
        true,
        `${engine}: selecting a notice period requires the number of days`,
      );
      assert.equal(
        (await profiles.get(ownerId))?.revision ?? 0,
        profileBeforeInvalidInput?.revision ?? 0,
        `${engine}: incomplete notice period must not persist`,
      );
      await noticePeriodField.fill('45');
      await preferredContactField.selectOption('phone');
      for (const [field, value] of [
        [educationField, 'B.Tech, Computer Science'],
        [workHistoryField, 'Frontend Engineer at Example Co (2022–2024)'],
        [projectsField, 'Accessible job search prototype'],
      ] as const) {
        await field.fill('x'.repeat(201));
        await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
        assert.equal(
          await field.evaluate((element) => (element as HTMLTextAreaElement).validity.customError),
          true,
          `${engine}: profile list entries over 200 characters must show field validation`,
        );
        const profileAfterInvalidInput = await profiles.get(ownerId);
        assert.equal(
          profileAfterInvalidInput?.revision ?? 0,
          profileBeforeInvalidInput?.revision ?? 0,
          `${engine}: invalid profile list entry must not persist`,
        );
        await field.fill(value);
      }
      await page.getByLabel('Years of Experience', { exact: true }).fill('4');
      // The real unsaved-work guard on this screen today: the profile
      // editor's own "Back to Search" confirms before discarding, and the
      // beforeunload guard below covers a full page unload. (The old loop
      // also clicked a brand <Link> in the pre-CS-6 header, which no longer
      // exists; the sidebar's plain <Link> navigation does not prompt today
      // — reported as an application finding rather than asserted here.)
      {
        let warned = false;
        const onDialog = async (dialog: import('playwright').Dialog) => {
          warned = true;
          await dialog.dismiss();
        };
        page.on('dialog', onDialog);
        await page.getByRole('button', { name: 'Back to Search', exact: true }).click();
        page.off('dialog', onDialog);
        assert.equal(warned, true, `${engine}: dirty profile navigation must warn`);
        assert.equal(
          await page.getByLabel('Full Name', { exact: true }).inputValue(),
          'Example Candidate',
        );
      }
      assert.equal(
        await page.evaluate(() => {
          const event = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        }),
        true,
        `${engine}: dirty profile unload must be guarded`,
      );
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await page.getByText('Profile saved.', { exact: true }).waitFor();
      let sharedAvatarRefreshReads = 0;
      const countSharedAvatarRefresh = (request: import('playwright').Request) => {
        const url = new URL(request.url());
        if (
          request.method() === 'GET' &&
          url.pathname === '/api/profile/photo' &&
          url.searchParams.get('v') === '1'
        )
          sharedAvatarRefreshReads += 1;
      };
      page.on('request', countSharedAvatarRefresh);
      await page
        .getByLabel('Upload picture')
        .setInputFiles({ name: 'profile.png', mimeType: 'image/png', buffer: profilePhotoFixture });
      await page.getByRole('status').filter({ hasText: 'Profile picture saved.' }).waitFor();
      assert.equal(
        await new ProfilePhotoRepository(database).get(ownerId).then((photo) => photo !== null),
        true,
        `${engine}: uploaded profile picture is stored privately`,
      );
      const avatar = page.locator('img[src^="data:image/webp;base64,"]');
      await page.waitForFunction(
        () =>
          Array.from(document.images).filter((image) =>
            image.src.startsWith('data:image/webp;base64,'),
          ).length === 1,
        undefined,
        { timeout: 5000 },
      );
      assert.equal(
        sharedAvatarRefreshReads,
        1,
        `${engine}: topbar avatar must make one profile photo refresh request`,
      );
      page.off('request', countSharedAvatarRefresh);
      const savedProfile = await new ProfileRepository(database).get(ownerId);
      assert.equal(savedProfile?.profile.candidate.location, 'Pune, India');
      assert.deepEqual(savedProfile?.profile.preferences.locations, ['Pune', 'Remote']);
      assert.equal(savedProfile?.profile.preferences.remoteOnly, true);
      assert.equal(savedProfile?.profile.preferences.minSalary, 1_800_000);
      assert.equal(savedProfile?.profile.preferences.minSalaryCurrency, 'INR');
      assert.equal(savedProfile?.profile.application.expectedCtc, '₹18–22 LPA');
      assert.equal(savedProfile?.profile.application.availabilityStatus, 'notice_period');
      assert.equal(savedProfile?.profile.application.noticePeriodDays, 45);
      assert.equal(savedProfile?.profile.application.preferredContactMethod, 'phone');
      assert.deepEqual(savedProfile?.profile.candidate.education, ['B.Tech, Computer Science']);
      assert.deepEqual(savedProfile?.profile.candidate.experience, [
        'Frontend Engineer at Example Co (2022–2024)',
      ]);
      assert.equal(savedProfile?.profile.candidate.graduationYear, 2024);
      assert.deepEqual(savedProfile?.profile.accessibility, { reducedMotion: true });
      assert.deepEqual(savedProfile?.profile.candidate.projects, [
        'Accessible job search prototype',
      ]);
      await settled('profile save before work-history reload');
      await page.reload();
      await page.getByLabel('Full Name', { exact: true }).waitFor();
      assert.equal(await homeLocationField.inputValue(), 'Pune, India');
      assert.equal(await preferredLocationsField.inputValue(), 'Pune\nRemote');
      assert.equal(await remoteOnlyField.isChecked(), true);
      assert.equal(await availabilityField.inputValue(), 'notice_period');
      assert.equal(await noticePeriodField.inputValue(), '45');
      assert.equal(await preferredContactField.inputValue(), 'phone');
      assert.equal(
        await page.getByLabel('Minimum Annual Salary', { exact: true }).inputValue(),
        '1800000',
      );
      assert.equal(await page.getByLabel('Currency code', { exact: true }).inputValue(), 'INR');
      assert.equal(
        await page.getByLabel('Expected Compensation', { exact: true }).inputValue(),
        '₹18–22 LPA',
      );
      assert.equal(
        await workHistoryField.inputValue(),
        'Frontend Engineer at Example Co (2022–2024)',
        `${engine}: saved work history must be restored after reload`,
      );
      assert.equal(
        await projectsField.inputValue(),
        'Accessible job search prototype',
        `${engine}: saved project summaries must be restored after reload`,
      );
      assert.equal(
        await targetRolesField.inputValue(),
        'React Engineer',
        `${engine}: saved preferred job titles must be restored after reload`,
      );
      await settled('work-history profile reload');
      const experienceField = page.getByLabel('Years of Experience', { exact: true });
      await experienceField.fill('');
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await page.getByText('Profile saved.', { exact: true }).waitFor();
      assert.equal(
        (await profiles.get(ownerId))?.profile.application.yearsOfExperience,
        null,
        `${engine}: blank experience must persist as unknown rather than zero`,
      );
      await experienceField.fill('0');
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await page.getByText('Profile saved.', { exact: true }).waitFor();
      assert.equal(
        (await profiles.get(ownerId))?.profile.application.yearsOfExperience,
        0,
        `${engine}: explicitly entered zero must remain distinct from unknown`,
      );
      await experienceField.fill('4');
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await page.getByText('Profile saved.', { exact: true }).waitFor();
      await page.waitForFunction(
        () => document.documentElement.dataset.reducedMotion === 'true',
        undefined,
        { timeout: 5000 },
      );
      await database.pool.query(
        `UPDATE candidate_profiles
         SET data = data #- '{candidate,education}'
                    #- '{candidate,experience}'
                    #- '{candidate,projects}'
                    #- '{candidate,graduationYear}'
         WHERE owner_id = $1`,
        [ownerId],
      );
      await page.reload();
      await page.getByLabel('Full Name', { exact: true }).waitFor();
      assert.equal(
        await page.getByRole('checkbox', { name: 'Reduce non-essential motion' }).isChecked(),
        true,
      );
      assert.equal(await page.locator('html').getAttribute('data-reduced-motion'), 'true');
      assert.equal(await page.getByLabel('Graduation Year', { exact: true }).inputValue(), '');
      assert.equal(await educationField.inputValue(), '');
      assert.equal(await workHistoryField.inputValue(), '');
      assert.equal(await projectsField.inputValue(), '');
      await page.getByLabel('Graduation Year', { exact: true }).fill('2024');
      await educationField.fill('B.Tech, Computer Science');
      await workHistoryField.fill('Frontend Engineer at Example Co (2022–2024)');
      await projectsField.fill('Accessible job search prototype');
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await page.getByText('Profile saved.', { exact: true }).waitFor();
      const normalizedProfile = await profiles.get(ownerId);
      assert.deepEqual(normalizedProfile?.profile.candidate.education, [
        'B.Tech, Computer Science',
      ]);
      assert.deepEqual(normalizedProfile?.profile.candidate.experience, [
        'Frontend Engineer at Example Co (2022–2024)',
      ]);
      assert.equal(normalizedProfile?.profile.candidate.graduationYear, 2024);
      assert.deepEqual(normalizedProfile?.profile.candidate.projects, [
        'Accessible job search prototype',
      ]);
      assert.equal(
        await page.evaluate(() => {
          const event = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(event);
          return event.defaultPrevented;
        }),
        false,
        `${engine}: saved profile must release unload guard`,
      );
      // The same control must not prompt once there is nothing to lose — a
      // guard that always fires is indistinguishable from no guard at all.
      {
        let prompted = false;
        const onDialog = async (dialog: import('playwright').Dialog) => {
          prompted = true;
          await dialog.dismiss();
        };
        page.on('dialog', onDialog);
        sharedRoutePrefetches.length = 0;
        await page.goto(`${origin}/dashboard`);
        await page
          .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
          .waitFor();
        await settled('dashboard');
        page.off('dialog', onDialog);
        assert.equal(prompted, false, `${engine}: a saved profile must not warn on navigation`);
        assert.deepEqual(
          sharedRoutePrefetches,
          [],
          `${engine}: returning to the dashboard must not leave speculative route prefetches open`,
        );
      }
      // The dashboard's finite route fetches were observed to finish before
      // this navigation, so a response below belongs to the Resume route
      // rather than stale dashboard traffic.
      const resumeViewLoaded = page
        .waitForResponse(
          (response) =>
            response.url().endsWith('/api/resumes') && response.request().method() === 'GET',
          { timeout: 5000 },
        )
        .catch(() => undefined);
      await sidebarNav.getByRole('link', { name: 'Resume', exact: true }).click();
      await page.getByRole('heading', { name: 'Candidate Profile', exact: true }).waitFor();
      const resumeResponse = await resumeViewLoaded;
      if (resumeResponse) assert.equal(resumeResponse.status(), 200);
      await settled('resume');
      const acceptDialogs = (dialog: import('playwright').Dialog) => void dialog.accept();
      page.on('dialog', acceptDialogs);
      await page.goto(`${origin}/dashboard`);
      page.off('dialog', acceptDialogs);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      await page.reload();
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      await sidebarNav.getByRole('link', { name: 'Resume', exact: true }).click();
      await page.getByLabel('Full Name', { exact: true }).waitFor();
      await page.waitForFunction(
        () => document.querySelectorAll('img[src^="data:image/webp;base64,"]').length === 1,
      );
      assert.equal(await avatar.count(), 1, `${engine}: profile photo survives a page reload`);
      await page.getByRole('button', { name: 'Remove picture', exact: true }).click();
      await page.getByRole('status').filter({ hasText: 'Profile picture removed.' }).waitFor();
      await page.waitForFunction(
        () =>
          !Array.from(document.images).some((image) => image.src.startsWith('data:image/webp;')),
        undefined,
        { timeout: 5000 },
      );
      assert.equal(await new ProfilePhotoRepository(database).get(ownerId), null);
      assert.equal(await page.getByLabel('Graduation Year', { exact: true }).inputValue(), '2024');
      assert.equal(
        await page
          .locator('form.profile-form')
          .getByRole('textbox', { name: 'Education', exact: true })
          .inputValue(),
        'B.Tech, Computer Science',
      );
      assert.equal(
        await page
          .locator('form.profile-form')
          .getByRole('textbox', { name: 'Projects', exact: true })
          .inputValue(),
        'Accessible job search prototype',
      );
      assert.equal(
        await page.getByLabel('Full Name', { exact: true }).inputValue(),
        'Example Candidate',
      );
      const current = await profiles.get(ownerId);
      assert.ok(current);
      await profiles.save(ownerId, {
        revision: current.revision,
        profile: {
          ...current.profile,
          candidate: { ...current.profile.candidate, fullName: 'Updated In Another Session' },
        },
      });
      await page.getByLabel('Full Name', { exact: true }).fill('Unsaved Local Edits');
      await page.getByRole('button', { name: 'Save Profile', exact: true }).click();
      await page
        .getByText(
          // CS-13 AC2: same rule on the profile form — what failed, then the
          // detail, then the recovery control below it.
          'Could not save your profile. This record changed in another session. Your edits have not been saved.',
          {
            exact: true,
          },
        )
        .waitFor();
      assert.equal(
        await page.getByLabel('Full Name', { exact: true }).inputValue(),
        'Unsaved Local Edits',
      );
      await page.getByRole('button', { name: 'Discard Edits and Reload', exact: true }).click();
      await page.waitForFunction(
        () =>
          (document.querySelector('input[name="fullName"]') as HTMLInputElement)?.value ===
          'Updated In Another Session',
      );
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} profile ${width}px overflow`,
        );
        if (engine === 'chromium')
          await page.screenshot({
            path: screenshotPath(`profile-${width}.png`),
            fullPage: true,
          });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      const acceptDialogs2 = (dialog: import('playwright').Dialog) => void dialog.accept();
      page.on('dialog', acceptDialogs2);
      await page.goto(`${origin}/dashboard`);
      page.off('dialog', acceptDialogs2);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      await sidebarNav.getByRole('link', { name: 'Jobs', exact: true }).click();
      await page.waitForURL(`${origin}/jobs`);
      await page
        .getByRole('navigation', { name: 'Search history' })
        .getByRole('button', { name: /^Greenhouse Retry.*failed/s })
        .click();
      const rerunSource = await database.getSearch(ownerId, retryableSearch.id);
      assert.equal(rerunSource?.status, 'failed');
      const latestProfile = await new ProfileRepository(database).get(ownerId);
      assert.ok(latestProfile);
      const rescored = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/searches') && response.request().method() === 'POST',
      );
      await page
        .getByRole('button', { name: 'Run again with current profile', exact: true })
        .click();
      const rescoredResponse = await rescored;
      assert.equal(rescoredResponse.status(), 202);
      const rescoredId = (await rescoredResponse.json()).runId;
      assert.notEqual(rescoredId, retryableSearch.id);
      const rescoredRun = await database.getSearch(ownerId, rescoredId);
      assert.equal(rescoredRun?.profileRevision, latestProfile.revision);
      assert.notEqual(rescoredRun?.profileRevision, rerunSource?.profileRevision);
      assert.deepEqual(
        rescoredRun?.matchingProfile?.preferences,
        latestProfile.profile.preferences,
      );
      assert.deepEqual(rescoredRun?.request, rerunSource?.request);
      assert.deepEqual(await database.getSearch(ownerId, retryableSearch.id), rerunSource);
      await database.cancelSearch(ownerId, rescoredId);
      await page
        .getByRole('navigation', { name: 'Search history' })
        .getByRole('button', { name: /^Greenhouse Retry.*failed/s })
        .click();
      const retried = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/searches') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Retry failed sources', exact: true }).click();
      const retryResponse = await retried;
      assert.equal(retryResponse.status(), 202);
      const retryId = (await retryResponse.json()).runId;
      assert.deepEqual((await database.getSearch(ownerId, retryId))?.request.sources, [
        'greenhouse',
      ]);
      assert.equal((await database.getSearch(ownerId, search.id))?.status, 'partial');
      await database.cancelSearch(ownerId, retryId);
      await page.getByRole('combobox', { name: 'Discovery mode' }).selectOption('profile');
      assert.equal(await page.getByLabel('Role or technology').isDisabled(), true);
      const profileSubmitted = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/searches') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      const profileResponse = await profileSubmitted;
      assert.equal(profileResponse.status(), 202);
      const profileId = (await profileResponse.json()).runId;
      const profileRun = await database.getSearch(ownerId, profileId);
      assert.equal(profileRun?.request.useProfileTitles, true);
      assert.ok(profileRun?.matchingProfile?.preferences.titles.length);
      assert.equal(profileRun?.matchingProfile?.candidate.location, 'Pune, India');
      assert.deepEqual(profileRun?.matchingProfile?.preferences.locations, ['Pune', 'Remote']);
      assert.equal(profileRun?.matchingProfile?.preferences.remoteOnly, true);
      assert.equal(profileRun?.matchingProfile?.preferences.minSalary, 1_800_000);
      assert.equal(profileRun?.matchingProfile?.preferences.minSalaryCurrency, 'INR');
      assert.equal(profileRun?.matchingProfile?.application.expectedCtc, '₹18–22 LPA');
      const profileProvider: JobProvider = {
        id: 'greenhouse',
        kind: 'ats',
        label: 'Greenhouse',
        unavailableReason: null,
        async *search(query) {
          assert.deepEqual(
            query.titles,
            [
              ...new Map(
                profileRun!.matchingProfile!.preferences.titles.map((title) => [
                  title.trim().replace(/\s+/g, ' ').toLowerCase(),
                  title.trim().replace(/\s+/g, ' '),
                ]),
              ).values(),
            ].slice(0, 5),
          );
          yield* [];
        },
      };
      const profileCollected = await collect(
        profileRun!.request,
        new AbortController().signal,
        profileProvider,
        undefined,
        { profile: profileRun!.matchingProfile },
      );
      const profileCommandResult = await database.pool.query<{ command: unknown }>(
        `SELECT command FROM outbox_events
         WHERE command->>'aggregateId' = $1 AND command->>'type' = 'search.collect'
         ORDER BY created_at DESC LIMIT 1`,
        [profileId],
      );
      const profileCommand = commandSchema.parse(profileCommandResult.rows[0]?.command);
      const profileFence = await database.claim(profileCommand.id);
      assert.ok(profileFence);
      const profileTerminalRead = waitForSearchStatusResponse(profileId, 'partial');
      assert.equal(
        await database.completeCollection(
          profileCommand,
          profileFence,
          profileCollected.jobs,
          profileCollected.outcomes,
        ),
        true,
      );
      assert.equal((await profileTerminalRead).status(), 200);
      // The stubbed provider returns nothing, so the only source's outcome is
      // `empty`, and `collectionStatus()` (packages/core/src/jobs.ts) records
      // the run as `partial` — only an all-`completed` outcome set is
      // `completed`. The check is that the UI reflects the run's real
      // recorded status live, plus the genuine zero-result empty state.
      await page
        .getByRole('status')
        .filter({ hasText: /^partial$/ })
        .waitFor();
      await page.getByText('No jobs found', { exact: true }).waitFor();
      await page
        .getByText('This search returned no results. Try different keywords or sources.', {
          exact: true,
        })
        .waitFor();
      await settledSearchPage('empty search results');
      await page.reload();
      await page.getByRole('heading', { name: /^Saved target roles/ }).waitFor();
      for (const width of responsiveWidthsEndingAt(320)) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
        );
        if (engine === 'chromium')
          await page.screenshot({
            path: screenshotPath(`discovery-${width}.png`),
            fullPage: true,
          });
      }
      await page.getByRole('combobox', { name: 'Discovery mode' }).selectOption('query');
      assert.deepEqual(
        await page
          .getByRole('group', { name: 'Sources' })
          .getByRole('checkbox')
          .evaluateAll((checkboxes) =>
            checkboxes.map((checkbox) => ({
              label: checkbox.parentElement?.textContent?.trim(),
              disabled: (checkbox as HTMLInputElement).disabled,
            })),
          ),
        [
          { label: 'Greenhouse', disabled: false },
          { label: 'Lever', disabled: false },
          { label: 'Ashby', disabled: false },
          { label: 'Workable', disabled: false },
        ],
        `${engine} source selector diverges from the approved D14 source set`,
      );
      for (const source of ['Greenhouse', 'Lever', 'Ashby', 'Workable'])
        await page.getByRole('checkbox', { name: source, exact: true }).check();
      await page.getByLabel('Role or technology').fill('Four source acceptance');
      const fourSubmitted = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/searches') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Search', exact: true }).click();
      const fourResponse = await fourSubmitted;
      assert.equal(fourResponse.status(), 202);
      const fourId = (await fourResponse.json()).runId;
      const fourRun = await database.getSearch(ownerId, fourId);
      assert.equal(fourRun?.request.sources.length, 4);
      const fourCommandResult = await database.pool.query<{ command: unknown }>(
        `SELECT command FROM outbox_events
         WHERE command->>'aggregateId' = $1 AND command->>'type' = 'search.collect'
         ORDER BY created_at DESC LIMIT 1`,
        [fourId],
      );
      const fourCommand = commandSchema.parse(fourCommandResult.rows[0]?.command);
      const fourFence = await database.claim(fourCommand.id);
      assert.ok(fourFence);
      const fourTerminalRead = waitForSearchStatusResponse(fourId, 'completed');
      assert.equal(
        await database.completeCollection(
          fourCommand,
          fourFence,
          [],
          fourRun!.request.sources.map((source) => ({
            source,
            status: 'completed',
            accepted: 0,
            limited: false,
            errorCode: null,
          })),
        ),
        true,
      );
      assert.equal((await fourTerminalRead).status(), 200);
      await page
        .getByRole('status')
        .filter({ hasText: /^completed$/ })
        .waitFor();
      await settledSearchPage('completed search');
      await page.reload();
      await page
        .getByRole('list', { name: 'Source outcomes' })
        .getByRole('listitem')
        .nth(3)
        .waitFor();
      assert.equal(
        await page.getByRole('list', { name: 'Source outcomes' }).getByRole('listitem').count(),
        4,
      );
      // ---------------------------------------------------------------
      // Forensic audit F-3: a link to a discovery run must open THAT run.
      // Several real runs exist for this owner by now, so "most recent" and
      // "the one asked for" are genuinely different records — without that
      // the check could not fail. `search.id` is the oldest ("React",
      // partial); `fourId` is the newest ("Four source acceptance").
      const runOrder = await page.request.get(`${origin}/api/searches`);
      assert.equal(runOrder.status(), 200);
      const runIds = (await runOrder.json()).items.map((item: { id: string }) => item.id);
      assert.equal(runIds[0], fourId, `${engine} fixture: newest run is not the four-source run`);
      assert.ok(
        runIds.indexOf(search.id) > 0,
        `${engine} fixture: the run used for the deep-link check must not be the newest one`,
      );
      const resultHeading = page.locator('.result-toolbar h2');
      // CS-75: api() now cancels unread non-OK response bodies, so the normal
      // request-settlement gate is valid for these deliberately refused IDs.
      await settled('run deep link');
      await page.goto(`${origin}/jobs?run=${search.id}`);
      await page.getByRole('heading', { name: 'Find Your Next Role', exact: true }).waitFor();
      await resultHeading.waitFor();
      assert.match(
        (await resultHeading.textContent()) ?? '',
        /^React/,
        `${engine} /jobs?run= opened a different run than the one named in the URL`,
      );
      await page.getByRole('heading', { name: 'Senior React Engineer', exact: true }).waitFor();
      assert.equal(
        await history.locator('[aria-current="true"] strong').textContent(),
        'React',
        `${engine} /jobs?run= does not mark the requested run as current`,
      );
      // Absent parameter: unchanged fallback to the most recent run.
      await settled('run deep link fallback');
      await page.goto(`${origin}/jobs`);
      await resultHeading.waitFor();
      assert.match(
        (await resultHeading.textContent()) ?? '',
        /^Four source acceptance/,
        `${engine} /jobs without ?run= no longer falls back to the most recent run`,
      );
      // An explicitly empty parameter has the same fallback as an absent one.
      // Use the real newest run asserted above, not the older pagination fixture.
      await settled('empty run fallback');
      await page.goto(`${origin}/jobs?run=`);
      await resultHeading.waitFor();
      assert.match(
        (await resultHeading.textContent()) ?? '',
        /^Four source acceptance/,
        `${engine} /jobs?run= did not fall back to the most recent run`,
      );
      // Selecting a run keeps the URL in sync, and Back returns to the run
      // that was showing before — the view is genuinely linkable, not merely
      // readable from the URL once.
      await settled('run url sync');
      await page.goto(`${origin}/jobs?run=${search.id}`);
      await resultHeading.waitFor();
      await history
        .getByRole('button', { name: /^Four source acceptance/ })
        .first()
        .click();
      await page.waitForURL(`${origin}/jobs?run=${fourId}`);
      await page.waitForFunction(() =>
        document.querySelector('.result-toolbar h2')?.textContent?.startsWith('Four source'),
      );
      await page.goBack();
      await page.waitForURL(`${origin}/jobs?run=${search.id}`);
      await page.waitForFunction(() =>
        document.querySelector('.result-toolbar h2')?.textContent?.startsWith('React'),
      );
      // An id in the URL is untrusted input. Malformed, unknown and
      // another owner's run must each reach this view's real error state —
      // never a crash, a blank screen, or somebody else's results.
      for (const [label, runId, message] of [
        ['malformed', 'not-a-uuid', 'Check the information and try again.'],
        ['unknown', randomUUID(), 'This item is unavailable. It may have been removed.'],
        ['foreign-owner', foreignRun.id, 'This item is unavailable. It may have been removed.'],
      ] as const) {
        await settled(`run ${label}`);
        await page.goto(`${origin}/jobs?run=${runId}`);
        await page.getByRole('heading', { name: 'Find Your Next Role', exact: true }).waitFor();
        await page.getByRole('alert').filter({ hasText: message }).first().waitFor();
        assert.equal(
          await resultHeading.count(),
          0,
          `${engine} /jobs?run=<${label}> rendered some other run's results`,
        );
        assert.equal(
          await page.getByText('Foreign Owner Secret Role', { exact: true }).count(),
          0,
          `${engine} /jobs?run=<${label}> exposed another owner's job data`,
        );
      }
      // The same, for the lead parameter on both screens that accept it.
      for (const [route, heading, label, leadParam, message] of [
        [
          '/saved',
          'Saved Leads',
          'malformed',
          'not-a-uuid',
          'Check the information and try again.',
        ],
        [
          '/saved',
          'Saved Leads',
          'unknown',
          randomUUID(),
          'This item is unavailable. It may have been removed.',
        ],
        [
          '/applications',
          'Applications',
          'foreign-owner',
          foreignLead.id,
          'This item is unavailable. It may have been removed.',
        ],
      ] as const) {
        await settled(`lead ${label}`);
        await page.goto(`${origin}${route}?lead=${leadParam}`);
        await page.getByRole('heading', { name: heading, exact: true }).waitFor();
        await page.getByRole('alert').filter({ hasText: message }).first().waitFor();
        assert.equal(
          await page.getByRole('article', { name: 'Lead details' }).count(),
          0,
          `${engine} ${route}?lead=<${label}> opened a lead it should not have`,
        );
        assert.equal(
          await page.getByText('Foreign Owner Secret Role', { exact: true }).count(),
          0,
          `${engine} ${route}?lead=<${label}> exposed another owner's lead`,
        );
      }
      await settled('deep link checks');
      await page.goto(`${origin}/dashboard`);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();
      // Dashboard "Recent searches" names the run it renders (F-3's other
      // half): each entry must link to its own run id, and following the
      // oldest one must open that run rather than the newest.
      //
      // The greeting heading is static, but Recent searches renders from an
      // async query, so reading hrefs straight after the heading can sample a
      // section that has not rendered its links yet — observed intermittently
      // on WebKit as `got ()`, an empty collection. Wait for the section's own
      // links first. This does NOT make the assertion unfalsifiable: if the
      // defect returns as a bare `/jobs` link the anchors still exist, the wait
      // still succeeds, and the assertion below fails with its real message. A
      // section that renders no links at all times out loudly, which is itself
      // a genuine failure rather than a silent pass.
      const discoverySection = page
        .locator('section', { has: page.getByRole('heading', { name: 'Recent searches' }) })
        .last();
      await discoverySection.locator('a').first().waitFor();
      const discoveryHrefs = await discoverySection
        .locator('a')
        .evaluateAll((elements) => elements.map((element) => element.getAttribute('href')));
      assert.ok(
        discoveryHrefs.includes(`/jobs?run=${fourId}`),
        `${engine} Recent searches does not link runs by id (got ${discoveryHrefs.join(', ')})`,
      );
      assert.equal(
        discoveryHrefs.filter((href) => href === '/jobs').length,
        0,
        `${engine} Recent searches still has an unqualified /jobs link`,
      );
      // ---------------------------------------------------------------
      // CS-13: the shared loading/empty/error treatment, exercised at the
      // three widths the acceptance criterion names (320, 768, 1440) in all
      // three engines. Every state asserted here is one this rollout changed,
      // so a regression fails the suite instead of being spotted on a
      // screenshot months later.
      //
      // Nothing is fabricated for the browser. The lead is put back into
      // "saved" through the same repository the rest of this file uses, so
      // the filtered-empty case has a real, known-non-empty sibling status to
      // name; the only interception is of this owner's own /api/leads list,
      // used to make a list genuinely empty on demand.
      const cs13Lead = await leadRepository.get(ownerId, leadId);
      assert.ok(cs13Lead, `${engine} CS-13 fixture: the saved lead no longer exists`);
      if (cs13Lead.status !== 'saved')
        assert.ok(
          await leadRepository.update(ownerId, leadId, {
            revision: cs13Lead.revision,
            notes: cs13Lead.notes,
            status: 'saved',
          }),
          `${engine} CS-13 fixture: could not put the lead back into "saved"`,
        );
      const leadListRequest = (url: URL) => url.pathname === '/api/leads';
      const archivedLeadListRequest = (url: URL) =>
        url.pathname === '/api/leads' && url.searchParams.get('status') === 'archived';
      const searchListRequest = (url: URL) => url.pathname === '/api/searches';
      const emptyLeadList = (route: import('playwright').Route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: [], nextCursor: null }),
        });
      const failedSearchList = (route: import('playwright').Route) =>
        route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
      // /saved is the shortlist scope, whose copy says "jobs" (the applications scope says "leads").
      const cs13NothingYet = 'No jobs with status “Saved” yet.';
      const cs13FilteredEmpty =
        'No jobs with status “Archived”. That is this status filter only — “Saved” has jobs; choose it above to see them.';
      for (const width of responsiveWidthsEndingAt(1440)) {
        await page.setViewportSize({ width, height: 900 });

        // AC3, "nothing yet": no status on this screen holds anything, so the
        // message must not claim another status does, and must name the one
        // action that populates the list.
        sharedRoutePrefetches.length = 0;
        await page.route(leadListRequest, emptyLeadList);
        await page.goto(`${origin}/saved`);
        await page.getByRole('heading', { name: 'Saved Leads', exact: true }).waitFor();
        await page.getByText(cs13NothingYet, { exact: true }).waitFor();
        await settled(`${engine} ${width}px saved empty-state actions`);
        assert.deepEqual(
          sharedRoutePrefetches,
          [],
          `${engine} ${width}px: the empty Saved Jobs action must not leave a speculative jobs prefetch open`,
        );
        assert.equal(
          await page.getByText(cs13FilteredEmpty, { exact: true }).count(),
          0,
          `${engine} ${width}px: an unpopulated lead list claims a filter is hiding leads`,
        );
        // The paired positive for the assertion above: the "nothing yet" copy
        // must also DECLARE itself as nothing-yet, so a site cannot satisfy the
        // copy check while carrying the opposite machine-readable reason.
        assert.equal(
          await page.getByText(cs13NothingYet, { exact: true }).getAttribute('data-empty-reason'),
          'nothing-yet',
          `${engine} ${width}px: nothing-yet copy carries the wrong data-empty-reason`,
        );
        await page.unroute(leadListRequest, emptyLeadList);

        // AC3, "nothing matches your filters": the same list, same width, but
        // the Saved status really does hold a lead — so the empty Archived tab
        // must read differently and say which status has them.
        await page.route(archivedLeadListRequest, emptyLeadList);
        await page.goto(`${origin}/saved`);
        await page
          .getByRole('navigation', { name: 'Saved lead list' })
          .getByRole('button', { name: /Senior React Engineer/ })
          .waitFor();
        const archivedTab = page
          .getByRole('group', { name: 'Lead status' })
          .getByRole('button', { name: 'Archived', exact: true });
        await archivedTab.click();
        const pressedDeadline = Date.now() + 5000;
        while (Date.now() < pressedDeadline) {
          if ((await archivedTab.getAttribute('aria-pressed')) === 'true') break;
          await page.waitForTimeout(25);
        }
        assert.equal(
          await archivedTab.getAttribute('aria-pressed'),
          'true',
          `${engine} ${width}px: Archived tab did not become selected`,
        );
        await page.getByText(cs13FilteredEmpty, { exact: true }).waitFor();
        assert.equal(
          await page.getByText(cs13NothingYet, { exact: true }).count(),
          0,
          `${engine} ${width}px: a filtered-empty lead list shows the "nothing yet" message`,
        );
        // CS-62: the machine-readable reason must agree with the words. The
        // two assertions above check the COPY; without this one the
        // discriminator could say 'nothing-yet' while the text correctly says
        // the opposite, and nothing would notice - which is the prose-versus-
        // type gap CS-62 exists to close, reintroduced one level down.
        assert.equal(
          await page
            .getByText(cs13FilteredEmpty, { exact: true })
            .getAttribute('data-empty-reason'),
          'filtered',
          `${engine} ${width}px: filtered-empty copy carries the wrong data-empty-reason`,
        );
        await page.unroute(archivedLeadListRequest, emptyLeadList);

        // AC2: an error state names what failed and offers the next action in
        // the same live region — never a bare message.
        await page.route(searchListRequest, failedSearchList);
        await page.goto(`${origin}/dashboard`);
        const discoveryError = page
          .getByRole('alert')
          .filter({ hasText: 'Could not load your recent searches.' });
        await discoveryError.waitFor();
        assert.equal(
          await discoveryError.getByRole('button', { name: 'Retry' }).count(),
          1,
          `${engine} ${width}px: the Recent searches error offers no next action`,
        );
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
          false,
          `${engine} ${width}px: a dashboard error state forces horizontal scrolling`,
        );
        await page.unroute(searchListRequest, failedSearchList);
      }
      await page.setViewportSize({ width: 1440, height: 900 });

      // CS-38 AC3: the dashboard must distinguish a capped page from a
      // complete list, and a stale value must change only after the owner's
      // explicit refresh. The response is synthetic but uses the real API
      // shape and the real dashboard query; the handler assertion prevents a
      // route mismatch from turning this into a vacuous UI check.
      let dashboardSavedResponses = 0;
      let dashboardSavedVersion = 0;
      const dashboardSavedRequest = (url: URL) =>
        url.pathname === '/api/leads' && url.searchParams.get('status') === 'saved';
      await page.route(dashboardSavedRequest, async (route) => {
        dashboardSavedResponses += 1;
        const paginated = dashboardSavedVersion === 0;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                id: randomUUID(),
                data: {
                  title: paginated ? 'Paged saved job' : 'Complete saved job',
                  company: 'Fixture Co',
                },
                createdAt: '2026-09-28T12:00:00.000Z',
              },
              ...(paginated
                ? []
                : [
                    {
                      id: randomUUID(),
                      data: { title: 'Second saved job', company: 'Fixture Co' },
                      createdAt: '2026-09-28T11:00:00.000Z',
                    },
                  ]),
            ],
            nextCursor: paginated ? 'fixture-next-cursor' : null,
          }),
        });
      });
      await page.goto(`${origin}/dashboard`);
      const dashboardSavedCount = page.getByTestId('dashboard-saved-count');
      await dashboardSavedCount.waitFor();
      await page.waitForFunction(
        () => document.querySelector('[data-testid="dashboard-saved-count"]')?.textContent === '1+',
      );
      assert.equal(
        await dashboardSavedCount.textContent(),
        '1+',
        `${engine}: paginated dashboard count was presented as an exact total`,
      );
      assert.ok(dashboardSavedResponses > 0, `${engine}: CS-38 saved-leads fixture was never used`);
      assert.equal(
        await dashboardSavedCount.textContent(),
        '1+',
        `${engine}: stale dashboard value changed without an explicit refresh`,
      );
      dashboardSavedVersion = 1;
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await page.waitForFunction(
        () => document.querySelector('[data-testid="dashboard-saved-count"]')?.textContent === '2',
      );
      assert.equal(
        await dashboardSavedCount.textContent(),
        '2',
        `${engine}: complete dashboard count did not replace the stale paginated value`,
      );
      await page.unroute(dashboardSavedRequest);

      // A read mutation can finish after the authenticated shell unmounts.
      // Its continuation must not start a notification GET for the departed
      // owner. Hold the successful PUT response across sign-out and count any
      // notification reads issued after the shell has disappeared.
      await settled('notifications before read fixture reset');
      // Earlier steps edit and complete the round, and the notification list only shows a reminder
      // for a still-scheduled round whose reminder time matches (a completed round retires its
      // reminder by design). This fixture needs one active unread reminder to exercise the panel, so
      // it returns the round to scheduled and realigns and re-arms the reminder.
      await database.pool.query(
        `UPDATE interview_rounds SET status = 'scheduled' WHERE owner_id = $1 AND id = $2`,
        [ownerId, createdRound.id],
      );
      await database.pool.query(
        `UPDATE notification_events event
         SET read_at = NULL, retired_at = NULL,
             payload = event.payload || jsonb_build_object(
               'reminderAt', round.reminder_at::text,
               'reminderEpoch', extract(epoch FROM round.reminder_at)::text),
             dedupe_key = 'interview:' || round.id::text || ':'
               || extract(epoch FROM round.reminder_at)::text
         FROM interview_rounds round
         WHERE event.owner_id = $1 AND event.kind = 'interview'
           AND event.payload->>'roundId' = $2::text
           AND round.owner_id = event.owner_id AND round.id::text = event.payload->>'roundId'`,
        [ownerId, createdRound.id],
      );
      const signoutNotificationToggle = page.locator('summary[aria-label^="Notifications"]');
      const notificationPanelWasOpen = await signoutNotificationToggle.evaluate(
        (summary) =>
          summary.parentElement instanceof HTMLDetailsElement && summary.parentElement.open,
      );
      if (notificationPanelWasOpen) await signoutNotificationToggle.click();
      assert.equal(
        await signoutNotificationToggle.evaluate(
          (summary) =>
            summary.parentElement instanceof HTMLDetailsElement && summary.parentElement.open,
        ),
        false,
        `${engine}: notification fixture must begin with the panel closed`,
      );
      const unreadNotificationsResponse = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/notifications') && response.request().method() === 'GET',
      );
      await signoutNotificationToggle.click();
      assert.equal((await unreadNotificationsResponse).status(), 200);
      await page
        .getByRole('region', { name: 'Notifications' })
        .getByRole('button', {
          name: 'Mark as read',
        })
        .waitFor();
      await settled('notification visible before unmount regression');
      let notificationGetsDuringUnmountRegression = 0;
      const countNotificationReads = (request: import('playwright').Request) => {
        if (
          request.method() === 'GET' &&
          new URL(request.url()).pathname === '/api/notifications'
        ) {
          notificationGetsDuringUnmountRegression += 1;
        }
      };
      page.on('request', countNotificationReads);
      let releaseNotificationMutation!: () => void;
      let resolveNotificationMutationFetched!: () => void;
      let rejectNotificationMutationFetched!: (error: Error) => void;
      const notificationMutationGate = new Promise<void>((resolve) => {
        releaseNotificationMutation = resolve;
      });
      const notificationMutationFetched = new Promise<void>((resolve, reject) => {
        resolveNotificationMutationFetched = resolve;
        rejectNotificationMutationFetched = reject;
      });
      const holdNotificationMutation = async (route: import('playwright').Route) => {
        if (route.request().method() !== 'PUT') return route.fallback();
        try {
          await route.fetch({ timeout: 15000 }).then((response) => {
            assert.equal(response.status(), 204);
          });
          resolveNotificationMutationFetched();
          await notificationMutationGate;
          await route.fulfill({ status: 204, body: '' });
        } catch (error) {
          rejectNotificationMutationFetched(
            error instanceof Error ? error : new Error('Could not complete the held read mutation'),
          );
          throw error;
        }
      };
      try {
        await page.route('**/api/notifications/*/read', holdNotificationMutation);
        const markReadResponse = page.waitForResponse(
          (response) => response.url().endsWith('/read') && response.request().method() === 'PUT',
        );
        await page
          .getByRole('region', { name: 'Notifications' })
          .getByRole('button', {
            name: 'Mark as read',
          })
          .click();
        await notificationMutationFetched;
        page.once('dialog', (dialog) => dialog.accept());
        await openAccountMenu(page);
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await page.getByRole('heading', { name: 'Select test account', exact: true }).waitFor();
        const readsAtUnmount = notificationGetsDuringUnmountRegression;
        releaseNotificationMutation();
        assert.equal((await markReadResponse).status(), 204);
        await settled('post-unmount notification mutation continuation');
        assert.equal(
          notificationGetsDuringUnmountRegression,
          readsAtUnmount,
          `${engine}: a completed read mutation started a notification GET after shell unmount`,
        );
      } finally {
        releaseNotificationMutation();
        page.off('request', countNotificationReads);
        await page.unroute('**/api/notifications/*/read', holdNotificationMutation);
      }

      // CS-36 AC2: "Define and test a shared reset policy ... so old requests
      // or caches cannot restore prior-session data". Verify the actual
      // production logout reset with a second account that has distinct,
      // seeded profile data. Drain the dashboard's exact search-detail read
      // before navigating away, so the check observes it rather than having
      // the general stale-route filter classify it as irrelevant.
      //
      // The foreign owner is a real account with its own run, job and lead,
      // created at the top of this file, so this also re-proves owner
      // isolation across a session boundary rather than only within one.
      const searchDetailRequests = () =>
        [...inflight]
          .filter(([request, epoch]) => {
            const url = new URL(request.url());
            return (
              request.method() === 'GET' &&
              /^\/api\/searches\/[^/]+$/.test(url.pathname) &&
              !staleSearchRead(request.method(), url.pathname, epoch, routeEpoch) &&
              !staleEarlierRouteRead(
                request.method(),
                request.resourceType(),
                epoch,
                routeEpoch,
                engine,
                url.pathname,
                request.headers()['next-router-prefetch'] === '1',
              )
            );
          })
          .map(([request]) => request);
      const searchRequestDeadline = Date.now() + 15000;
      while (searchDetailRequests().length > 0 && Date.now() < searchRequestDeadline) {
        await page.waitForTimeout(25);
      }
      assert.equal(
        searchDetailRequests().length,
        0,
        `${engine}: owner-A search detail request remained in flight before account change: ${searchDetailRequests()
          .map((request) => `${request.url()} (responseEnd=${request.timing().responseEnd})`)
          .join(', ')}`,
      );
      // Owner A signed out above, so a direct visit to /settings is a signed-out visit: the private
      // route renders nothing and the app returns to account selection (it must not show account
      // security to an anonymous browser).
      await page.goto(`${origin}/settings`);
      await page.getByRole('heading', { name: 'Select test account', exact: true }).waitFor();
      assert.equal(
        await page.getByRole('heading', { name: 'Account security', exact: true }).count(),
        0,
        `${engine}: a signed-out visit to /settings exposed account security`,
      );
      await selectFixtureAccount('foreign-owner@example.test', password);
      await page
        .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
        .waitFor();

      // Hold the foreign owner's saved profile response across sign-out. Once
      // owner A signs in, its previously complete profile must remain at 100%
      // even after the old 80% response is released.
      let releaseForeignProfile!: () => void;
      let foreignProfileFetched!: () => void;
      let resolveForeignProfileCompletion!: (outcome: 'fulfilled' | 'cancelled') => void;
      let rejectForeignProfileCompletion!: (error: Error) => void;
      const foreignProfileGate = new Promise<void>((resolve) => {
        releaseForeignProfile = resolve;
      });
      const foreignProfileHeld = new Promise<void>((resolve) => {
        foreignProfileFetched = resolve;
      });
      const foreignProfileCompletion = new Promise<'fulfilled' | 'cancelled'>((resolve, reject) => {
        resolveForeignProfileCompletion = resolve;
        rejectForeignProfileCompletion = reject;
      });
      let foreignProfileRequest: import('playwright').Request | undefined;
      let holdNextProfileRequest = true;
      const holdForeignProfile = async (route: import('playwright').Route) => {
        if (!holdNextProfileRequest) return route.fallback();
        holdNextProfileRequest = false;
        const response = await route.fetch();
        assert.equal(response.status(), 200, `${engine}: foreign profile read must succeed`);
        const profileResponse = await response.json();
        assert.equal(
          profileResponse.profile?.candidate?.fullName,
          'Foreign Owner Candidate',
          `${engine}: held profile response must belong to the foreign owner`,
        );
        assert.equal(
          profileResponse.profile?.candidate?.email,
          'foreign-owner@example.test',
          `${engine}: held profile response must carry the foreign owner's saved email`,
        );
        const foreignProfile = profileResponse.profile;
        assert.ok(foreignProfile);
        const foreignCandidate = foreignProfile.candidate;
        const foreignPreferences = foreignProfile.preferences;
        const savedProfileChecks = [
          Boolean(foreignCandidate.fullName.trim() && foreignCandidate.email.trim()),
          Boolean(foreignCandidate.location.trim()),
          [foreignCandidate.education, foreignCandidate.experience, foreignCandidate.projects].some(
            (entries) => entries.some((entry: string) => entry.trim().length > 0),
          ),
          foreignPreferences.titles.some((entry: string) => entry.trim().length > 0),
          foreignPreferences.techStack.some((entry: string) => entry.trim().length > 0),
        ];
        assert.equal(
          Math.round((savedProfileChecks.filter(Boolean).length / savedProfileChecks.length) * 100),
          80,
          `${engine}: the actual foreign-owner response must calculate to 80% completeness`,
        );
        foreignProfileRequest = route.request();
        foreignProfileFetched();
        await foreignProfileGate;
        try {
          await route.fulfill({
            status: response.status(),
            contentType: 'application/json',
            json: profileResponse,
          });
          resolveForeignProfileCompletion('fulfilled');
        } catch (error) {
          if (/aborted|closed|already handled|target page/i.test(String(error))) {
            resolveForeignProfileCompletion('cancelled');
            return;
          }
          rejectForeignProfileCompletion(
            error instanceof Error ? error : new Error('Could not complete held profile response'),
          );
          throw error;
        }
      };
      try {
        await page.route('**/api/profile', holdForeignProfile);
        await page.goto(`${origin}/dashboard`);
        await foreignProfileHeld;
        assert.ok(foreignProfileRequest, `${engine}: captured the held foreign profile request`);
        page.once('dialog', (dialog) => dialog.accept());
        await openAccountMenu(page);
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await page.getByRole('heading', { name: 'Select test account', exact: true }).waitFor();
        await selectFixtureAccount(accountEmail, password);
        await page
          .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
          .waitFor();
        const switchedCompleteness = page.locator('section[aria-label="Profile completeness"]');
        await switchedCompleteness
          .getByText('Profile completeness 100%', { exact: true })
          .waitFor();
        releaseForeignProfile();
        assert.equal(await foreignProfileCompletion, 'fulfilled');
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
            ),
        );
        assert.equal(
          await switchedCompleteness
            .getByRole('progressbar', { name: 'Profile completeness' })
            .getAttribute('aria-valuenow'),
          '100',
          `${engine}: a late or cancelled foreign-owner response must not replace owner A completeness`,
        );
        page.once('dialog', (dialog) => dialog.accept());
        await openAccountMenu(page);
        await page.getByRole('button', { name: 'Sign out', exact: true }).click();
        await page.getByRole('heading', { name: 'Select test account', exact: true }).waitFor();
        await selectFixtureAccount('foreign-owner@example.test', password);
        await page
          .getByRole('heading', { name: /^Good (morning|afternoon|evening)(!|,.*)$/ })
          .waitFor();
        await page
          .locator('section[aria-label="Profile completeness"]')
          .getByText('Profile completeness 80%', { exact: true })
          .waitFor();
      } finally {
        releaseForeignProfile();
        await page.unroute('**/api/profile', holdForeignProfile);
      }

      // Each route asserts a POSITIVE anchor belonging to the NEW owner
      // before asserting the absence of the old one. Without that, every
      // `count() === 0` below would pass vacuously on a page that simply had
      // not rendered yet — the precise shape of check-that-cannot-fail this
      // suite keeps finding. `quiet()` is deliberately not used here: /jobs
      // polls /api/searches every 5s unconditionally (see CS-55), so it never
      // goes quiet and the helper would time out on a healthy page.
      for (const [route, navLabel, heading, anchor] of [
        ['/jobs', 'Jobs', 'Find Your Next Role', 'Foreign Owner Secret Query'],
        ['/saved', 'Saved', 'Saved Leads', 'Foreign Owner Secret Role'],
        ['/applications', 'Applications', 'Applications', 'No leads with status'],
        ['/resume', 'Resume', 'Candidate Profile', 'No resumes uploaded.'],
        ['/preparation', 'Preparation', 'Resume & Interview Prep', 'Saved profile revision'],
      ] as const) {
        await page.getByRole('link', { name: navLabel, exact: true }).first().click();
        await page.waitForURL(`**${route}`);
        await page.getByRole('heading', { name: heading, exact: true }).waitFor();
        await page.getByText(anchor, { exact: false }).first().waitFor();
        if (route === '/applications') {
          await page.getByText(/Open a saved job and record its application/).waitFor();
          const savedJobs = page.getByRole('link', { name: 'Open saved jobs', exact: true });
          assert.equal(await savedJobs.getAttribute('href'), '/saved');
        }
        for (const secret of [
          'React Engineer',
          'Senior React Engineer',
          `Private synthetic ${engine} notes`,
          'Synthetic Candidate',
        ]) {
          assert.equal(
            await page.getByText(secret, { exact: true }).count(),
            0,
            `${engine} ${route} showed the previous session's "${secret}" after sign-out`,
          );
        }
      }

      // CS-36 AC2, the assertion that is actually load-bearing. The loop
      // above is near-decorative and the review said so precisely: three of
      // its four secrets live in form controls, which `getByText` cannot see
      // at all, and the fourth sits on a surface whose refetch has already
      // replaced the stale value by the time its anchor resolves.
      //
      // The profile is different in kind. `profile-editor.tsx:397-400` uses
      // `queryKey: ['profile']` with `staleTime: Infinity` and
      // `refetchOnWindowFocus: false`, and that key carries NO owner. So a
      // surviving cache is not a flash here — the previous owner's profile
      // would persist INDEFINITELY for the next owner, with no refetch to
      // correct it. `.inputValue()` is the matcher this file already uses on
      // this exact field at :1772, :1833 and :1859.
      //
      // The name asserted is the one the IMMEDIATELY PRECEDING session held
      // (:1843), not an older one from a session already cleared at :1265 —
      // asserting a stale-by-two-boundaries value would be vacuous. Wait for
      // this owner's distinct positive value before checking owner A is absent.
      await page.getByRole('link', { name: 'Resume', exact: true }).first().click();
      await page.waitForURL('**/resume');
      await page.getByRole('heading', { name: 'Candidate Profile', exact: true }).waitFor();
      await page.getByLabel('Full Name', { exact: true }).waitFor({ state: 'visible' });
      assert.notEqual(
        await page.getByLabel('Full Name', { exact: true }).inputValue(),
        'Updated In Another Session',
        `${engine} /resume restored the previous session's profile from cache`,
      );
      assert.equal(
        await page.getByLabel('Full Name', { exact: true }).inputValue(),
        'Foreign Owner Candidate',
        `${engine} /resume did not load the foreign owner's distinct profile`,
      );
      assert.deepEqual(
        errors.filter((error) => !expectedAuthenticatedJourneyConsoleErrors.has(error)),
        [],
        `${engine} authenticated UI journey produced unexpected browser runtime errors\n${recentRequestEvents.slice(-20).join('\n')}`,
      );
      if (warningDiagnostics) {
        const correlation = observedWarnings.map((warning) => ({
          category: warning.category,
          paths: warning.paths,
          locationPath: warning.locationPath,
          pagePath: warning.pagePath,
          candidateRequests: [...diagnosticRequests.values()]
            .filter(
              (request) => request.epoch === warning.epoch && warning.paths.includes(request.path),
            )
            .map((request) => {
              const nearestEventDeltaMs = Math.min(
                ...request.events.map((event) => Math.abs(event.at - warning.at)),
              );
              return {
                id: request.id,
                method: request.method,
                path: request.path,
                resourceType: request.resourceType,
                isNavigation: request.isNavigation,
                pagePath: request.pagePath,
                samePageRoute: request.pagePath === warning.pagePath,
                correlatedWithin10s: nearestEventDeltaMs <= 10000,
                nearestEventDeltaMs,
                events: request.events.map((event) => event.kind),
              };
            }),
        }));
        process.stdout.write(`Firefox warning diagnostic: ${JSON.stringify(correlation)}\n`);
      }
      assert.deepEqual(
        await unhandledRejections(page),
        [],
        `${engine} authenticated UI journey produced an unhandled promise rejection`,
      );
      // Let in-flight network handlers settle before disposing the browser
      // context. Closing Chromium with a `route.fetch()` callback still active
      // can reject against Playwright's already-disposed request context.
      await page.unrouteAll({ behavior: 'wait' });
      process.stdout.write(
        `${engine}: search/export/cancellation, saved leads/notes/archive/conflicts, profile, logout, required responsive-width checks passed\n`,
      );
    } finally {
      await browser.close();
    }
  }
  // Exercise the actual executable test-access contract without the legacy
  // password-fixture routes above. No network responses are replaced here.
  await app.close();
  const testApp = await createApp(database, origin, async () => true, {
    testAccess: { mode: 'local' },
  });
  try {
    await testApp.listen({ host: '127.0.0.1', port: API_PORT });
    for (const [engine, browserType] of notificationLifecycleOnly || profilePhotoOnly
      ? []
      : uiBrowsers) {
      const browser = await browserType.launch();
      try {
        const page = await browser.newPage();
        await installUnhandledRejectionGuard(page);
        const runtimeErrors: string[] = [];
        page.on('console', (message) => {
          if (message.type() === 'error') {
            runtimeErrors.push(browserConsoleErrorKind(message));
          }
        });
        page.on('pageerror', () => runtimeErrors.push('uncaught page exception'));
        page.on('crash', () => runtimeErrors.push('page crashed'));
        const consoleSentinel = page.waitForEvent(
          'console',
          (message) =>
            message.type() === 'error' && message.text() === 'careerscope-runtime-guard-sentinel',
        );
        await page.evaluate(() => console.error('careerscope-runtime-guard-sentinel'));
        await consoleSentinel;
        assert.deepEqual(runtimeErrors, ['synthetic console sentinel']);
        runtimeErrors.length = 0;
        await page.goto(`${origin}/sign-in`);
        await page.getByRole('heading', { name: 'Select test account', exact: true }).waitFor();
        assert.equal(await page.locator('input[type="password"]').count(), 0);
        assert.equal(
          await page.getByRole('button', { name: 'Create account', exact: true }).count(),
          0,
        );
        for (const user of testUsers) {
          assert.equal(await page.getByRole('button').filter({ hasText: user.email }).count(), 1);
        }
        await accessible(page, engine, 'real test selector', 'Select test account');
        for (const width of responsiveWidthsEndingAt(1440)) {
          await page.setViewportSize({ width, height: 900 });
          assert.equal(
            await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
            false,
          );
        }
        let previousOwner: string | undefined;
        for (const user of testUsers) {
          const button = page.getByRole('button').filter({ hasText: user.email });
          await button.focus();
          await button.press('Enter');
          await page.waitForURL('**/dashboard');
          const session = await (await page.request.get(`${origin}/api/session`)).json();
          assert.equal(session.email, user.email);
          assert.equal(session.testUser, user.role);
          if (previousOwner) assert.notEqual(session.owner, previousOwner);
          previousOwner = session.owner;
          await accessible(
            page,
            engine,
            `${user.role} dashboard`,
            /^Good (morning|afternoon|evening)(!|,.*)$/,
          );
          await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
          await page.waitForURL('**/settings');
          await page.getByRole('heading', { name: 'Account security', exact: true }).waitFor();
          assert.equal(await page.locator('input[type="password"]').count(), 0);
          await accessible(page, engine, `${user.role} test settings`, 'Settings');
          page.once('dialog', (dialog) => dialog.accept());
          await openAccountMenu(page);
          await page.getByRole('button', { name: 'Sign out', exact: true }).click();
          await page.getByRole('heading', { name: 'Select test account', exact: true }).waitFor();
          assert.equal(
            (await (await page.request.get(`${origin}/api/session`)).json()).authenticated,
            false,
          );
        }
        assert.deepEqual(
          await unhandledRejections(page),
          [],
          `${engine} test-account selector produced an unhandled promise rejection`,
        );
        assert.deepEqual(
          runtimeErrors,
          [],
          `${engine} test selector journey produced runtime errors`,
        );
        process.stdout.write(
          `${engine}: real two-account selector, session switching, keyboard, eight-width reflow and axe passed\n`,
        );
      } finally {
        await browser.close();
      }
    }
  } finally {
    await testApp.close();
  }
} finally {
  if (filesWorker && filesWorker.exitCode === null && filesWorker.signalCode === null) {
    const closed = once(filesWorker, 'close');
    filesWorker.kill('SIGKILL');
    await closed;
  }
  await filesQueue.destroy().catch(() => {});
  await filesQueue.close();
  resumeStorage.close();
  await app.close();
  await database.close();
  await admin.pool.query(`DROP DATABASE "${name}"`);
  await admin.close();
  await rm(resumeDirectory, { recursive: true, force: true });
}
