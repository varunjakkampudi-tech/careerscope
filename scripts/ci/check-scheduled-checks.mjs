#!/usr/bin/env node
// Deterministic, read-only validation of the scheduled regression/security
// configuration (19.18). It parses the workflow and Dependabot files and
// fails closed with named findings when any of these regress:
//   - exactly one nightly cron schedule on .github/workflows/ci.yml (daily,
//     fixed minute and hour, so the full suite runs once a night, not twice
//     and not weekly);
//   - every required regression/security step (quality gates, domain tests,
//     production build, both dependency audits, the secret/privacy scan,
//     integration tests and the browser suite) present, reachable on a
//     scheduled event, and not neutralised with continue-on-error — a
//     nightly run that silently skips or forgives a suite is not evidence;
//   - the secret/privacy scan not narrowed by its environment: it runs
//     exactly `npm run privacy:check` with no workflow/job/step env beyond
//     NODE_VERSION (which the scan never reads), because PATH,
//     NODE_OPTIONS, BASH_ENV or GIT_DIR would shadow the command or move
//     the tracked-file scan, and an env-based `if` is unprovable on
//     schedule and already fails the reachability check above;
//   - the browser suite still selecting all engines on scheduled runs;
//   - read-only workflow/job permissions, checkout without persisted
//     credentials, bounded job timeouts, and concurrency that never cancels
//     a scheduled run;
//   - Dependabot updates for npm, github-actions and docker, each weekly,
//     targeting develop, in the directory that actually holds that
//     ecosystem, and not disabled via open-pull-requests-limit: 0.
// It never writes, never calls the network and proves configuration only:
// evidence that a hosted scheduled run executed stays a CI-history fact,
// not something this checker can claim.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { executableRunText, forgivesFailure } from './workflow-steps.mjs';

const DEPENDABOT_ECOSYSTEMS = [
  { ecosystem: 'npm', directory: '/' },
  { ecosystem: 'github-actions', directory: '/' },
  { ecosystem: 'docker', directory: '/infra/docker' },
];

/**
 * Steps a scheduled run must actually execute. `run` matches the step's run
 * command; the audit matchers are anchored so the production-only audit can
 * never satisfy the full-tree audit or vice versa.
 */
const REQUIRED_STEPS = [
  {
    id: 'quality-gates',
    label: 'quality gates (npm run gates:test or npm run check)',
    run: /\bnpm run (?:gates:test|check)\b/,
  },
  {
    id: 'domain-tests',
    label: 'domain tests (npm run test:domain)',
    run: /\bnpm run test:domain\b/,
  },
  { id: 'build', label: 'production build (npm run build)', run: /\bnpm run build(?:\s|$|&&)/m },
  {
    id: 'audit-production',
    label: 'production dependency audit (npm audit --omit=dev --audit-level=high)',
    run: /\bnpm audit --omit=dev --audit-level=high\b/,
  },
  {
    id: 'audit-full',
    label: 'full dependency audit (npm audit --audit-level=high)',
    run: /\bnpm audit --audit-level=high\b/,
  },
  {
    id: 'secret-scan',
    label: 'secret-scan step running privacy:check',
    run: /\bnpm run privacy:check\b/,
    // The scan reads no environment of its own, so any env beyond the
    // workflow's NODE_VERSION (consumed by setup-node, never by the scan)
    // can only redirect what executes or what tree is scanned; likewise
    // the run command must be exactly the scan, with no inline env
    // assignment or preceding export narrowing it.
    exactRun: 'npm run privacy:check',
    envAllowlist: ['NODE_VERSION'],
  },
  {
    id: 'integration-tests',
    label: 'integration tests (npm run test:integration)',
    run: /\bnpm run test:integration\b/,
  },
  { id: 'browser-tests', label: 'browser suite (npm run test:ui)', run: /\bnpm run test:ui\b/ },
];

