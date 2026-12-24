#!/usr/bin/env node
// Tests the CI decision policy independently of deployment. A safe validation
// workflow does not require a staging or production deployment workflow.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { decide, PASS, REFUSE, WAIT } from './require-ci-success.mjs';
import { isAlias, isMap, isScalar, isSeq, parse, parseDocument } from 'yaml';
import { executableRunText, forgivesFailure } from './workflow-steps.mjs';

let failures = 0;

function check(name, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures += 1;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` (got ${actual}, expected ${expected})`}`,
  );
}

function hasReadOnlyPermissions(workflow) {
  const allowedScopes = new Set([
    'actions',
    'attestations',
    'checks',
    'contents',
    'deployments',
    'discussions',
    'id-token',
    'issues',
    'packages',
    'pages',
    'pull-requests',
    'repository-projects',
    'security-events',
    'statuses',
  ]);
  function containsAlias(node) {
    if (isAlias(node)) return true;
    if (isMap(node))
      return node.items.some((entry) => containsAlias(entry.key) || containsAlias(entry.value));
    if (isSeq(node)) return node.items.some(containsAlias);
    return false;
  }

  function valueFor(map, key) {
    if (!isMap(map)) return undefined;
    return map.items.find((entry) => isScalar(entry.key) && entry.key.value === key)?.value;
  }

  function isReadOnlyPermissionMap(node, requireContentsRead = false) {
    if (!isMap(node) || containsAlias(node)) return false;
    const scopes = new Map();
    for (const entry of node.items) {
      if (!isScalar(entry.key) || typeof entry.key.value !== 'string' || !isScalar(entry.value)) {
        return false;
      }
      const scope = entry.key.value;
      const permission = entry.value.value;
      if (
        !allowedScopes.has(scope) ||
        scopes.has(scope) ||
        (permission !== 'read' && permission !== 'none')
      ) {
        return false;
      }
      scopes.set(scope, permission);
    }
    return scopes.size > 0 && (!requireContentsRead || scopes.get('contents') === 'read');
  }

  const document = parseDocument(workflow);
  if (document.errors.length > 0 || !isMap(document.contents)) return false;
  const rootPermissions = valueFor(document.contents, 'permissions');
  const jobs = valueFor(document.contents, 'jobs');
  if (!isReadOnlyPermissionMap(rootPermissions, true) || !isMap(jobs)) return false;

  return jobs.items.every((job) => {
    if (!isScalar(job.key) || typeof job.key.value !== 'string' || !isMap(job.value)) return false;
    const permissions = valueFor(job.value, 'permissions');
    return permissions === undefined || isReadOnlyPermissionMap(permissions);
  });
}

function hasGitHubSecretExpression(workflow) {
  const expressionStart = '${{';
  let offset = 0;
  while (true) {
    const start = workflow.indexOf(expressionStart, offset);
    if (start === -1) return false;
    const end = workflow.indexOf('}}', start + expressionStart.length);
    if (end === -1) return true;
    if (/\bsecrets\b/i.test(workflow.slice(start + expressionStart.length, end))) return true;
    offset = end + 2;
  }
}

// Structural checks over every workflow, not only ci.yml/deploy.yml: a new
// workflow file must not become an unpinned, secret-holding, write-capable
// side door around the CI gate. deploy.yml is the one workflow allowed
// secret references and write permissions (it is manual-only and gated
// below); pages.yml may write only pages/id-token in its deploy job.
function pinnedUses(document) {
  const uses = [];
  const walk = (node) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      if (typeof node.uses === 'string') uses.push(node);
      Object.values(node).forEach(walk);
    }
  };
  walk(document);
  return uses.every(({ uses: reference, with: inputs }) => {
    if (reference.startsWith('./')) return true;
    if (reference.startsWith('docker://')) return /@sha256:[a-f0-9]{64}$/.test(reference);
    if (!/@[a-f0-9]{40}$/i.test(reference)) return false;
    // Checkout must not persist its token into steps that run repo code.
    if (/^actions\/checkout@/.test(reference)) return inputs?.['persist-credentials'] === false;
    return true;
  });
}

function permissionsOk(name, document) {
  if (!document || typeof document !== 'object' || Array.isArray(document)) return false;
  const jobs = document.jobs;
  if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs)) return false;
  const blocks = [['(root)', document.permissions]];
  for (const [jobName, job] of Object.entries(jobs)) {
    if (!job || typeof job !== 'object') return false;
    blocks.push([jobName, job.permissions]);
  }
  // Explicit everywhere: absent permissions inherit repository defaults,
  // which this checker cannot prove are read-only.
  if (document.permissions === undefined) return false;
  return blocks.every(([scope, permissions]) => {
    if (permissions === undefined) return scope !== '(root)';
    if (typeof permissions === 'string') return permissions === 'read-all';
    if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) return false;
    return Object.entries(permissions).every(([permission, level]) => {
      if (level === 'read' || level === 'none') return true;
      if (level !== 'write') return false;
      if (name === 'deploy.yml') return true;
      return (
        name === 'pages.yml' &&
        scope === 'deploy' &&
        (permission === 'pages' || permission === 'id-token')
      );
    });
  });
}

function deployGateStructure(workflow) {
  let document;
  try {
    document = parse(workflow);
  } catch {
    return false;
  }
  const jobs = document?.jobs;
  if (!jobs || typeof jobs !== 'object' || !jobs['require-ci']) return false;
  const gate = jobs['require-ci'];
  if (forgivesFailure(gate['continue-on-error'])) return false;
  const gateRuns = (Array.isArray(gate.steps) ? gate.steps : []).some(
    (step) =>
      typeof step?.run === 'string' &&
      executableRunText(step.run).includes('node scripts/ci/require-ci-success.mjs') &&
      !forgivesFailure(step['continue-on-error']) &&
      (step.if === undefined || step.if === true),
  );
  if (!gateRuns) return false;
  // Every other job must transitively need require-ci, and must not use a
  // status function that runs it after the gate failed: `needs` plus
  // `if: always()` deploys on a red gate.
  const needsOf = (job) =>
    job.needs === undefined ? [] : Array.isArray(job.needs) ? job.needs : [job.needs];
  const reachesGate = (name, seen = new Set()) => {
    if (name === 'require-ci') return true;
    if (seen.has(name) || !jobs[name]) return false;
    seen.add(name);
    return needsOf(jobs[name]).some((need) => reachesGate(need, seen));
  };
  return Object.entries(jobs).every(([name, job]) => {
    if (name === 'require-ci') return true;
    if (!job || typeof job !== 'object' || !reachesGate(name)) return false;
    const condition = typeof job.if === 'string' ? job.if : '';
    return !/\b(?:always|failure|cancelled)\s*\(|!\s*cancelled\s*\(/.test(condition);
  });
}

const run = (over = {}) => ({
  id: 1,
  run_number: 1,
  run_attempt: 1,
  event: 'push',
  status: 'completed',
  conclusion: 'success',
  created_at: '2026-09-19T10:00:00Z',
  html_url: 'https://example.invalid/run',
  ...over,
});

const payload = (runs) => ({ total_count: runs.length, workflow_runs: runs });

// The only case that may deploy.
check('a completed successful run passes', decide(payload([run()])).verdict, PASS);

// Rejections.
check('a failed run refuses', decide(payload([run({ conclusion: 'failure' })])).verdict, REFUSE);
check(
  'a cancelled run refuses',
  decide(payload([run({ conclusion: 'cancelled' })])).verdict,
  REFUSE,
);
check(
  'a timed-out run refuses',
  decide(payload([run({ conclusion: 'timed_out' })])).verdict,
  REFUSE,
);
check(
  'a completed run with no conclusion refuses',
  decide(payload([run({ conclusion: null })])).verdict,
  REFUSE,
);
check('a run with no status refuses', decide(payload([run({ status: null })])).verdict, REFUSE);

// Malformed input must refuse, never read as "no failures".
check('null refuses', decide(null).verdict, REFUSE);
check('a string refuses', decide('no runs').verdict, REFUSE);
check('an array refuses', decide([]).verdict, REFUSE);
check('a missing total_count refuses', decide({ workflow_runs: [run()] }).verdict, REFUSE);
check(
  'a non-numeric total_count refuses',
  decide({ total_count: 'one', workflow_runs: [run()] }).verdict,
  REFUSE,
);
check('a missing workflow_runs refuses', decide({ total_count: 1 }).verdict, REFUSE);
check(
  'a count that disagrees with the array refuses',
  decide({ total_count: 5, workflow_runs: [run()] }).verdict,
  REFUSE,
);
check(
  'an unreadable run entry refuses',
  decide({ total_count: 2, workflow_runs: [run(), null] }).verdict,
  REFUSE,
);

// Waiting is not passing.
check('no run yet waits', decide(payload([])).verdict, WAIT);
check('an in-progress run waits', decide(payload([run({ status: 'in_progress' })])).verdict, WAIT);
check('a queued run waits', decide(payload([run({ status: 'queued' })])).verdict, WAIT);

// The newest full-trigger run decides, so neither an older green run nor a
// successful partial manual dispatch can authorise a red commit.
check(
  'a newer full-trigger failure overrides an older success regardless of API result order',
  decide(
    payload([
      run({ id: 2, run_number: 2, created_at: '2026-09-19T11:00:00Z', conclusion: 'failure' }),
      run({ id: 1, run_number: 1, created_at: '2026-09-19T09:00:00Z' }),
    ]),
  ).verdict,
  REFUSE,
);
check(
  'a partial manual suite cannot authorize a commit by itself',
  decide(payload([run({ event: 'workflow_dispatch' })])).verdict,
  WAIT,
);
check(
  'a partial manual success cannot override a newer full-run failure',
  decide(
    payload([
      run({ id: 2, run_number: 2, created_at: '2026-09-19T11:00:00Z', conclusion: 'failure' }),
      run({ event: 'workflow_dispatch', created_at: '2026-09-19T12:00:00Z' }),
    ]),
  ).verdict,
  REFUSE,
);
check(
  'a partial manual failure does not override a successful full-trigger run',
  decide(
    payload([
      run({ id: 1, run_number: 1, created_at: '2026-09-19T10:00:00Z' }),
      run({
        event: 'workflow_dispatch',
        created_at: '2026-09-19T11:00:00Z',
        conclusion: 'failure',
      }),
    ]),
  ).verdict,
  PASS,
);
check(
  'a run without an event refuses',
  decide(payload([run({ event: undefined })])).verdict,
  REFUSE,
);
check(
  'a full-trigger run with a missing creation time refuses',
  decide(payload([run({ created_at: undefined })])).verdict,
  REFUSE,
);
check(
  'a full-trigger run with an invalid creation time refuses',
  decide(payload([run({ created_at: 'not-a-date' })])).verdict,
  REFUSE,
);
check(
  'a full-trigger run with invalid run-number metadata refuses',
  decide(payload([run({ run_number: undefined })])).verdict,
  REFUSE,
);
check(
  'a full-trigger run with invalid attempt metadata refuses',
  decide(payload([run({ run_attempt: undefined })])).verdict,
  REFUSE,
);
check(
  'a newer run attempt wins when creation times and run numbers tie',
  decide(
    payload([
      run({ id: 2, run_number: 7, run_attempt: 2, conclusion: 'success' }),
      run({ id: 1, run_number: 7, run_attempt: 1, conclusion: 'failure' }),
    ]),
  ).verdict,
  PASS,
);
check(
  'a higher run ID breaks a fully tied ordering in favor of the newer failure',
  decide(
    payload([
      run({ id: 2, run_number: 7, run_attempt: 1, conclusion: 'failure' }),
      run({ id: 1, run_number: 7, run_attempt: 1, conclusion: 'success' }),
    ]),
  ).verdict,
  REFUSE,
);

// CI and deployment have independent lifecycles. Deployment requires CI, while
// CI remains valid without any deployment workflow (for example before the owner
// provides a separate staging target).
// Resolve the project root by walking up from the cwd: running from a
// subdirectory must not shrink the check to "no workflows here" and pass
// without inspecting the real CI/deploy workflows. The walk stops at the
// first ancestor with a workflows directory, or at a package.json project
// root that has none (deployment automation disabled there).
function projectRoot() {
  let dir = resolvePath(process.cwd());
  for (;;) {
    if (existsSync(join(dir, '.github', 'workflows'))) return dir;
    if (existsSync(join(dir, 'package.json'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return dir;
    dir = parent;
  }
}
const root = projectRoot();
const deployPath = join(root, '.github', 'workflows', 'deploy.yml');
const ciPath = join(root, '.github', 'workflows', 'ci.yml');
const deployExists = existsSync(deployPath);
const ciExists = existsSync(ciPath);
check('deployment requires a CI workflow', !deployExists || ciExists, true);
if (deployExists) {
  const workflow = readFileSync(deployPath, 'utf8');
  check(
    'deploy.yml runs the gate script',
    workflow.includes('node scripts/ci/require-ci-success.mjs'),
    true,
  );
  check('the gate job exists', /^\s{2}require-ci:/m.test(workflow), true);
  check(
    'every deploy job needs the CI gate and cannot run after it fails',
    deployGateStructure(workflow),
    true,
  );
  check('the verify gate depends on it', /needs:\s*require-ci/.test(workflow), true);
  check('deploy exposes no CI bypass', workflow.includes('override_ci'), false);
  check('deploy is manual-only', /^on:\r?\n\s{2}workflow_dispatch:/m.test(workflow), true);
  check('deploy has no push trigger', /^\s{2}push:/m.test(workflow), false);
  check('deploy has no arbitrary ref input', /^\s{6}ref:\r?\n/m.test(workflow), false);
  check('deploy checks out main', /with:\s*\r?\n\s{10}ref: main/m.test(workflow), true);
  check('deploy verifies origin/main', workflow.includes('git rev-parse origin/main'), true);
  check('deploy fails on a stale checkout', workflow.includes('differs from origin/main'), true);
  check(
    'deploy uses the protected production environment',
    /^\s{4}environment: production$/m.test(workflow),
    true,
  );
  check(
    'deploy has no automatic trigger',
    /(^|\n)\s{2}(push|pull_request|pull_request_target|workflow_run|release|schedule|repository_dispatch):/m.test(
      workflow,
    ),
    false,
  );
}
if (ciExists) {
  const ciWorkflow = readFileSync(ciPath, 'utf8');
  const actionReferences = [...ciWorkflow.matchAll(/^\s*(?:-\s*)?uses:\s*([^\s#]+)/gm)].map(
    (match) => match[1],
  );
  check('CI does not publish Pages', ciWorkflow.includes('actions/deploy-pages@'), false);
  check(
    'CI and job permission blocks are explicit and read-only',
    hasReadOnlyPermissions(ciWorkflow),
    true,
  );
  check(
    'CI does not select a production environment',
    /^\s{4}environment:\s*production\s*$/m.test(ciWorkflow),
    false,
  );
  check(
    'CI does not invoke deployment workflow',
    /(?:workflow_dispatch|gh workflow run).*deploy/i.test(ciWorkflow),
    false,
  );
  check(
    'CI third-party actions are pinned to full commit SHAs',
    actionReferences.length > 0 &&
      actionReferences.every(
        (reference) => reference.startsWith('./') || /@[a-f0-9]{40}$/i.test(reference),
      ),
    true,
  );
  check(
    'CI contains no GitHub secret-context references',
    hasGitHubSecretExpression(ciWorkflow),
    false,
  );
} else if (!deployExists) {
  console.log('No CI workflow exists; deployment automation is disabled.');
}

const workflowDir = join(root, '.github', 'workflows');
if (existsSync(workflowDir)) {
  for (const name of readdirSync(workflowDir)
    .filter((entry) => /\.ya?ml$/.test(entry))
    .sort()) {
    const text = readFileSync(join(workflowDir, name), 'utf8');
    let document = null;
    try {
      document = parse(text);
    } catch {
      document = null;
    }
    check(
      `${name} actions are SHA-pinned and checkout persists no credentials`,
      document !== null && pinnedUses(document),
      true,
    );
    check(
      `${name} permissions are explicit and write only where allowed`,
      permissionsOk(name, document),
      true,
    );
    if (name !== 'deploy.yml')
      check(
        `${name} contains no GitHub secret-context references`,
        hasGitHubSecretExpression(text),
        false,
      );
  }
}

console.log(failures === 0 ? '\ndeploy CI gate behaves' : `\n${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
