import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { evaluateReleaseGate } from './check-release-gate.mjs';

const ready = () => ({
  schemaVersion: 1,
  kind: 'release-evidence',
  version: '3.0.0',
  date: '2026-12-23',
  commitSha: 'e30b7fd0123456789abcdef0123456789abcdef0',
  artifacts: [{ path: 'sbom.cdx.json', sha256: 'a'.repeat(64), sizeBytes: 10 }],
  traceability: { verified: 328, partial: 0, gated: 0, 'not-started': 0, total: 328 },
  status: 'READY',
  releaseReady: true,
});
const ok = () => ({ evidence: ready(), ciConclusion: 'success', auditConclusion: 'success' });

test('allows only READY evidence with successful CI and audit', () => {
  assert.deepEqual(evaluateReleaseGate(ok()), { allowed: true, blockers: [] });
  assert.equal(
    evaluateReleaseGate({ ...ok(), expectVersion: 'v3.0.0', expectCommit: 'e30b7fd' }).allowed,
    true,
  );
});

test('blocks NOT READY, gated, unverified, failed CI/audit and mismatches', () => {
  const cases = [
    { evidence: { ...ready(), status: 'NOT READY', releaseReady: false } },
    {
      evidence: {
        ...ready(),
        traceability: { verified: 327, partial: 0, gated: 1, 'not-started': 0, total: 328 },
      },
    },
    { evidence: { ...ready(), artifacts: [] } },
    { ciConclusion: 'failure' },
    { ciConclusion: 'cancelled' },
    { auditConclusion: 'failure' },
    { expectVersion: '3.0.1' },
    { expectCommit: 'deadbee' },
  ];
  for (const patch of cases) {
    const result = evaluateReleaseGate({ ...ok(), ...patch });
    assert.equal(result.allowed, false, JSON.stringify(patch));
    assert.ok(result.blockers.length >= 1);
    assert.deepEqual(result.blockers, [...result.blockers].sort());
  }
});

test('fail-closed on invalid evidence or conclusions', () => {
  assert.throws(() => evaluateReleaseGate({ ...ok(), evidence: null }), /release-evidence/);
  assert.throws(
    () => evaluateReleaseGate({ ...ok(), evidence: { kind: 'other' } }),
    /release-evidence/,
  );
  assert.throws(() => evaluateReleaseGate({ ...ok(), ciConclusion: null }), /ciConclusion/);
  assert.throws(
    () => evaluateReleaseGate({ ...ok(), auditConclusion: 'green' }),
    /auditConclusion/,
  );
  assert.throws(
    () => evaluateReleaseGate({ ...ok(), evidence: { ...ready(), traceability: null } }),
    /traceability/,
  );
});

test('fail-closed on malformed counts, identity, artifacts and short commit expectations', () => {
  const malformed = [
    // Negative gated must not cancel an unverified gap.
    { traceability: { verified: 328, partial: 0, gated: -1, 'not-started': 1, total: 328 } },
    // Breakdown that does not add up to the total.
    { traceability: { verified: 328, partial: 1, gated: 0, 'not-started': 0, total: 328 } },
    { traceability: { verified: 328, partial: -1, gated: 0, 'not-started': 1, total: 328 } },
    { version: undefined },
    { version: 'latest' },
    { commitSha: undefined },
    { commitSha: 'not-a-sha' },
    { artifacts: [null] },
    { artifacts: [{ path: 'sbom.cdx.json' }] },
    { artifacts: [{ path: ' ', sha256: 'a'.repeat(64), sizeBytes: 10 }] },
    { artifacts: [{ path: 'sbom.cdx.json', sha256: 'A'.repeat(64), sizeBytes: 10 }] },
    { artifacts: [{ path: 'sbom.cdx.json', sha256: 'a'.repeat(64), sizeBytes: 0 }] },
    // One present breakdown field must still add up (absent counts as 0).
    { traceability: { verified: 328, partial: 5, gated: 0, total: 328 } },
    { traceability: { verified: 328, gated: 0, 'not-started': 2, total: 328 } },
    {
      traceability: {
        verified: 328,
        partial: 0,
        gated: 0,
        'not-started': 0,
        total: 328,
        verifiedPercent: 99.9,
      },
    },
    { schemaVersion: undefined },
    { schemaVersion: 2 },
    { date: undefined },
    { date: '2026-02-30' },
    { ci: { runId: '12', runUrl: 'https://user:pass@example.test/run/12' } },
    { ci: { runId: 'abc', runUrl: null } },
    { traceability: { verified: 329, gated: 0, total: 328 } },
    { artifacts: [{ path: '../sbom.cdx.json', sha256: 'a'.repeat(64), sizeBytes: 10 }] },
    { artifacts: [{ path: '/abs/sbom.cdx.json', sha256: 'a'.repeat(64), sizeBytes: 10 }] },
    {
      artifacts: [
        { path: './sbom.cdx.json', sha256: 'a'.repeat(64), sizeBytes: 10 },
        { path: 'sbom.cdx.json', sha256: 'b'.repeat(64), sizeBytes: 10 },
      ],
    },
    { conclusion: 'NOT READY: gated items remain' },
    { ci: { runId: '12', runUrl: 'https://github.com/x/y/actions/runs/99' } },
    // Duplicate artifact paths are not two pieces of evidence.
    {
      artifacts: [
        { path: 'sbom.cdx.json', sha256: 'a'.repeat(64), sizeBytes: 10 },
        { path: 'sbom.cdx.json', sha256: 'b'.repeat(64), sizeBytes: 10 },
      ],
    },
  ];
  for (const patch of malformed)
    assert.throws(
      () => evaluateReleaseGate({ ...ok(), evidence: { ...ready(), ...patch } }),
      /evidence/,
      JSON.stringify(patch),
    );
  // A one-character expectation prefix-matches almost anything: blocked.
  for (const expectCommit of ['e', 'e30b7f', 'zzzzzzz'])
    assert.equal(evaluateReleaseGate({ ...ok(), expectCommit }).allowed, false, expectCommit);
});