/** A cron expression that fires exactly once a day: fixed minute/hour, every day. */
export function isNightlyCron(cron) {
  if (typeof cron !== 'string') return false;
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return false;
  const [minute, hour, dayOfMonth, month, dayOfWeek] = fields;
  const fixed = (value, max) => /^\d+$/.test(value) && Number(value) <= max;
  return (
    fixed(minute, 59) && fixed(hour, 23) && dayOfMonth === '*' && month === '*' && dayOfWeek === '*'
  );
}

/**
 * Evaluate a job/step `if` condition for a scheduled event. Supported atoms:
 * github.event_name / github.ref comparisons, inputs.* (empty off dispatch),
 * contains(fromJSON('[...]'), inputs.x), startsWith/endsWith on those values,
 * always()/success() (true at step start), failure()/cancelled() (false),
 * boolean literals, &&, ||, ! and parentheses. Anything else fails closed:
 * an unprovable condition is treated as unreachable on schedule, because a
 * substring check once let `!= 'workflow_dispatch' && == 'push'` pass as
 * schedule-reachable when it can never run at night.
 */
export function reachableOnSchedule(condition) {
  if (condition === undefined || condition === null) return true;
  if (typeof condition === 'boolean') return condition;
  const text = String(condition)
    .trim()
    .replace(/^\$\{\{/, '')
    .replace(/\}\}$/, '')
    .trim();
  if (text === '') return false;
  try {
    const tokens = tokenizeCondition(text);
    const parser = { tokens, index: 0 };
    const value = parseOr(parser);
    if (parser.index !== tokens.length) return false;
    return value === true;
  } catch {
    return false;
  }
}

function tokenizeCondition(text) {
  const tokens = [];
  let rest = text;
  while (rest.length > 0) {
    const match = rest.match(
      /^\s*(?:(&&|\|\||==|!=|\(|\)|,|!)|'([^']*)'|"([^"]*)"|([A-Za-z_][\w.-]*))/,
    );
    if (!match) throw new Error(`unsupported condition near: ${rest.slice(0, 24)}`);
    if (match[1]) tokens.push({ type: match[1] });
    else if (match[2] !== undefined || match[3] !== undefined)
      tokens.push({ type: 'string', value: match[2] ?? match[3] });
    else tokens.push({ type: 'name', value: match[4] });
    rest = rest.slice(match[0].length);
  }
  return tokens;
}

function peek(parser) {
  return parser.tokens[parser.index];
}

function take(parser, type) {
  if (peek(parser)?.type !== type) throw new Error(`expected ${type}`);
  parser.index += 1;
}

function parseOr(parser) {
  let value = parseAnd(parser);
  while (peek(parser)?.type === '||') {
    parser.index += 1;
    const right = parseAnd(parser);
    value = value === true || right === true;
  }
  return value;
}

function parseAnd(parser) {
  let value = parseUnary(parser);
  while (peek(parser)?.type === '&&') {
    parser.index += 1;
    const right = parseUnary(parser);
    value = value === true && right === true;
  }
  return value;
}

function parseUnary(parser) {
  if (peek(parser)?.type === '!') {
    parser.index += 1;
    return parseUnary(parser) !== true;
  }
  if (peek(parser)?.type === '(') {
    parser.index += 1;
    const value = parseOr(parser);
    take(parser, ')');
    return value;
  }
  return parseComparison(parser);
}

function parseComparison(parser) {
  const left = parseOperand(parser);
  const operator = peek(parser)?.type;
  if (operator !== '==' && operator !== '!=') return left;
  parser.index += 1;
  const right = parseOperand(parser);
  return operator === '==' ? left === right : left !== right;
}

