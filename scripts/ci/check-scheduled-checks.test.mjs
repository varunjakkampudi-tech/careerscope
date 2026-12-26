import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { analyze, isNightlyCron, reachableOnSchedule } from './check-scheduled-checks.mjs';

const checker = fileURLToPath(new URL('./check-scheduled-checks.mjs', import.meta.url));

const workflow = `name: CI
on:
  push:
    branches: [develop]
  schedule:
    - cron: '17 3 * * *'
permissions:
  contents: read
concurrency:
  group: ci-\${{ github.ref }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
jobs:
  checks:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: read
    if: >-
      github.event_name != 'workflow_dispatch' ||
      contains(fromJSON('["all","checks"]'), inputs.suite)
    steps:
      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567
        with:
          persist-credentials: false
      - name: Quality gates
        run: npm run gates:test
      - name: Domain tests
        run: npm run test:domain
      - name: Build
        run: npm run build
      - name: Audit production dependencies
        run: npm audit --omit=dev --audit-level=high
      - name: Audit full dependency tree
        run: npm audit --audit-level=high
      - name: Scan for accidentally tracked secrets and private data
        run: npm run privacy:check
  services:
    runs-on: ubuntu-latest
    timeout-minutes: 90
    permissions:
      contents: read
    if: >-
      github.event_name == 'schedule' ||
      github.event_name == 'pull_request' ||
      (github.event_name == 'workflow_dispatch' &&
      contains(fromJSON('["all","integration","browser"]'), inputs.suite))
    env:
      CAREERSCOPE_UI_BROWSER: >-
        \${{ github.event_name != 'workflow_dispatch' && 'all' || inputs.browser }}
    steps:
      - uses: actions/checkout@0123456789abcdef0123456789abcdef01234567
        with:
          persist-credentials: false
      - name: Integration tests
        if: github.event_name != 'workflow_dispatch' || contains(fromJSON('["all","integration"]'), inputs.suite)
        run: npm run test:integration
      - name: Browser suite
        if: github.event_name == 'schedule' || github.event_name == 'pull_request'
        run: npm run test:ui
`;

const dependabot = `version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
    target-branch: develop
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    target-branch: develop
  - package-ecosystem: docker
    directory: /infra/docker
    schedule:
      interval: weekly
    target-branch: develop
`;

