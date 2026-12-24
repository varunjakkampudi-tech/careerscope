import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseProgressEventData,
  parseSnapshotEventData,
  sourceProgressRows,
} from './search-progress.js';

test('a requested source with no event or outcome stays waiting (unknown)', () => {
  assert.deepEqual(sourceProgressRows(['remoteok', 'lever'], [], null), [
    { source: 'remoteok', state: 'waiting', accepted: null, limited: false },
    { source: 'lever', state: 'waiting', accepted: null, limited: false },
  ]);
});

test('started then finished events merge in request order with counts', () => {
  const rows = sourceProgressRows(
    ['lever', 'remoteok'],
    [
      { sourceProgress: { source: 'remoteok', state: 'started' } },
      { sourceProgress: null },
      {
        sourceProgress: {
          source: 'remoteok',
          state: 'completed',
          accepted: 7,
          limited: false,
          errorCode: null,
        },
      },
      { sourceProgress: { source: 'lever', state: 'started' } },
    ],
    null,
  );
  assert.deepEqual(rows, [
    { source: 'lever', state: 'started', accepted: null, limited: false },
    { source: 'remoteok', state: 'completed', accepted: 7, limited: false },
  ]);
});

test('a replayed started never downgrades a terminal state, and outcomes win', () => {
  const rows = sourceProgressRows(
    ['remoteok'],
    [
      {
        sourceProgress: {
          source: 'remoteok',
          state: 'failed',
          accepted: 0,
          limited: false,
          errorCode: 'source_timeout',
        },
      },
      { sourceProgress: { source: 'remoteok', state: 'started' } },
    ],
    [
      {
        source: 'remoteok',
        status: 'empty',
        accepted: 0,
        limited: false,
        errorCode: null,
      },
    ],
  );
  assert.deepEqual(rows, [{ source: 'remoteok', state: 'empty', accepted: 0, limited: false }]);
});

test('progress for a source that was not requested is ignored', () => {
  assert.deepEqual(
    sourceProgressRows(
      ['remoteok'],
      [{ sourceProgress: { source: 'ashby', state: 'started' } }],
      null,
    ),
    [{ source: 'remoteok', state: 'waiting', accepted: null, limited: false }],
  );
});

test('SSE progress payloads parse strictly and malformed data reads as unknown', () => {
  assert.deepEqual(
    parseProgressEventData(
      JSON.stringify({
        cursor: '9',
        type: 'SearchSourceCompleted',
        sourceProgress: { source: 'lever', state: 'completed', accepted: 3, limited: true },
      }),
    ),
    { source: 'lever', state: 'completed', accepted: 3, limited: true },
  );
  assert.equal(parseProgressEventData('{"sourceProgress":null}'), null);
  assert.equal(parseProgressEventData('not json'), null);
  assert.equal(
    parseProgressEventData('{"sourceProgress":{"source":"lever","state":"exploded"}}'),
    null,
  );
});

test('snapshot payload parses retained-window bounds; malformed reads as null (8.08)', () => {
  assert.deepEqual(
    parseSnapshotEventData(
      '{"reason":"cursor-expired","status":"completed","retainedFrom":"10","latestCursor":"42"}',
    ),
    { reason: 'cursor-expired', status: 'completed', retainedFrom: '10', latestCursor: '42' },
  );
  assert.deepEqual(
    parseSnapshotEventData(
      '{"reason":"cursor-expired","status":"running","retainedFrom":null,"latestCursor":null}',
    ),
    { reason: 'cursor-expired', status: 'running', retainedFrom: null, latestCursor: null },
  );
  assert.equal(parseSnapshotEventData('not json'), null);
  assert.equal(
    parseSnapshotEventData(
      '{"reason":"other","status":"completed","retainedFrom":null,"latestCursor":null}',
    ),
    null,
  );
  assert.equal(
    parseSnapshotEventData(
      '{"reason":"cursor-expired","status":"completed","retainedFrom":"x","latestCursor":null}',
    ),
    null,
  );
});
