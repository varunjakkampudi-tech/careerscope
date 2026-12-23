/**
 * Outbox publisher process. Loops once a second: sends unpublished commands to their queues,
 * materialises due interview reminders, settles dead letters, and reports backlog health.
 * Once a minute it also runs the scheduled notification generators (job-match
 * alerts, application reminders, saved-search alerts, digest release) on the unified spine; email
 * itself drains in the API process, which alone holds the Resend key.
 * Depends on `@careerscope/core` for all state.
 */

import { setTimeout as delay } from 'node:timers/promises';
import {
  Database,
  BullSearchQueue,
  LocalQueue,
  configuration,
  installProcessFailureHandlers,
  logFailure,
  logger,
  publishPending,
  reconcileDeadLetter,
  shutdownSignal,
  ResumeUploadRepository,
  publishDueInterviewReminders,
  generateJobMatchAlerts,
  generateApplicationReminders,
  generateSavedSearchAlerts,
  releaseDueDigests,
} from '@careerscope/core';

installProcessFailureHandlers();

let database: Database | undefined;
let searchQueue: BullSearchQueue | LocalQueue | undefined;
let filesQueueOpen: LocalQueue | undefined;
let cleaned = false;

try {
  const env = configuration(process.env, { emailOtpSecrets: false });
  const db = new Database(env.DATABASE_URL);
  database = db;
  const queue =
    env.SEARCH_QUEUE_TRANSPORT === 'bullmq'
      ? new BullSearchQueue(db, env.SEARCH_QUEUE_REDIS_URL!)
      : new LocalQueue(env.QUEUE_REDIS_URL);
  searchQueue = queue;
  const shutdown = shutdownSignal();
  // The files queue has no alternative transport regardless of the search setting.
  const filesQueue =
    process.env.RESUME_STORAGE_DIRECTORY && process.env.RESUME_STORAGE_KEY_FILE
      ? new LocalQueue(env.QUEUE_REDIS_URL)
      : undefined;
  filesQueueOpen = filesQueue;
  const uploads = new ResumeUploadRepository(db);
  // Backlog is reported once a minute; it warns when a lease expired, work is older than five minutes, or a dead letter exists.
  const backlogIntervalMs = 60000;
  const backlogWarnSeconds = 300;
  let lastBacklogReport = 0;
  // Job-match, application and digest generation is minute-scale work; the
  // generators are idempotent, so a missed or repeated pass is harmless.
  const notificationGenerationIntervalMs = 60000;
  let lastNotificationGeneration = 0;
  const reportBacklog = async () => {
    if (Date.now() - lastBacklogReport < backlogIntervalMs) return;
    const backlog = await db.backlog();
    lastBacklogReport = Date.now();
    // Durable counters cannot see published work stuck in or dropped by the queue.
    const depth = queue instanceof LocalQueue ? await queue.depth() : undefined;
    const files = await filesQueue?.depth();
    const stalled =
      backlog.expiredLeases > 0 ||
      (backlog.oldestUnpublishedSeconds ?? 0) > backlogWarnSeconds ||
      (backlog.oldestRunningSeconds ?? 0) > backlogWarnSeconds ||
      (depth?.deadLetter ?? 0) > 0 ||
      (files?.deadLetter ?? 0) > 0;
    logger[stalled ? 'warn' : 'info'](
      { ...backlog, searchQueue: depth, filesQueue: files },
      stalled
        ? 'Durable work is not settling; expired leases, aged outbox records or dead letters remain'
        : 'durable work backlog',
    );
  };
  try {
    await filesQueue?.initialize(process.env.FILES_QUEUE_NAME ?? 'careerscope-files');
    if (queue instanceof LocalQueue) await queue.initialize('careerscope-search');
    else await queue.initialize();
    logger.info('outbox publisher ready');
    while (!shutdown.signal.aborted) {
      try {
        try {
          await publishPending(db, {
            'search.collect': queue,
            'search.recompute': queue,
            'resume.parse': filesQueue,
          });
        } catch (error) {
          // One poison outbox command must not stop reminders, notification
          // generation or digests in this or later iterations.
          logFailure(error, {}, 'Outbox publish failed; records remain available for retry');
        }
        try {
          const created = await publishDueInterviewReminders(db);
          if (created > 0)
            logger.info({ created }, 'due interview reminders made available in-app');
        } catch (error) {
          // The durable interview schedule is the retry source. Never log the
          // user, round title, contacts, or notes when a reminder scan fails.
          logFailure(
            error,
            {},
            'Due interview reminders could not be materialized; they remain retryable',
          );
        }
        if (Date.now() - lastNotificationGeneration >= notificationGenerationIntervalMs) {
          lastNotificationGeneration = Date.now();
          // Each generator is attempted even when another fails; counts only
          // are logged, never owners, postings or applications.
          const generation: Record<string, number> = {};
          for (const [name, generate] of [
            ['jobMatchAlerts', generateJobMatchAlerts],
            ['applicationReminders', generateApplicationReminders],
            ['savedSearchAlerts', generateSavedSearchAlerts],
            ['digestsReleased', releaseDueDigests],
          ] as const) {
            try {
              generation[name] = await generate(db);
            } catch (error) {
              logFailure(
                error,
                {},
                `Scheduled notification generation (${name}) failed; it remains retryable`,
              );
            }
          }
          if (Object.values(generation).some((count) => count > 0))
            logger.info(generation, 'scheduled notifications generated');
        }
        // A dead letter that does not match a stored command must not stop the other reconciliations or the backlog report.
        if (filesQueue) {
          try {
            const failedResume = await filesQueue.receiveDeadLetter();
            if (failedResume)
              await reconcileDeadLetter(db, failedResume, 'resume.parse', (command, fence) =>
                uploads.settleParse(command, fence, {
                  status: 'rejected',
                  errorCode: 'processing_failed',
                }),
              );
          } catch (error) {
            logFailure(error, {}, 'Resume dead letter could not be reconciled');
          }
        }
        if (queue instanceof LocalQueue) {
          try {
            const deadLetter = await queue.receiveDeadLetter();
            if (deadLetter) await reconcileDeadLetter(db, deadLetter);
          } catch (error) {
            logFailure(error, {}, 'Search dead letter could not be reconciled');
          }
        }
      } catch (error) {
        logFailure(error, {}, 'Outbox publish failed; records remain available for retry');
      } finally {
        try {
          await reportBacklog();
        } catch (error) {
          logFailure(error, {}, 'Backlog report failed');
        }
      }
      await delay(1000, undefined, { signal: shutdown.signal }).catch(() => {});
    }
  } finally {
    cleaned = true;
    await queue.close();
    await filesQueue?.close();
    await db.close();
    shutdown.close();
  }
} catch (error) {
  // Bounds cleanup: a hung close must not keep the process alive.
  setTimeout(() => process.exit(1), 5000).unref();
  logFailure(error, {}, 'Startup failed');
  // Open Redis clients or a pool would keep the event loop alive, so release them and exit explicitly.
  if (!cleaned) {
    await searchQueue?.close().catch(() => {});
    await filesQueueOpen?.close().catch(() => {});
    await database?.close().catch(() => {});
  }
  process.exit(1);
}