function parseOperand(parser) {
  const token = peek(parser);
  if (!token) throw new Error('unexpected end of condition');
  if (token.type === 'string') {
    parser.index += 1;
    return token.value;
  }
  if (token.type !== 'name') throw new Error(`unsupported operand ${token.type}`);
  parser.index += 1;
  const name = token.value;
  if (peek(parser)?.type === '(') {
    parser.index += 1;
    const args = [];
    if (peek(parser)?.type !== ')') {
      args.push(parseOperand(parser));
      while (peek(parser)?.type === ',') {
        parser.index += 1;
        args.push(parseOperand(parser));
      }
    }
    take(parser, ')');
    return callConditionFunction(name, args);
  }
  if (name === 'true') return true;
  if (name === 'false') return false;
  // A scheduled run fires on the default branch with no dispatch inputs.
  if (name === 'github.event_name') return 'schedule';
  if (name === 'github.ref') return 'refs/heads/main';
  if (name.startsWith('inputs.')) return '';
  throw new Error(`unsupported name ${name}`);
}

function callConditionFunction(name, args) {
  switch (name) {
    case 'always':
    case 'success':
      return true;
    case 'failure':
    case 'cancelled':
      return false;
    case 'fromJSON': {
      const parsed = JSON.parse(args[0]);
      if (!Array.isArray(parsed)) throw new Error('fromJSON argument is not an array');
      return parsed;
    }
    case 'contains':
      if (Array.isArray(args[0])) return args[0].includes(args[1]);
      return String(args[0]).includes(String(args[1]));
    case 'startsWith':
      return String(args[0]).startsWith(String(args[1]));
    case 'endsWith':
      return String(args[0]).endsWith(String(args[1]));
    default:
      throw new Error(`unsupported function ${name}`);
  }
}

