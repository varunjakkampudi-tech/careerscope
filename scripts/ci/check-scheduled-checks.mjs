#!/usr/bin/env node
// Deterministic, read-only validation of the scheduled regression/security
// configuration (19.18). It parses the workflow and Dependabot files and
// fails closed with named findings when any of these regress:
//   - a nightly cron schedule on .github/workflows/ci.yml (daily, fixed
//     minute and hour, so the full suite runs once a night);
//   - a secret-scan step in that workflow (the privacy:check scan) that a
//     scheduled run can actually reach;
//   - Dependabot updates for npm, github-actions and docker, each weekly
//     and targeting the develop branch.
// It never writes, never calls the network and proves configuration only:
// evidence that a hosted scheduled run executed stays a CI-history fact,
// not something this checker can claim.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const DEPENDABOT_ECOSYSTEMS = ['npm', 'github-actions', 'docker'];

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
 * Whether a step/job `if` condition can still run on a scheduled event.
 * Absent means always; a condition that names the schedule event, or that
 * only excludes workflow_dispatch, keeps scheduled runs eligible. Anything
 * else fails closed, because proving arbitrary expressions is out of scope.
 */
export function reachableOnSchedule(condition) {
  if (condition === undefined || condition === null) return true;
  const text = String(condition);
  if (text.includes("'schedule'") || text.includes('"schedule"')) {
    // Eligible only when the schedule event is compared for equality, or
    // the condition merely excludes manual dispatch alongside it.
    return (
      /event_name\s*==\s*['"]schedule['"]/.test(text) ||
      /event_name\s*!=\s*['"]workflow_dispatch['"]/.test(text)
    );
  }
  return /event_name\s*!=\s*['"]workflow_dispatch['"]/.test(text);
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
    else facts.push(`nightly cron ${nightly.join(', ')}`);

    const jobs =
      workflow.jobs && typeof workflow.jobs === 'object' ? Object.entries(workflow.jobs) : [];
    let secretScan = null;
    for (const [jobName, job] of jobs) {
      const steps = Array.isArray(job?.steps) ? job.steps : [];
      for (const step of steps) {
        const run = typeof step?.run === 'string' ? step.run : '';
        const name = typeof step?.name === 'string' ? step.name : '';
        if (!run.includes('privacy:check') && !/secret/i.test(name)) continue;
        if (!run.includes('privacy:check')) continue;
        secretScan = { jobName, name, jobIf: job?.if, stepIf: step?.if };
      }
    }
    if (!secretScan)
      findings.push({
        code: 'scheduled-checks-secret-scan-missing',
        message: '.github/workflows/ci.yml has no secret-scan step running privacy:check',
      });
    else if (!reachableOnSchedule(secretScan.jobIf) || !reachableOnSchedule(secretScan.stepIf))
      findings.push({
        code: 'scheduled-checks-secret-scan-unreachable',
        message: `secret-scan step in job ${secretScan.jobName} is conditioned away from scheduled runs`,
      });
    else facts.push(`secret-scan step in job ${secretScan.jobName} reachable on schedule`);
  }

  const dependabot = readYaml(root, '.github/dependabot.yml', findings);
  if (dependabot) {
    const updates = Array.isArray(dependabot.updates) ? dependabot.updates : [];
    for (const ecosystem of DEPENDABOT_ECOSYSTEMS) {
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
      for (const entry of matches) {
        if (entry?.schedule?.interval !== 'weekly')
          findings.push({
            code: 'scheduled-checks-dependabot-interval',
            message: `dependabot ${ecosystem} schedule interval is ${entry?.schedule?.interval ?? 'unset'}, expected weekly`,
          });
        if (entry?.['target-branch'] !== 'develop')
          findings.push({
            code: 'scheduled-checks-dependabot-target-branch',
            message: `dependabot ${ecosystem} target-branch is ${entry?.['target-branch'] ?? 'unset'}, expected develop`,
          });
      }
      if (
        matches.every(
          (entry) =>
            entry?.schedule?.interval === 'weekly' && entry?.['target-branch'] === 'develop',
        )
      )
        facts.push(`dependabot ${ecosystem} weekly targeting develop`);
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
