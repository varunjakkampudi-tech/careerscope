import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { evaluateReleaseGate } from './check-release-gate.mjs';

const ready = () => ({
  kind: 'release-evidence',
  version: '3.0.0',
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