function readYaml(root, relative, findings) {
  const path = join(root, relative);
  if (!existsSync(path)) {
    findings.push({ code: 'scheduled-checks-file-missing', message: `${relative} is missing` });
    return null;
  }
  try {
    const parsed = parseYaml(readFileSync(path, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      findings.push({
        code: 'scheduled-checks-file-invalid',
        message: `${relative} does not parse to a mapping`,
      });
      return null;
    }
    return parsed;
  } catch (error) {
    findings.push({
      code: 'scheduled-checks-file-invalid',
      message: `${relative} is not valid YAML: ${error.message}`,
    });
    return null;
  }
}

function checkPermissions(scope, permissions, findings) {
  if (permissions === undefined || permissions === null) return;
  if (typeof permissions === 'string') {
    if (permissions !== 'read-all')
      findings.push({
        code: 'scheduled-checks-permissions-write',
        message: `${scope} permissions "${permissions}" grant more than read access`,
      });
    return;
  }
  if (typeof permissions !== 'object' || Array.isArray(permissions)) {
    findings.push({
      code: 'scheduled-checks-permissions-write',
      message: `${scope} permissions are not a read-only mapping`,
    });
    return;
  }
  for (const [name, level] of Object.entries(permissions)) {
    if (level !== 'read' && level !== 'none')
      findings.push({
        code: 'scheduled-checks-permissions-write',
        message: `${scope} permission ${name}: ${level} grants more than read access`,
      });
  }
}

export function analyze(root) {
  const findings = [];
  const facts = [];

  const workflow = readYaml(root, '.github/workflows/ci.yml', findings);
  if (workflow) {
    // YAML 1.1 parsers read the `on` key as boolean true; accept both.
    const triggers = workflow.on ?? workflow[true];
    const schedule = triggers && typeof triggers === 'object' ? triggers.schedule : undefined;
    const crons = Array.isArray(schedule)
      ? schedule.map((entry) => entry?.cron).filter((cron) => typeof cron === 'string')
      : [];
    const nightly = crons.filter(isNightlyCron);
    if (nightly.length === 0)
      findings.push({
        code: 'scheduled-checks-nightly-cron-missing',
        message:
          '.github/workflows/ci.yml has no nightly cron schedule (fixed minute/hour, every day)',
      });
    else if (nightly.length > 1)
      findings.push({
        code: 'scheduled-checks-nightly-cron-duplicated',
        message: `.github/workflows/ci.yml has ${nightly.length} nightly crons (${nightly.join(', ')}); the full suite must run once a night`,
      });
    else facts.push(`nightly cron ${nightly[0]}`);

    checkPermissions('workflow', workflow.permissions, findings);
    const cancel = workflow.concurrency?.['cancel-in-progress'];
    // Only an expression provably false on schedule is safe: mentioning
    // pull_request is not enough (`== 'pull_request' || == 'schedule'`
    // mentions it and still cancels the nightly run).
    const cancelScopedToPullRequest =
      cancel === false ||
      cancel === undefined ||
      (typeof cancel === 'string' &&
        /^\$\{\{\s*github\.event_name\s*==\s*'pull_request'\s*(\}\}|&&)/.test(cancel.trim()) &&
        !cancel.includes('||') &&
        !cancel.includes('schedule'));
    if (!cancelScopedToPullRequest)
      findings.push({
        code: 'scheduled-checks-concurrency-cancels-schedule',
        message:
          'workflow concurrency cancel-in-progress is not scoped to pull_request, so a newer run could cancel the nightly suite',
      });

    const jobs =
      workflow.jobs && typeof workflow.jobs === 'object' ? Object.entries(workflow.jobs) : [];
    const steps = [];
    for (const [jobName, job] of jobs) {
      checkPermissions(`job ${jobName}`, job?.permissions, findings);
      // Absent permissions are not read-only permissions: with no workflow
      // block to inherit, a job without its own block gets the repository
      // default, which this checker cannot prove is read-only.
      if (workflow.permissions === undefined && job?.permissions === undefined)
        findings.push({
          code: 'scheduled-checks-permissions-missing',
          message: `job ${jobName} declares no permissions and the workflow declares none to inherit`,
        });
      for (const step of Array.isArray(job?.steps) ? job.steps : [])
        steps.push({ jobName, job, step });
    }

    for (const { jobName, step } of steps) {
      if (typeof step?.uses === 'string' && step.uses.startsWith('actions/checkout@')) {
        if (step.with?.['persist-credentials'] !== false)
          findings.push({
            code: 'scheduled-checks-checkout-credentials',
            message: `checkout step in job ${jobName} does not set persist-credentials: false`,
          });
      }
    }

    for (const required of REQUIRED_STEPS) {
      const matches = steps.filter(
        ({ step }) =>
          typeof step?.run === 'string' && required.run.test(executableRunText(step.run)),
      );
      if (matches.length === 0) {
        findings.push({
          code: `scheduled-checks-${required.id}-missing`,
          message: `.github/workflows/ci.yml has no ${required.label} step for the scheduled run`,
        });
        continue;
      }
      const jobByName = new Map(jobs);
      const needsReachable = (jobName, seen = new Set()) => {
        if (seen.has(jobName)) return false;
        seen.add(jobName);
        const job = jobByName.get(jobName);
        if (!job || !reachableOnSchedule(job.if)) return false;
        const needs =
          job.needs === undefined ? [] : Array.isArray(job.needs) ? job.needs : [job.needs];
        return needs.every(
          (need) => typeof need === 'string' && needsReachable(need, new Set(seen)),
        );
      };
      const reachable = matches.filter(
        ({ jobName, step }) => needsReachable(jobName) && reachableOnSchedule(step?.if),
      );
      if (reachable.length === 0) {
        findings.push({
          code: `scheduled-checks-${required.id}-unreachable`,
          message: `${required.label} step in job ${matches[0].jobName} is conditioned away from scheduled runs`,
        });
        continue;
      }
      // continue-on-error accepts an expression string; anything that is
      // not provably false forgives the failure.
      const enforced = reachable.filter(
        ({ job, step }) =>
          !forgivesFailure(job?.['continue-on-error']) &&
          !forgivesFailure(step?.['continue-on-error']),
      );
      if (enforced.length === 0) {
        findings.push({
          code: `scheduled-checks-${required.id}-continue-on-error`,
          message: `${required.label} step in job ${reachable[0].jobName} is continue-on-error, so a scheduled failure would still report success`,
        });
        continue;
      }
      // A custom shell (`shell: echo {0}`) or a working-directory pointing
      // at another package.json makes the named command run something
      // else, or nothing; only the default shell at the repo root counts.
      const shellOk = (value) => value === undefined || value === 'bash' || value === 'sh';
      const rootOk = (value) => value === undefined || value === '.' || value === './';
      const unredirected = enforced.filter(
        ({ job, step }) =>
          shellOk(step?.shell) &&
          shellOk(job?.defaults?.run?.shell) &&
          shellOk(workflow.defaults?.run?.shell) &&
          rootOk(step?.['working-directory']) &&
          rootOk(job?.defaults?.run?.['working-directory']) &&
          rootOk(workflow.defaults?.run?.['working-directory']),
      );
      if (unredirected.length === 0) {
        findings.push({
          code: `scheduled-checks-${required.id}-shell-or-directory-redirect`,
          message: `${required.label} step in job ${enforced[0].jobName} overrides shell or working-directory, so the scheduled command is not provably the repo-root command`,
        });
        continue;
      }
      // Environment narrowing (secret scan): workflow, job and step env
      // all reach the command, so every scope must stay within the
      // allowlist, and the executable run text must be exactly the scan
      // command — an inline `PATH=… npm …` or a preceding `export` is
      // the same narrowing spelled in the shell. A non-mapping env is
      // not provably harmless and fails closed.
      const envOk = (env) =>
        env === undefined ||
        (env !== null &&
          typeof env === 'object' &&
          !Array.isArray(env) &&
          Object.keys(env).every((name) => required.envAllowlist.includes(name)));
      const unweakened = required.exactRun
        ? unredirected.filter(
            ({ job, step }) =>
              envOk(workflow.env) &&
              envOk(job?.env) &&
              envOk(step?.env) &&
              executableRunText(step.run).trim() === required.exactRun,
          )
        : unredirected;
      if (unweakened.length === 0) {
        findings.push({
          code: `scheduled-checks-${required.id}-env-narrowed`,
          message: `${required.label} step in job ${unredirected[0].jobName} sets environment beyond ${required.envAllowlist.join(', ')} or does not run exactly \`${required.exactRun}\`, so the scheduled scan could be shadowed or moved to another tree`,
        });
        continue;
      }
      const bounded = unweakened.filter(
        ({ job }) => typeof job?.['timeout-minutes'] === 'number' && job['timeout-minutes'] > 0,
      );
      if (bounded.length === 0) {
        findings.push({
          code: `scheduled-checks-${required.id}-timeout-missing`,
          message: `job ${unweakened[0].jobName} running ${required.label} has no positive timeout-minutes bound`,
        });
        continue;
      }
      facts.push(`${required.id} step in job ${bounded[0].jobName} reachable on schedule`);
    }

    // The nightly browser run must cover every engine, not a dispatch choice.
    const browserJobs = jobs.filter(([, job]) =>
      (Array.isArray(job?.steps) ? job.steps : []).some(
        (step) =>
          typeof step?.run === 'string' && /\bnpm run test:ui\b/.test(executableRunText(step.run)),
      ),
    );
    for (const [jobName, job] of browserJobs) {
      const selection = job?.env?.CAREERSCOPE_UI_BROWSER;
      // The non-dispatch branch must be the first thing the expression
      // decides; merely containing the fragment (`false && … && 'all'`)
      // does not resolve to all engines on schedule.
      const allOnSchedule =
        selection === 'all' ||
        (typeof selection === 'string' &&
          /^\$\{\{\s*github\.event_name\s*!=\s*'workflow_dispatch'\s*&&\s*'all'\s*(\|\||\}\})/.test(
            selection.trim(),
          ));
      if (!allOnSchedule)
        findings.push({
          code: 'scheduled-checks-browser-engines-narrowed',
          message: `job ${jobName} CAREERSCOPE_UI_BROWSER does not resolve to all engines on scheduled runs`,
        });
      else facts.push(`browser engines all on schedule in job ${jobName}`);
    }
  }

  const dependabot = readYaml(root, '.github/dependabot.yml', findings);
  if (dependabot) {
    if (dependabot.version !== 2)
      findings.push({
        code: 'scheduled-checks-dependabot-version',
        message: `.github/dependabot.yml version is ${dependabot.version ?? 'unset'}, expected 2`,
      });
    const updates = Array.isArray(dependabot.updates) ? dependabot.updates : [];
    for (const { ecosystem, directory } of DEPENDABOT_ECOSYSTEMS) {
      const matches = updates.filter((entry) => entry?.['package-ecosystem'] === ecosystem);
      if (matches.length === 0) {
        findings.push({
          code: 'scheduled-checks-dependabot-ecosystem-missing',
          message: `.github/dependabot.yml has no ${ecosystem} update entry`,
        });
        continue;
      }
      if (matches.length > 1)
        findings.push({
          code: 'scheduled-checks-dependabot-ecosystem-duplicated',
          message: `.github/dependabot.yml has ${matches.length} ${ecosystem} update entries`,
        });
      let clean = true;
      for (const entry of matches) {
        if (entry?.schedule?.interval !== 'weekly') {
          clean = false;
          findings.push({
            code: 'scheduled-checks-dependabot-interval',
            message: `dependabot ${ecosystem} schedule interval is ${entry?.schedule?.interval ?? 'unset'}, expected weekly`,
          });
        }
        if (entry?.['target-branch'] !== 'develop') {
          clean = false;
          findings.push({
            code: 'scheduled-checks-dependabot-target-branch',
            message: `dependabot ${ecosystem} target-branch is ${entry?.['target-branch'] ?? 'unset'}, expected develop`,
          });
        }
        if (entry?.directory !== directory) {
          clean = false;
          findings.push({
            code: 'scheduled-checks-dependabot-directory',
            message: `dependabot ${ecosystem} directory is ${entry?.directory ?? 'unset'}, expected ${directory}`,
          });
        }
        if (
          Array.isArray(entry?.ignore) &&
          entry.ignore.some((rule) => ['*', '**'].includes(rule?.['dependency-name']))
        ) {
          clean = false;
          findings.push({
            code: 'scheduled-checks-dependabot-ignored-all',
            message: `dependabot ${ecosystem} ignores every dependency, which disables updates`,
          });
        }
        if (
          typeof entry?.['open-pull-requests-limit'] === 'number' &&
          entry['open-pull-requests-limit'] <= 0
        ) {
          clean = false;
          findings.push({
            code: 'scheduled-checks-dependabot-disabled',
            message: `dependabot ${ecosystem} open-pull-requests-limit is 0, which disables updates`,
          });
        }
      }
      if (clean) facts.push(`dependabot ${ecosystem} weekly targeting develop`);
    }
  }

  return {
    findings,
    errors: findings.map((finding) => `${finding.code}: ${finding.message}`),
    facts,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argument = process.argv.find((value) => value.startsWith('--root='));
  const root = argument
    ? resolve(argument.slice('--root='.length))
    : fileURLToPath(new URL('../..', import.meta.url));
  try {
    const { findings, facts } = analyze(root);
    if (findings.length) {
      for (const finding of findings) console.error(`::error::${finding.code}: ${finding.message}`);
      console.error(`FAIL ${findings.length} scheduled-checks finding(s)`);
      process.exitCode = 1;
    } else {
      process.stdout.write(`PASS scheduled checks configured: ${facts.join('; ')}\n`);
    }
  } catch (error) {
    console.error(`::error::scheduled-checks-checker-failed: ${error.message}`);
    process.exitCode = 1;
  }
}
