/**
 * API process entry point: loads configuration, connects Postgres and Redis, builds the app from
 * `app.ts`, listens on loopback and shuts down cleanly on SIGINT or SIGTERM. A clean shutdown that
 * has not finished after 10 seconds, or a second signal during cleanup, exits 1 immediately.
 */

import { randomUUID } from 'node:crypto';
import {
  appendAiUsageLedger,
  createAiGatewayFromEnv,
  Database,
  NotificationOutbox,
  ResendNotificationTransport,
  configuration,
  configuredFileResumeStorage,
  ResendEmailOtpProvider,
  installProcessFailureHandlers,
  logFailure,
  logger,
  rateLimiter,
  shutdownSignal,
  testAccessConfiguration,
} from '@careerscope/core';
import { API_PORT } from '@careerscope/shared';
import { createApp } from './app.js';

installProcessFailureHandlers();

// Registered before any resource is opened: a SIGINT or SIGTERM during any startup step must reach the
// cleanup below instead of taking the default handler, which would exit without closing anything.
const shutdown = shutdownSignal();
// Once a signal is received, cleanup is bounded: if closing hangs the process exits 1 after this long,
// the same bound idea as the failure path below. The timer is cleared when cleanup finishes.
const CLEAN_SHUTDOWN_LIMIT_MS = 10_000;
let forcedExit: NodeJS.Timeout | undefined;
// shutdownSignal() listens with process.once, so a second SIGINT or SIGTERM during cleanup would reach
// the default handler. This one exits immediately with status 1 instead.
const exitImmediately = () => process.exit(1);
shutdown.signal.addEventListener(
  'abort',
  () => {
    forcedExit = setTimeout(exitImmediately, CLEAN_SHUTDOWN_LIMIT_MS);
    forcedExit.unref();
    process.on('SIGINT', exitImmediately);
    process.on('SIGTERM', exitImmediately);
  },
  { once: true },
);
let database: Database | undefined;
let limiter: Awaited<ReturnType<typeof rateLimiter>> | undefined;
let resumeStorage: Awaited<ReturnType<typeof configuredFileResumeStorage>>;
let app: Awaited<ReturnType<typeof createApp>> | undefined;
let cleaned = false;
let stopReclaim: (() => void) | undefined;
let stopNotificationEmail: (() => void) | undefined;

/** True when `error` is the abort caused by the shutdown signal rather than a real failure. */
function isShutdownAbort(error: unknown, signal: AbortSignal): boolean {
  return (
    signal.aborted &&
    (error === signal.reason || (error instanceof Error && error.name === 'AbortError'))
  );
}

