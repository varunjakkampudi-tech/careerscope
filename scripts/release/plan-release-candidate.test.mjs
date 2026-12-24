import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import {
  buildReleaseCandidatePlan,
  renderReleaseCandidatePlanMarkdown,
} from './plan-release-candidate.mjs';

const item = (patch = {}) => ({
  id: '1.01',
  stage: 1,
  stageTitle: 'Foundations',
  title: 'First item',
  currentStatus: 'verified',
  evidence: ['scripts/release/plan-release-candidate.mjs'],
  tests: ['scripts/release/plan-release-candidate.test.mjs'],
  ...patch,
});
const inventory = () => ({
  items: [
    item(),
    item({ id: '1.02', title: 'Partial item', currentStatus: 'partial', tests: [] }),
    item({
      id: '2.01',
      stage: 2,
      stageTitle: 'Accounts',
      title: 'Gated item',
      currentStatus: 'gated',
      evidence: [],
      tests: [],
    }),
  ],
});
const inputs = () => ({
  version: 'v3.0.0-rc.1',
  commit: 'A7CF5B9D7F1402C5317B19720F56309F3F9E5604',
  date: '2026-12-21',
  traceability: inventory(),
});

test('deterministic ordered checklist from explicit version/commit/date', () => {
  const plan = buildReleaseCandidatePlan(inputs());
  assert.equal(plan.kind, 'release-candidate-plan');
  assert.equal(plan.version, '3.0.0-rc.1');
  assert.equal(plan.proposedTag, 'v3.0.0-rc.1');
  assert.equal(plan.commitSha, 'a7cf5b9d7f1402c5317b19720f56309f3f9e5604');
  assert.equal(plan.date, '2026-12-21');
  assert.deepEqual(
    plan.steps.map((step) => [step.order, step.id, step.status]),
    [
      [1, 'freeze', 'pending'],
      [2, 'exact-head-ci', 'pending'],
      [3, 'full-regression', 'pending'],
      [4, 'evidence', 'pending'],
      [5, 'changelog-notes', 'pending'],
      [6, 'release-gate', 'pending'],
      [7, 'owner-approval', 'pending'],
    ],
  );
  assert.deepEqual(
    plan.steps.map((step) => step.requiresOwnerApproval),
    [false, false, false, false, false, false, true],
  );
  assert.match(plan.steps[6].detail, /sync develop to main, tag v3\.0\.0-rc\.1/);
  assert.deepEqual(buildReleaseCandidatePlan(inputs()), plan);
});

test('blockers from traceability keep the plan NOT READY, registration closed', () => {
  const plan = buildReleaseCandidatePlan(inputs());
  assert.equal(plan.status, 'NOT READY');
  assert.equal(plan.releaseReady, false);
  assert.equal(plan.registration, 'closed');
  assert.deepEqual(plan.traceability, {
    verified: 1,
    partial: 1,
    'in-progress': 0,
    gated: 1,
    'not-started': 0,
    unverified: 2,
    total: 3,
    verifiedPercent: 33.3,
  });
  assert.deepEqual(plan.blockers, [...plan.blockers].sort());
  assert.ok(plan.blockers.some((blocker) => /1 gated/.test(blocker)));
  assert.ok(plan.blockers.some((blocker) => /only 1\/3/.test(blocker)));
  assert.match(plan.conclusion, /NOT READY/);
  assert.match(plan.conclusion, /Registration stays closed/);
  // Planning itself creates nothing.
  assert.deepEqual(plan.creates, {
    tag: false,
    githubRelease: false,
    deployment: false,
    network: false,
  });
});

test('READY only when every item is verified with evidence mapped', () => {
  const plan = buildReleaseCandidatePlan({ ...inputs(), traceability: { items: [item()] } });
  assert.equal(plan.status, 'READY');
  assert.equal(plan.releaseReady, true);
  assert.deepEqual(plan.blockers, []);
  assert.equal(plan.registration, 'closed');
  assert.equal(plan.steps.at(-1).requiresOwnerApproval, true);
});

test('markdown renders the ordered checklist and blockers', () => {
  const markdown = renderReleaseCandidatePlanMarkdown(buildReleaseCandidatePlan(inputs()));
  assert.match(markdown, /# CareerScope 3\.0\.0-rc\.1 release-candidate plan/);
  assert.match(markdown, /Status: \*\*NOT READY\*\* · Registration: closed/);
  assert.match(markdown, /1\. \[ \] Freeze the candidate commit/);
  assert.match(
    markdown,
    /7\. \[ \] Owner approval for tag, release and main sync \(owner approval required\)/,
  );
  assert.ok(markdown.indexOf('Freeze the candidate') < markdown.indexOf('Release gate'));
});

test('fail-closed on invalid version, commit, date or inventory', () => {
  for (const patch of [
    { version: undefined },
    { version: '3.0' },
    { version: 'latest' },
    { commit: undefined },
    { commit: 'not-a-sha' },
    { commit: 'abc123' },
    { date: undefined },
    { date: '21-12-2026' },
    { date: '2026-02-30' },
    { traceability: null },
    { traceability: { items: [] } },
    { traceability: { items: [item(), item()] } },
    { traceability: { items: [item({ currentStatus: 'done' })] } },
  ]) {
    assert.throws(
      () => buildReleaseCandidatePlan({ ...inputs(), ...patch }),
      undefined,
      JSON.stringify(patch),
    );
  }
});

test('CLI requires explicit inputs, supports markdown, writes nothing on failure', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rc-plan-'));
  const source = join(dir, 'traceability.json');
  const out = join(dir, 'plan.json');
  const script = new URL('./plan-release-candidate.mjs', import.meta.url).pathname;
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  writeFileSync(source, JSON.stringify(inventory()));
  const base = [
    '--version',
    '3.0.0-rc.1',
    '--commit',
    'a7cf5b9',
    '--date',
    '2026-12-21',
    '--traceability',
    source,
  ];

  const json = run(base);
  assert.equal(json.status, 0, json.stderr);
  assert.equal(JSON.parse(json.stdout).status, 'NOT READY');
  const markdown = run([...base, '--format', 'markdown']);
  assert.equal(markdown.status, 0, markdown.stderr);
  assert.match(markdown.stdout, /release-candidate plan/);

  // No implicit version/commit/date: each missing input fails closed.
  assert.equal(run(base.slice(2)).status, 1);
  assert.equal(run(['--version', '3.0.0', '--date', '2026-12-21']).status, 1);
  assert.equal(run(['--version', '3.0.0', '--commit', 'a7cf5b9']).status, 1);
  const invalid = run([...base.slice(0, 4), '--date', '2026-02-30', '--out', out]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /FAIL date is not a real calendar date/);
  assert.equal(existsSync(out), false);
  assert.equal(run([...base, '--format', 'yaml']).status, 1);
  assert.equal(run([...base, '--bogus']).status, 1);
});