function verify(overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'careerscope-scheduled-'));
  const files = {
    '.github/workflows/ci.yml': workflow,
    '.github/dependabot.yml': dependabot,
    ...overrides,
  };
  try {
    for (const [path, content] of Object.entries(files)) {
      if (content === null) continue;
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    return analyze(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const codes = (result) => result.findings.map((finding) => finding.code);
const withWorkflow = (mutated) => verify({ '.github/workflows/ci.yml': mutated });

test('the configured nightly schedule, full suite and dependabot entries pass', () => {
  const result = verify();
  assert.deepEqual(result.findings, []);
  assert.match(result.facts.join('; '), /nightly cron 17 3/);
  assert.match(result.facts.join('; '), /audit-full step in job checks reachable on schedule/);
  assert.match(result.facts.join('; '), /browser-tests step in job services reachable/);
  assert.match(result.facts.join('; '), /browser engines all on schedule/);
  assert.match(result.facts.join('; '), /dependabot docker weekly targeting develop/);
});

test('a missing, non-nightly or duplicated cron fails closed with a named finding', () => {
  assert.deepEqual(codes(withWorkflow(workflow.replace("    - cron: '17 3 * * *'\n", ''))), [
    'scheduled-checks-nightly-cron-missing',
  ]);
  assert.deepEqual(codes(withWorkflow(workflow.replace('17 3 * * *', '17 3 * * 1'))), [
    'scheduled-checks-nightly-cron-missing',
  ]);
  assert.deepEqual(
    codes(
      withWorkflow(
        workflow.replace(
          "    - cron: '17 3 * * *'",
          "    - cron: '17 3 * * *'\n    - cron: '47 4 * * *'",
        ),
      ),
    ),
    ['scheduled-checks-nightly-cron-duplicated'],
  );
  assert.equal(isNightlyCron('0 0 * * *'), true);
  assert.equal(isNightlyCron('*/30 * * * *'), false);
  assert.equal(isNightlyCron('17 24 * * *'), false);
  assert.equal(isNightlyCron('17 3 * *'), false);
  assert.equal(isNightlyCron(undefined), false);
});

test('schedule reachability is evaluated, not substring-matched', () => {
  assert.equal(reachableOnSchedule(undefined), true);
  assert.equal(reachableOnSchedule("github.event_name == 'schedule'"), true);
  assert.equal(reachableOnSchedule("github.event_name != 'workflow_dispatch'"), true);
  assert.equal(reachableOnSchedule("github.event_name == 'push'"), false);
  // The old substring check accepted this conjunction; it can never run at night.
  assert.equal(
    reachableOnSchedule("github.event_name != 'workflow_dispatch' && github.event_name == 'push'"),
    false,
  );
  assert.equal(
    reachableOnSchedule(
      "github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && contains(fromJSON('[\"all\"]'), inputs.suite))",
    ),
    true,
  );
  assert.equal(
    reachableOnSchedule('contains(fromJSON(\'["all","security"]\'), inputs.suite)'),
    false,
  );
  assert.equal(reachableOnSchedule("github.event_name != 'schedule'"), false);
  assert.equal(reachableOnSchedule('always()'), true);
  assert.equal(reachableOnSchedule('failure()'), false);
  // Unprovable expressions fail closed instead of passing silently.
  assert.equal(reachableOnSchedule("env.SOME_FLAG == 'true'"), false);
  assert.equal(reachableOnSchedule('not a condition at all'), false);
});

test('a missing, unreachable or forgiven required step is a named finding', () => {
  assert.deepEqual(codes(withWorkflow(workflow.replace('privacy:check', 'lint'))), [
    'scheduled-checks-secret-scan-missing',
  ]);
  // Removing the full-tree audit leaves only the production audit; the two
  // must not satisfy each other.
  assert.deepEqual(
    codes(withWorkflow(workflow.replace('run: npm audit --audit-level=high', 'run: echo ok'))),
    ['scheduled-checks-audit-full-missing'],
  );
  const gated = workflow.replace(
    '        run: npm run privacy:check',
    "        if: github.event_name == 'push'\n        run: npm run privacy:check",
  );
  assert.deepEqual(codes(withWorkflow(gated)), ['scheduled-checks-secret-scan-unreachable']);
  const auditGated = workflow.replace(
    '        run: npm audit --audit-level=high',
    "        if: github.event_name != 'workflow_dispatch' && github.event_name == 'push'\n        run: npm audit --audit-level=high",
  );
  assert.deepEqual(codes(withWorkflow(auditGated)), ['scheduled-checks-audit-full-unreachable']);
  const forgiven = workflow.replace(
    '        run: npm run test:ui',
    '        continue-on-error: true\n        run: npm run test:ui',
  );
  assert.deepEqual(codes(withWorkflow(forgiven)), [
    'scheduled-checks-browser-tests-continue-on-error',
  ]);
  const noIntegration = workflow.replace('run: npm run test:integration', 'run: echo skipped');
  assert.deepEqual(codes(withWorkflow(noIntegration)), [
    'scheduled-checks-integration-tests-missing',
  ]);
  const unbounded = workflow.replace('    timeout-minutes: 90\n', '');
  assert.deepEqual(codes(withWorkflow(unbounded)), [
    'scheduled-checks-integration-tests-timeout-missing',
    'scheduled-checks-browser-tests-timeout-missing',
  ]);
});

test('nightly hardening regressions are named: engines, permissions, credentials, concurrency', () => {
  const narrowed = workflow.replace(
    "${{ github.event_name != 'workflow_dispatch' && 'all' || inputs.browser }}",
    'chromium',
  );
  assert.deepEqual(codes(withWorkflow(narrowed)), ['scheduled-checks-browser-engines-narrowed']);
  const writable = workflow.replace(
    'permissions:\n  contents: read',
    'permissions:\n  contents: write',
  );
  assert.deepEqual(codes(withWorkflow(writable)), ['scheduled-checks-permissions-write']);
  const persisted = workflow.replace('persist-credentials: false', 'persist-credentials: true');
  assert.deepEqual(codes(withWorkflow(persisted)), ['scheduled-checks-checkout-credentials']);
  const cancelling = workflow.replace(
    "cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
    'cancel-in-progress: true',
  );
  assert.deepEqual(codes(withWorkflow(cancelling)), [
    'scheduled-checks-concurrency-cancels-schedule',
  ]);
});

test('dependabot ecosystem, interval, branch, directory and disable regressions are named', () => {
  const noDocker = dependabot.replace(/ {2}- package-ecosystem: docker[\s\S]*$/, '');
  assert.deepEqual(codes(verify({ '.github/dependabot.yml': noDocker })), [
    'scheduled-checks-dependabot-ecosystem-missing',
  ]);
  const monthly = dependabot.replace('interval: weekly', 'interval: monthly');
  assert.deepEqual(codes(verify({ '.github/dependabot.yml': monthly })), [
    'scheduled-checks-dependabot-interval',
  ]);
  const staleBranch = dependabot.replace('target-branch: develop', 'target-branch: dev');
  assert.deepEqual(codes(verify({ '.github/dependabot.yml': staleBranch })), [
    'scheduled-checks-dependabot-target-branch',
  ]);
  const wrongDirectory = dependabot.replace('directory: /infra/docker', 'directory: /');
  assert.deepEqual(codes(verify({ '.github/dependabot.yml': wrongDirectory })), [
    'scheduled-checks-dependabot-directory',
  ]);
  const disabled = dependabot.replace(
    '    target-branch: develop\n  - package-ecosystem: github-actions',
    '    target-branch: develop\n    open-pull-requests-limit: 0\n  - package-ecosystem: github-actions',
  );
  assert.deepEqual(codes(verify({ '.github/dependabot.yml': disabled })), [
    'scheduled-checks-dependabot-disabled',
  ]);
});

test('missing files fail closed instead of passing silently', () => {
  const result = verify({ '.github/workflows/ci.yml': null, '.github/dependabot.yml': null });
  assert.deepEqual(codes(result), [
    'scheduled-checks-file-missing',
    'scheduled-checks-file-missing',
  ]);
});

test('the CLI passes on the repository itself and fails on a broken fixture', () => {
  const repo = spawnSync(process.execPath, [checker], { encoding: 'utf8' });
  assert.equal(repo.status, 0, repo.stderr);
  assert.match(repo.stdout, /PASS scheduled checks configured/);

  const root = mkdtempSync(join(tmpdir(), 'careerscope-scheduled-cli-'));
  try {
    mkdirSync(join(root, '.github/workflows'), { recursive: true });
    writeFileSync(
      join(root, '.github/workflows/ci.yml'),
      workflow.replace('17 3 * * *', '17 3 * * 1'),
    );
    writeFileSync(join(root, '.github/dependabot.yml'), dependabot);
    const broken = spawnSync(process.execPath, [checker, `--root=${root}`], { encoding: 'utf8' });
    assert.equal(broken.status, 1);
    assert.match(broken.stderr, /scheduled-checks-nightly-cron-missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('echoed, forgiven and needs-gated required steps are not scheduled evidence', () => {
  const echoed = workflow.replace('run: npm run test:domain', 'run: echo npm run test:domain');
  assert.deepEqual(codes(withWorkflow(echoed)), ['scheduled-checks-domain-tests-missing']);
  const forgivenShell = workflow.replace(
    'run: npm run test:domain',
    'run: npm run test:domain || true',
  );
  assert.deepEqual(codes(withWorkflow(forgivenShell)), ['scheduled-checks-domain-tests-missing']);
  const forgivenExpression = workflow.replace(
    '        run: npm run test:ui',
    '        continue-on-error: ${{ true }}\n        run: npm run test:ui',
  );
  assert.deepEqual(codes(withWorkflow(forgivenExpression)), [
    'scheduled-checks-browser-tests-continue-on-error',
  ]);
  const needsGated = workflow.replace(
    '  services:\n',
    "  gate:\n    runs-on: ubuntu-latest\n    if: github.event_name == 'push'\n    steps:\n      - run: echo gate\n  services:\n    needs: gate\n",
  );
  assert.deepEqual(codes(withWorkflow(needsGated)), [
    'scheduled-checks-integration-tests-unreachable',
    'scheduled-checks-browser-tests-unreachable',
  ]);
});

test('concurrency, browser selection, permissions and dependabot ignore-all cannot substring-pass', () => {
  const cancelling = workflow.replace(
    "cancel-in-progress: ${{ github.event_name == 'pull_request' }}",
    "cancel-in-progress: ${{ github.event_name == 'pull_request' || github.event_name == 'schedule' }}",
  );
  assert.deepEqual(codes(withWorkflow(cancelling)), [
    'scheduled-checks-concurrency-cancels-schedule',
  ]);
  const narrowed = workflow.replace(
    "${{ github.event_name != 'workflow_dispatch' && 'all' || inputs.browser }}",
    "${{ false && github.event_name != 'workflow_dispatch' && 'all' || 'chromium' }}",
  );
  assert.deepEqual(codes(withWorkflow(narrowed)), ['scheduled-checks-browser-engines-narrowed']);
  const noPermissions = workflow
    .replace('permissions:\n  contents: read\n', '')
    .replaceAll('    permissions:\n      contents: read\n', '');
  assert.ok(codes(withWorkflow(noPermissions)).includes('scheduled-checks-permissions-missing'));
  const ignored = dependabot.replace(
    '    target-branch: develop\n  - package-ecosystem: github-actions',
    '    target-branch: develop\n    ignore:\n      - dependency-name: "*"\n  - package-ecosystem: github-actions',
  );
  assert.deepEqual(codes(verify({ '.github/dependabot.yml': ignored })), [
    'scheduled-checks-dependabot-ignored-all',
  ]);
});

test('a required step redirected by shell or working-directory is not scheduled evidence', () => {
  for (const mutation of [
    workflow.replace(
      '      - name: Domain tests\n        run: npm run test:domain',
      '      - name: Domain tests\n        shell: echo {0}\n        run: npm run test:domain',
    ),
    workflow.replace(
      '      - name: Domain tests\n        run: npm run test:domain',
      '      - name: Domain tests\n        working-directory: apps/web\n        run: npm run test:domain',
    ),
    workflow.replace(
      '  checks:\n    runs-on: ubuntu-latest',
      '  checks:\n    defaults:\n      run:\n        shell: echo {0}\n    runs-on: ubuntu-latest',
    ),
  ]) {
    assert.notEqual(mutation, workflow);
    assert.ok(
      codes(withWorkflow(mutation)).some((code) => code.endsWith('-shell-or-directory-redirect')),
      codes(withWorkflow(mutation)).join(','),
    );
  }
});

test('the secret scan cannot be narrowed by environment or an env condition', () => {
  const secretStep =
    '      - name: Scan for accidentally tracked secrets and private data\n        run: npm run privacy:check';
  // Environment that can redirect what the scan executes or what tree it
  // scans (PATH/NODE_OPTIONS/BASH_ENV shadow the command, GIT_DIR moves
  // the tracked-file scan) fails closed at workflow, job and step scope.
  // Only NODE_VERSION, which the scan itself never reads, is allowed.
  const weakened = [
    workflow.replace(
      secretStep,
      "      - name: Scan for accidentally tracked secrets and private data\n        env:\n          PATH: '/opt/shadow-bin'\n        run: npm run privacy:check",
    ),
    workflow.replace(
      secretStep,
      "      - name: Scan for accidentally tracked secrets and private data\n        env:\n          NODE_OPTIONS: '--require ./preload.cjs'\n        run: npm run privacy:check",
    ),
    workflow.replace(
      '  checks:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n',
      '  checks:\n    runs-on: ubuntu-latest\n    timeout-minutes: 30\n    env:\n      GIT_DIR: /opt/elsewhere/.git\n',
    ),
    workflow.replace('concurrency:\n', 'env:\n  BASH_ENV: /opt/hook.sh\nconcurrency:\n'),
    // Inline environment in the run command is the same narrowing.
    workflow.replace(
      'run: npm run privacy:check',
      'run: PATH=/opt/shadow-bin npm run privacy:check',
    ),
    workflow.replace(
      '        run: npm run privacy:check',
      '        run: |\n          export PATH=/opt/shadow-bin:$PATH\n          npm run privacy:check',
    ),
    // A non-mapping env is not provably harmless either.
    workflow.replace(
      secretStep,
      '      - name: Scan for accidentally tracked secrets and private data\n        env: not-a-mapping\n        run: npm run privacy:check',
    ),
  ];
  for (const mutation of weakened) {
    assert.notEqual(mutation, workflow);
    assert.deepEqual(codes(withWorkflow(mutation)), ['scheduled-checks-secret-scan-env-narrowed']);
  }
  // An env-based condition cannot be proven true on schedule, so the
  // scan is unreachable there rather than merely present.
  const envGated = workflow.replace(
    '        run: npm run privacy:check',
    "        if: env.RUN_SECRET_SCAN == 'true'\n        run: npm run privacy:check",
  );
  assert.notEqual(envGated, workflow);
  assert.deepEqual(codes(withWorkflow(envGated)), ['scheduled-checks-secret-scan-unreachable']);
  // The one allowed variable, at the scopes the real workflow uses it,
  // does not weaken the scan.
  const allowed = workflow.replace('concurrency:\n', "env:\n  NODE_VERSION: '24'\nconcurrency:\n");
  assert.notEqual(allowed, workflow);
  assert.deepEqual(withWorkflow(allowed).findings, []);
});
