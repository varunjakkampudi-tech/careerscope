import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  canRunOnPushOrPullRequest,
  executableRunText,
  forgivesFailure,
  isDispatchOnly,
  runCommandsOf,
  workflowRunsOnPushOrPullRequest,
} from './workflow-steps.mjs';

// workflow-steps.mjs is the shared evidence filter for the traceability and
// requirements-inventory checkers: it decides which workflow steps count as
// CI-run on push or pull_request. These tests pin that decision directly, so a
// change here cannot quietly widen what counts as CI evidence.

test('isDispatchOnly recognises a bare workflow_dispatch requirement', () => {
  assert.equal(isDispatchOnly("github.event_name == 'workflow_dispatch'"), true);
  assert.equal(isDispatchOnly('github.event_name=="workflow_dispatch"'), true);
});

test('isDispatchOnly rejects conditions that also admit other events', () => {
  assert.equal(
    isDispatchOnly("github.event_name == 'workflow_dispatch' || github.event_name == 'push'"),
    false,
  );
  assert.equal(isDispatchOnly("github.event_name != 'workflow_dispatch'"), false);
  assert.equal(isDispatchOnly("github.event_name == 'push'"), false);
  assert.equal(isDispatchOnly(undefined), false);
  assert.equal(isDispatchOnly(true), false);
});

test('canRunOnPushOrPullRequest admits absent and unknown conditions', () => {
  assert.equal(canRunOnPushOrPullRequest(undefined), true);
  assert.equal(canRunOnPushOrPullRequest(null), true);
  assert.equal(canRunOnPushOrPullRequest(true), true);
  // Unknown atoms never hide a step: only a provably false condition excludes it.
  assert.equal(canRunOnPushOrPullRequest("env.MODE == 'full'"), true);
  assert.equal(canRunOnPushOrPullRequest('matrix.os'), true);
});

test('canRunOnPushOrPullRequest excludes conditions false for both events', () => {
  assert.equal(canRunOnPushOrPullRequest(false), false);
  assert.equal(canRunOnPushOrPullRequest('false'), false);
  assert.equal(canRunOnPushOrPullRequest('failure()'), false);
  assert.equal(canRunOnPushOrPullRequest("github.event_name == 'release'"), false);
  assert.equal(canRunOnPushOrPullRequest("github.event_name == 'workflow_dispatch'"), false);
  assert.equal(
    canRunOnPushOrPullRequest(
      "github.event_name != 'push' && github.event_name != 'pull_request'",
    ),
    false,
  );
  // Dispatch inputs are empty on push and pull_request.
  assert.equal(canRunOnPushOrPullRequest("inputs.mode == 'full'"), false);
});

test('canRunOnPushOrPullRequest admits conditions true for either event', () => {
  assert.equal(canRunOnPushOrPullRequest("github.event_name == 'push'"), true);
  assert.equal(canRunOnPushOrPullRequest("github.event_name != 'push'"), true);
  assert.equal(canRunOnPushOrPullRequest('${{ github.event_name == \'pull_request\' }}'), true);
  assert.equal(canRunOnPushOrPullRequest("contains(github.event_name, 'push')"), true);
  assert.equal(canRunOnPushOrPullRequest('always()'), true);
});

test('workflowRunsOnPushOrPullRequest reads every trigger shape', () => {
  assert.equal(workflowRunsOnPushOrPullRequest({ on: { push: {} } }), true);
  assert.equal(workflowRunsOnPushOrPullRequest({ on: ['pull_request'] }), true);
  assert.equal(workflowRunsOnPushOrPullRequest({ on: 'push' }), true);
  // YAML 1.1 parsers read the bare key `on` as boolean true.
  assert.equal(workflowRunsOnPushOrPullRequest({ true: { pull_request: {} } }), true);
  assert.equal(workflowRunsOnPushOrPullRequest({ on: 'workflow_dispatch' }), false);
  assert.equal(workflowRunsOnPushOrPullRequest({ on: { schedule: [] } }), false);
  assert.equal(workflowRunsOnPushOrPullRequest({ on: { pull_request_target: {} } }), false);
  // A fragment with no trigger block keeps the legacy behaviour.
  assert.equal(workflowRunsOnPushOrPullRequest({ jobs: {} }), true);
  assert.equal(workflowRunsOnPushOrPullRequest(null), false);
});

test('executableRunText keeps only segments whose failure fails the step', () => {
  assert.equal(executableRunText('npm run test:unit'), 'npm run test:unit');
  assert.equal(executableRunText('echo npm test\nnpm run test:unit'), 'npm run test:unit');
  assert.equal(executableRunText('# npm test'), '');
  assert.equal(executableRunText('npm test || true'), '');
  assert.equal(executableRunText('true || npm test'), '');
  assert.equal(executableRunText('false && npm test'), '');
  assert.equal(executableRunText('! npm test'), '');
  assert.equal(executableRunText('npm test &'), '');
  // A condition-position command only branches on its result; it is not evidence.
  assert.equal(executableRunText('if npm test; then echo ok; fi').includes('npm test'), false);
  assert.equal(executableRunText('exit 0\nnpm test'), '');
  assert.equal(executableRunText(undefined), '');
});

test('executableRunText honours errexit being switched off and back on', () => {
  assert.equal(
    executableRunText('set +e\nnpm test\nset -e\nnpm run lint'),
    'npm run lint',
  );
  assert.equal(executableRunText('set +o errexit\nnpm test'), '');
});

test('forgivesFailure only trusts a provably false value', () => {
  assert.equal(forgivesFailure(undefined), false);
  assert.equal(forgivesFailure(false), false);
  assert.equal(forgivesFailure('false'), false);
  assert.equal(forgivesFailure('${{ false }}'), false);
  assert.equal(forgivesFailure(true), true);
  assert.equal(forgivesFailure('${{ matrix.experimental }}'), true);
});

test('runCommandsOf collects executable push/pull_request steps only', () => {
  const document = {
    on: { push: {} },
    jobs: {
      quality: {
        steps: [
          { run: 'npm run test:unit' },
          { run: 'npm run test:ui', if: 'false' },
          { run: 'npm run test:soak', 'continue-on-error': true },
          { uses: 'actions/checkout@v4' },
        ],
      },
      dispatchOnly: {
        if: "github.event_name == 'workflow_dispatch'",
        steps: [{ run: 'npm run test:performance' }],
      },
    },
  };
  assert.deepEqual(runCommandsOf(document), ['npm run test:unit']);
});

test('runCommandsOf returns nothing for a workflow that never triggers on push', () => {
  const document = {
    on: { workflow_dispatch: {} },
    jobs: { quality: { steps: [{ run: 'npm run test:unit' }] } },
  };
  assert.deepEqual(runCommandsOf(document), []);
});
