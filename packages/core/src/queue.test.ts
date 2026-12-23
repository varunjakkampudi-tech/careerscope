import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Command } from './commands.js';
import { LocalQueue } from './queue.js';

// `LocalQueue.send` idempotency, mirroring `BullSearchQueue.send`: the
// publisher republishes at-least-once, so one command must never stack
// duplicate jobs. The BullMQ queue is faked; only the send decision runs.

function command(): Command {
  return {
    id: randomUUID(),
    type: 'search.collect',
    version: 1,
    aggregateId: randomUUID(),
    ownerId: randomUUID(),
    occurredAt: new Date().toISOString(),
    correlationId: randomUUID(),
  };
}

type FakeJob = {
  data: Command;
  getState: () => Promise<string>;
  retry: (state: string) => Promise<void>;
};

function queueWith(existing: FakeJob | undefined) {
  const added: Array<{ type: string; data: Command; jobId?: string }> = [];
  const local = new LocalQueue('redis://127.0.0.1:6379');
  const internals = local as unknown as { queue: unknown; worker: unknown };
  internals.worker = {};
  internals.queue = {
    getJob: async () => existing,
    add: async (type: string, data: Command, options?: { jobId?: string }) => {
      added.push({ type, data, jobId: options?.jobId });
    },
  };
  return { local, added };
}

test('send enqueues with the command id as the job id', async () => {
  const value = command();
  const { local, added } = queueWith(undefined);
  await local.send(value);
  assert.deepEqual(added, [{ type: 'search.collect', data: value, jobId: value.id }]);
});

test('send is a no-op while the same job is still queued', async () => {
  const value = command();
  const { local, added } = queueWith({
    data: value,
    getState: async () => 'waiting',
    retry: async () => assert.fail('a waiting job must not be retried'),
  });
  await local.send(value);
  assert.deepEqual(added, []);
});

test('send retries a terminal job instead of adding a duplicate', async () => {
  const value = command();
  const retried: string[] = [];
  const { local, added } = queueWith({
    data: value,
    getState: async () => 'failed',
    retry: async (state) => {
      retried.push(state);
    },
  });
  await local.send(value);
  assert.deepEqual(retried, ['failed']);
  assert.deepEqual(added, []);
});

test('send refuses an existing job carrying different data', async () => {
  const value = command();
  const { local, added } = queueWith({
    data: { ...value, aggregateId: randomUUID() },
    getState: async () => 'waiting',
    retry: async () => undefined,
  });
  await assert.rejects(local.send(value), /Queue data mismatch/);
  assert.deepEqual(added, []);
});
