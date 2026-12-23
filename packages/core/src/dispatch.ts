/**
 * Moves commands between the database outbox and the queue: `publishPending` sends, and
 * `consumeMessage` runs a delivered message under a lease. Used by the publisher and search worker entry points.
 */

import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import { commandSchema, retryDelay, type Command } from './commands.js';
import type { Database } from './database.js';
import { logFailure } from './failure.js';
import { logger } from './runtime.js';
import type { LocalQueue, QueueMessage as Message } from './queue.js';

/** Executes one command. `fence` identifies the attempt; return true only after the result is durably committed. */
export type Handler = (command: Command, fence: number, signal: AbortSignal) => Promise<boolean>;
/** Queue to use for each command type; types without a route are not published. */
export type QueueRoutes = Partial<Record<Command['type'], Pick<LocalQueue, 'send'>>>;

/**
 * Sends unpublished outbox commands (see `Database.unpublished`) and marks each published after the
 * send. A crash between the two repeats the send, which is safe because consumers de-duplicate with fences.
 * Returns how many were published.
 *
 * Each record is attempted in isolation: `unpublished` is oldest-first, so a
 * single poison record (a stored command the current schema refuses, or a
 * queue send that keeps failing for that one command) would otherwise head
 * every batch and starve every later command on every publisher pass. The
 * first failure is rethrown after the batch so the publisher still logs it
 * and the failed record stays unpublished for the next pass.
 */
export async function publishPending(database: Database, queues: QueueRoutes) {
  let published = 0;
  let failure: unknown;
  const types = (Object.keys(queues) as Command['type'][]).filter((type) => queues[type]);
  // Keep paging past failed records: 20 poison rows at the head must not
  // starve every later command. Attempted ids are excluded from the next
  // page; the loop ends when a page returns nothing new.
  const attempted: string[] = [];
  for (;;) {
    const batch = await database.unpublished(types, attempted);
    if (batch.length === 0 || batch.every((record) => attempted.includes(record.id))) break;
    for (const record of batch) {
      attempted.push(record.id);
      try {
        const command = commandSchema.parse(record.command);
        // A stored command whose inner id differs from its outbox row id is
        // poison: sending it would enqueue under the wrong job id, mark the
        // wrong row published, and the consumer would refuse it as not
        // matching a durable command on every pass. Surface it like a parse
        // failure instead, leaving the row unpublished for inspection.
        if (command.id !== record.id)
          throw new Error('Outbox command id does not match its row id');
        const queue = queues[command.type];
        if (!queue) continue;
        await queue.send(command);
        await database.published(command.id);
        published += 1;
      } catch (error) {
        failure ??= error;
      }
    }
  }
  if (failure) throw failure;
  return published;
}

/**
 * Processes one delivered message. It checks the message against the stored command, claims a lease,
 * heartbeats while the handler runs, then acknowledges on durable completion. Returns `completed`,
 * `duplicate`, `busy`, `failed` or `interrupted`. After repeated attempts the command is failed
 * (dead-lettered); otherwise the lease is released and the message becomes visible again after a backoff delay.
 */