test('CLI exits 1 blocked and 0 allowed, writing nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'release-gate-'));
  const manifest = join(dir, 'evidence.json');
  const script = new URL('./check-release-gate.mjs', import.meta.url).pathname;
  const run = (extra) =>
    spawnSync(
      process.execPath,
      [
        script,
        '--evidence',
        manifest,
        '--ci-conclusion',
        'success',
        '--audit-conclusion',
        'success',
        ...extra,
      ],
      { encoding: 'utf8' },
    );
  writeFileSync(manifest, JSON.stringify({ ...ready(), status: 'NOT READY', releaseReady: false }));
  const blocked = run([]);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /RELEASE GATE: BLOCKED/);
  writeFileSync(manifest, JSON.stringify(ready()));
  const allowed = run([]);
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.match(allowed.stdout, /RELEASE GATE: ALLOWED/);
  const missing = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /BLOCKED/);
  // A misspelt expectation flag blocks instead of silently dropping the
  // expectation; duplicates and value-less flags block too.
  for (const extra of [
    ['--expect-commt', 'e30b7fd'],
    ['--expect-commit', 'e30b7fd', '--expect-commit', 'deadbee'],
    ['--expect-commit'],
    ['--expect-commit', '--expect-version', '3.0.0'],
  ]) {
    const result = run(extra);
    assert.equal(result.status, 1, extra.join(' '));
    assert.match(result.stderr, /BLOCKED/);
  }
});

test('release-gate workflow ready pack is dispatch-only and creates no release (21.10)', () => {
  const workflow = readFileSync(
    new URL('../../infra/release-gate.workflow.yml', import.meta.url),
    'utf8',
  );
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s{2}(push|pull_request|schedule):/m);
  assert.match(workflow, /collect-evidence\.mjs/);
  assert.match(workflow, /check-release-gate\.mjs/);
  assert.match(workflow, /--expect-commit "\$GITHUB_SHA"/);
  assert.match(workflow, /permissions:\s*\n\s*contents: read/);
  assert.doesNotMatch(workflow, /gh release|create-release|git tag|contents: write/);
});

test('future-dated evidence and non-object CI evidence block', () => {
  assert.throws(
    () => evaluateReleaseGate({ ...ok(), evidence: { ...ready(), date: '2999-01-01' } }),
    /future/,
  );
  assert.throws(
    () => evaluateReleaseGate({ ...ok(), evidence: { ...ready(), ci: 'success' } }),
    /CI evidence/,
  );
  assert.throws(
    () =>
      evaluateReleaseGate({
        ...ok(),
        evidence: {
          ...ready(),
          ci: { runId: '0', runUrl: 'https://github.com/x/y/actions/runs/0' },
        },
      }),
    /run id/,
  );
});
