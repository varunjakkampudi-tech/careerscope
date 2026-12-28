/**
 * Runs the browser acceptance phases in order (check-ui, visual fonts,
 * visual regression) and names the failing phase in a CI annotation.
 *
 * Each phase already annotates its own assertion failures, but a phase
 * that dies without throwing through those handlers (killed process,
 * module-load failure) previously surfaced only the generic exit-code
 * annotation: develop a6386ca1 (run 52191937640) and 2ebb9644 (run
 * 52219865073) both failed the browser step late, at about 34 minutes,
 * with no named failure. This wrapper changes no check: same commands,
 * same order, inherited stdio, and the first failing phase's exit code
 * is propagated unchanged.
 *
 * Visual regression runs as sequential shards (the existing VISUAL_SHARD
 * mechanism, interleaved so every screen is covered exactly once). One
 * Node + Chromium lifetime across ~1,020 screens and ~2,040 context
 * cycles grows allocator/renderer memory until the host kills the whole
 * step — develop d439ddc7 (run 52269298191) died that way inside
 * visual-regression with neither this wrapper's nor the phase's own
 * failure annotation surviving. Each shard is a fresh process and a
 * fresh browser; every assertion, baseline and threshold is unchanged,
 * and all shards run even when one fails, preserving the collect-every
 * -result behaviour. An explicit VISUAL_SHARD or VISUAL_FILTER keeps the
 * single-process behaviour the caller asked for.
 */
import { spawnSync } from 'node:child_process';

const phases = {
  'check-ui': ['--env-file=.env', '--import', 'tsx', 'scripts/tests/check-ui.ts'],
  'ensure-visual-fonts': ['scripts/ci/ensure-visual-fonts.mjs'],
  'visual-regression': ['--import', 'tsx', 'scripts/tests/visual-regression.ts'],
};

const VISUAL_SHARDS = 4;

const selected =
  process.argv[2] === 'visual' ? ['ensure-visual-fonts', 'visual-regression'] : Object.keys(phases);

function shardReportPath(configured, shard, extension) {
  if (!configured) return `test-results/visual-report-shard${shard}.${extension}`;
  if (configured === 'none') return configured;
  return configured.replace(/(\.[^.]+)$/, `-shard${shard}$1`);
}

function runPhase(phase, env) {
  const result = spawnSync(process.execPath, phases[phase], { stdio: 'inherit', env });
  if (result.error || result.status !== 0) {
    const detail = result.error
      ? `spawn error ${result.error.message}`
      : result.signal
        ? `terminated by signal ${result.signal}`
        : `exit code ${result.status}`;
    process.stdout.write(`::error::ui phase failed: ${phase} (${detail})\n`);
    return result.status ?? 1;
  }
  return 0;
}

for (const phase of selected) {
  process.stdout.write(`::notice::ui phase started: ${phase}\n`);
  if (phase === 'visual-regression' && !process.env.VISUAL_SHARD && !process.env.VISUAL_FILTER) {
    let failure = 0;
    for (let shard = 0; shard < VISUAL_SHARDS; shard += 1) {
      process.stdout.write(
        `::notice::ui phase shard started: ${phase} ${shard}/${VISUAL_SHARDS}\n`,
      );
      const status = runPhase(phase, {
        ...process.env,
        VISUAL_SHARD: `${shard}/${VISUAL_SHARDS}`,
        VISUAL_REPORT_JSON: shardReportPath(process.env.VISUAL_REPORT_JSON, shard, 'json'),
        VISUAL_REPORT_MD: shardReportPath(process.env.VISUAL_REPORT_MD, shard, 'md'),
      });
      if (status !== 0 && failure === 0) failure = status;
      else if (status === 0) {
        process.stdout.write(
          `::notice::ui phase shard passed: ${phase} ${shard}/${VISUAL_SHARDS}\n`,
        );
      }
    }
    if (failure !== 0) process.exit(failure);
  } else {
    const status = runPhase(phase, process.env);
    if (status !== 0) process.exit(status);
  }
  process.stdout.write(`::notice::ui phase passed: ${phase}\n`);
}