export async function consumeMessage(
  database: Database,
  queue: LocalQueue,
  message: Message,
  type: Command['type'],
  handler: Handler,
  shutdown: AbortSignal,
  fail: (command: Command, fence: number) => Promise<boolean> = (command, fence) =>
    database.fail(command, fence),
) {
  const receipt = message.ReceiptHandle;
  if (!receipt) throw new Error('Queue message has no receipt');
  let decoded: unknown;
  try {
    decoded = JSON.parse(message.Body ?? '');
  } catch {
    throw new Error('Invalid queue message');
  }
  const command = commandSchema.parse(decoded);
  const stored = await database.command(command.id);
  if (command.type !== type || !stored || !isDeepStrictEqual(command, stored)) {
    throw new Error('Queue message does not match a durable command');
  }
  if (shutdown.aborted) return 'interrupted';
  const fence = await database.claim(command.id);
  if (fence === null) {
    if ((await database.executionStatus(command.id)) === 'completed') {
      await queue.acknowledge(receipt);
      return 'duplicate';
    }
    if ((await database.executionStatus(command.id)) === 'failed') {
      // Terminal, like `completed`: the durable execution already settled, so
      // this redelivery is a duplicate. Acknowledge it instead of letting the
      // message cycle through visibility expiry until the queue dead-letters
      // work whose outcome is already recorded.
      await queue.acknowledge(receipt);
      return 'failed';
    }
    return 'busy';
  }
  // Fence counts attempts, so more than five claims means the command has used its retry budget.
  if (fence > 5) {
    // Acknowledge once the failure is durably recorded, like a redelivered
    // failed command: leaving the message leased only cycles it through
    // visibility expiry for an outcome that is already settled. When the
    // fail did not land (lease lost), hand the message back instead.
    if (await fail(command, fence)) await queue.acknowledge(receipt);
    else await queue.visibility(receipt, 1).catch(() => {});
    return 'failed';
  }
  const control = new AbortController();
  const heartbeatStop = new AbortController();
  const signal = AbortSignal.any([shutdown, control.signal]);
  let heartbeatFailed = false;
  // Lease is 60 s and renewed every 15 s with the queue visibility, so one slow renewal does not lose the lease.
  const heartbeat = async () => {
    try {
      while (!heartbeatStop.signal.aborted) {
        await delay(15_000, undefined, { signal: heartbeatStop.signal });
        if (!(await database.renew(command.id, fence))) throw new Error('Command lease lost');
        await queue.visibility(receipt, 60);
      }
    } catch (error) {
      if (!heartbeatStop.signal.aborted) {
        logFailure(
          error,
          {
            commandId: command.id,
            executionId: command.id,
            fence,
            attempt: Number(message.Attributes?.ApproximateReceiveCount ?? 1),
          },
          'Command heartbeat failed',
        );
        heartbeatFailed = true;
        control.abort(new Error('Command heartbeat failed'));
      }
    }
  };
  const renewing = heartbeat();
  const startedAt = performance.now();
  // Completes the requestId -> runId -> executionId -> attempt chain.
  const settled = (outcome: string) =>
    logger.info(
      {
        executionId: command.id,
        runId: command.aggregateId,
        jobType: command.type,
        attempt: Number(message.Attributes?.ApproximateReceiveCount ?? 1),
        fence,
        outcome,
        durationMs: Math.round(performance.now() - startedAt),
      },
      'Command execution settled',
    );
  try {
    const committed = await handler(command, fence, signal);
    if (!committed) throw new Error('Command result was not committed');
    if ((await database.executionStatus(command.id)) !== 'completed') {
      throw new Error('Handler returned without durable completion');
    }
    await queue.acknowledge(receipt);
    settled('completed');
    return 'completed';
  } catch (error) {
    const count = Number(message.Attributes?.ApproximateReceiveCount ?? 1);
    logFailure(
      error,
      { commandId: command.id, executionId: command.id, fence, attempt: count },
      'Command execution failed',
    );
    let deadLettered = false;
    if ((fence >= 5 || count >= 5) && !shutdown.aborted && !heartbeatFailed) {
      deadLettered = await fail(command, fence);
      settled('dead-lettered');
    } else {
      await database.release(command.id, fence);
      settled('released');
    }
    // A failed hand-back must not replace the handler's error, which is the one the caller needs.
    // A durably dead-lettered command is acknowledged instead of handed back:
    // its outcome is settled, so a redelivery could only be acked as a
    // duplicate after cycling through visibility expiry.
    await (
      deadLettered
        ? queue.acknowledge(receipt)
        : queue.visibility(
            receipt,
            Math.max(
              1,
              Math.ceil(retryDelay(Number.isInteger(count) && count > 0 ? count : 1) / 1000),
            ),
          )
    ).catch((handBackError: unknown) =>
      logFailure(
        handBackError,
        { commandId: command.id, fence, attempt: count },
        'Queue message could not be returned for retry',
      ),
    );
    throw error;
  } finally {
    heartbeatStop.abort();
    control.abort();
    await renewing;
    if (heartbeatFailed) await database.release(command.id, fence);
  }
}

/** Marks a dead-lettered command failed in the database, if it matches a stored command and nobody else holds its lease. */
export async function reconcileDeadLetter(
  database: Database,
  message: Message,
  type: Command['type'] | readonly Command['type'][] = ['search.collect', 'search.recompute'],
  fail: (command: Command, fence: number) => Promise<boolean> = (command, fence) =>
    database.fail(command, fence),
) {
  const command = commandSchema.parse(JSON.parse(message.Body ?? ''));
  const stored = await database.command(command.id);
  const supported = Array.isArray(type) ? type : [type];
  if (!stored || !isDeepStrictEqual(stored, command) || !supported.includes(command.type)) {
    throw new Error('Dead letter does not match a supported durable command');
  }
  const fence = await database.claim(command.id);
  if (fence !== null) return fail(command, fence);
  return false;
}
