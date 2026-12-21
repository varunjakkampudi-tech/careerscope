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
jobs:
  checks:
    runs-on: ubuntu-latest
    if: >-
      github.event_name != 'workflow_dispatch' ||
      contains(fromJSON('["all","checks"]'), inputs.suite)
    steps:
      - name: Scan for accidentally tracked secrets and private data
        run: npm run privacy:check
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

test('the configured nightly schedule, secret scan and dependabot entries pass', () => {
  const result = verify();
  assert.deepEqual(result.findings, []);
  assert.match(result.facts.join('; '), /nightly cron 17 3/);
  assert.match(result.facts.join('; '), /dependabot docker weekly targeting develop/);
});

test('a missing or non-nightly cron fails closed with a named finding', () => {
  assert.deepEqual(
    codes(
      verify({ '.github/workflows/ci.yml': workflow.replace("    - cron: '17 3 * * *'\n", '') }),
    ),
    ['scheduled-checks-nightly-cron-missing'],
  );
  assert.deepEqual(
    codes(verify({ '.github/workflows/ci.yml': workflow.replace('17 3 * * *', '17 3 * * 1') })),
    ['scheduled-checks-nightly-cron-missing'],
  );
  assert.equal(isNightlyCron('0 0 * * *'), true);
  assert.equal(isNightlyCron('*/30 * * * *'), false);
  assert.equal(isNightlyCron('17 24 * * *'), false);
  assert.equal(isNightlyCron('17 3 * *'), false);
  assert.equal(isNightlyCron(undefined), false);
});

test('a missing or schedule-unreachable secret-scan step is a named finding', () => {
  assert.deepEqual(
    codes(verify({ '.github/workflows/ci.yml': workflow.replace('privacy:check', 'lint') })),
    ['scheduled-checks-secret-scan-missing'],
  );
  const gated = workflow.replace(
    '        run: npm run privacy:check',
    "        if: github.event_name == 'push'\n        run: npm run privacy:check",
  );
  assert.deepEqual(codes(verify({ '.github/workflows/ci.yml': gated })), [
    'scheduled-checks-secret-scan-unreachable',
  ]);
  assert.equal(reachableOnSchedule(undefined), true);
  assert.equal(reachableOnSchedule("github.event_name == 'schedule'"), true);
  assert.equal(reachableOnSchedule("github.event_name != 'workflow_dispatch'"), true);
  assert.equal(reachableOnSchedule("github.event_name == 'push'"), false);
});

test('dependabot ecosystem, interval and target-branch regressions are named', () => {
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