try {
  const env = configuration();
  const emailOtp =
    env.EMAIL_OTP_ENABLED === 'true'
      ? {
          secret: Buffer.from(env.EMAIL_OTP_HMAC_SECRET!, 'utf8'),
          provider: new ResendEmailOtpProvider(
            env.RESEND_API_KEY!,
            env.RESEND_FROM_EMAIL,
            fetch,
            // The logo is served by the web app. Mail clients fetch it, so it needs a public HTTPS origin.
            env.APP_ORIGIN.startsWith('https://')
              ? `${env.APP_ORIGIN}/brand/logo-full-transparent.png`
              : undefined,
          ),
        }
      : undefined;
  database = new Database(env.DATABASE_URL);
  try {
    limiter = await rateLimiter(env.REDIS_URL);
    shutdown.signal.throwIfAborted();
    const openLimiter = limiter;
    resumeStorage = await configuredFileResumeStorage();
    shutdown.signal.throwIfAborted();
    // AI gateway singleton (10.07/10.14), built once from the environment
    // and shared by the bullet-rewrite route and the admin AI usage registry
    // (16.17) so both see the same in-process budget ledger. Building it
    // makes no call; it stays disabled unless configuration explicitly
    // enables it (US$1 hard cap, zero-data-retention routing), and a present
    // provider key alone never enables anything.
    const ledgerDatabase = database;
    const aiGateway = createAiGatewayFromEnv(process.env, {
      // Settlement alerts: a failed durable-ledger append surfaces as a
      // warning with metadata only (no prompt/response/key material).
      logger: (event) => {
        if (event.usageCallbackFailed)
          logger.warn(event, 'AI settlement ledger append failed; reconcile AI spend');
        else logger.info(event, 'AI gateway usage');
      },
      // Durable ledger (10.14/16.17): settled attempts append metadata-only
      // rows so spend survives restarts. Disabled gateway writes nothing.
      onUsage: async (record) => {
        const appended = await appendAiUsageLedger(
          (sql, params) => ledgerDatabase.pool.query(sql, params),
          randomUUID(),
          record,
        );
        // A settled attempt that was not recorded must alert via the
        // gateway logger above, never pass as recorded spend.
        if (!appended && record.attempts >= 1)
          throw new Error('AI usage ledger append refused a settled attempt');
      },
    });
    app = await createApp(database, env.APP_ORIGIN, openLimiter.consume, {
      registrationEnabled: env.REGISTRATION_ENABLED === 'true',
      recruiterPortalEnabled: env.RECRUITER_PORTAL_ENABLED === 'true',
      referralsEnabled: env.REFERRALS_ENABLED === 'true',
      registrationPolicy:
        env.LEGAL_TERMS_VERSION &&
        env.LEGAL_TERMS_URL &&
        env.LEGAL_PRIVACY_VERSION &&
        env.LEGAL_PRIVACY_URL &&
        env.LEGAL_MARKETING_VERSION
          ? {
              termsVersion: env.LEGAL_TERMS_VERSION,
              termsUrl: env.LEGAL_TERMS_URL,
              privacyVersion: env.LEGAL_PRIVACY_VERSION,
              privacyUrl: env.LEGAL_PRIVACY_URL,
              marketingVersion: env.LEGAL_MARKETING_VERSION,
            }
          : undefined,
      // Admin provider view (16.13): configured/not booleans only; the
      // credential values themselves never leave this process.
      providerCredentialConfigured: {
        adzuna: Boolean(process.env.ADZUNA_APP_ID?.trim() && process.env.ADZUNA_APP_KEY?.trim()),
        jooble: Boolean(process.env.JOOBLE_API_KEY?.trim()),
        jsearch: Boolean(process.env.RAPIDAPI_KEY?.trim()),
        gmail: Boolean(
          process.env.GMAIL_CLIENT_ID?.trim() &&
          process.env.GMAIL_CLIENT_SECRET?.trim() &&
          process.env.GMAIL_REFRESH_TOKEN?.trim(),
        ),
      },
      aiGateway,
      aiCredentialConfigured: Boolean(process.env.OPENROUTER_API_KEY?.trim()),
      testAccess: testAccessConfiguration(process.env, env.APP_ORIGIN),
      emailOtp,
      readiness: async () => {
        await openLimiter.client.ping();
      },
      resumeStorage: resumeStorage
        ? {
            bucket: resumeStorage.bucket,
            parsedContentCipher: resumeStorage.parsedContentCipher.bind(resumeStorage),
            initialize: resumeStorage.initialize.bind(resumeStorage),
            put: resumeStorage.put.bind(resumeStorage),
            get: resumeStorage.get.bind(resumeStorage),
            recoverVersion: resumeStorage.recoverVersion.bind(resumeStorage),
            cancelUpload: resumeStorage.cancelUpload.bind(resumeStorage),
            delete: resumeStorage.delete.bind(resumeStorage),
          }
        : undefined,
    });
    shutdown.signal.throwIfAborted();
    // Reclaim removes only temporaries older than 10 minutes; a writer stalled past that bound retries once.
    // The API owns resume writes, so it also sweeps periodically; the timer is unreferenced and logs counts only.
    if (resumeStorage) {
      const reclaimed = await resumeStorage.reclaimTemporariesAtStartup(shutdown.signal);
      if (reclaimed.removed) logger.warn(reclaimed, 'Reclaimed stale resume temporaries');
      stopReclaim = resumeStorage.startReclaimSweep({
        onResult: (result) => {
          if (result.removed || result.markersRemoved)
            logger.info(
              { temporaries: result.removed, markers: result.markersRemoved },
              'Resume storage sweep reclaimed entries',
            );
        },
        onError: (error) => logFailure(error, {}, 'Resume storage sweep failed'),
      });
    }
    // Notification email drains here, not in the publisher worker: this
    // process alone holds the Resend key (see docs/operations/SECRETS.md).
    // Without a configured provider nothing is claimed, so email stays
    // pending fail-closed instead of being sent or dropped.
    if (emailOtp?.provider.sendNotice) {
      const outbox = new NotificationOutbox(database);
      const transport = new ResendNotificationTransport(database, emailOtp.provider);
      let draining = false;
      const drain = async () => {
        if (draining || shutdown.signal.aborted) return;
        draining = true;
        try {
          const claimed = await outbox.deliverBatch({ email: transport }, 20);
          if (claimed > 0) logger.info({ claimed }, 'notification email deliveries processed');
        } catch (error) {
          logFailure(error, {}, 'Notification email drain failed; deliveries remain retryable');
        } finally {
          draining = false;
        }
      };
      const timer = setInterval(() => void drain(), 30_000);
      timer.unref();
      stopNotificationEmail = () => clearInterval(timer);
      void drain();
    }
    await app.listen({ host: '127.0.0.1', port: API_PORT });
    // Ties a running process to the source it was built from. Deliberately not on
    // /api/health, which is unauthenticated.
    logger.info(
      { port: API_PORT, revision: process.env.CAREERSCOPE_REVISION ?? 'unknown' },
      'API listening',
    );
    if (!shutdown.signal.aborted)
      await new Promise<void>((resolve) =>
        shutdown.signal.addEventListener('abort', () => resolve(), { once: true }),
      );
  } catch (error) {
    // A shutdown signal that interrupts startup is a clean stop, not a failure, even when the step it
    // interrupted then fails (for example a connection that gives up). Cleanup runs once in the finally
    // block and the process exits 0, within the forced-exit bound above.
    if (!shutdown.signal.aborted) throw error;
    if (!isShutdownAbort(error, shutdown.signal))
      logFailure(error, {}, 'Startup step failed after shutdown was requested');
    logger.info('Shutdown requested during startup');
  } finally {
    // Close in this order (a source-order test guards it): stop the sweep, drain the app, then the
    // rate limiter, the database and resume storage that the app was using.
    stopReclaim?.();
    stopNotificationEmail?.();
    await app?.close();
    await limiter?.close();
    await database?.close();
    resumeStorage?.close();
    shutdown.close();
    clearTimeout(forcedExit);
    process.removeListener('SIGINT', exitImmediately);
    process.removeListener('SIGTERM', exitImmediately);
    cleaned = true;
  }
} catch (error) {
  // Bounds cleanup: a hung close must not keep the process alive.
  setTimeout(() => process.exit(1), 5000).unref();
  logFailure(error, {}, 'Startup failed');
  // An open Redis client or pool would keep the event loop alive, so release them and exit explicitly.
  if (!cleaned) {
    await limiter?.close().catch(() => {});
    await database?.close().catch(() => {});
    try {
      resumeStorage?.close();
    } catch {
      // Exiting regardless.
    }
  }
  process.exit(1);
}
