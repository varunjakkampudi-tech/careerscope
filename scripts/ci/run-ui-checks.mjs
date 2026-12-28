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
 */
import { spawnSync } from 'node:child_process';

const phases = {
  'check-ui': ['--env-file=.env', '--import', 'tsx', 'scripts/tests/check-ui.ts'],
  'ensure-visual-fonts': ['scripts/ci/ensure-visual-fonts.mjs'],
  'visual-regression': ['--import', 'tsx', 'scripts/tests/visual-regression.ts'],
};

const selected =
  process.argv[2] === 'visual' ? ['ensure-visual-fonts', 'visual-regression'] : Object.keys(phases);

for (const phase of selected) {
  process.stdout.write(`::notice::ui phase started: ${phase}\n`);
  const result = spawnSync(process.execPath, phases[phase], { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    const detail = result.error
      ? `spawn error ${result.error.message}`
      : result.signal
        ? `terminated by signal ${result.signal}`
        : `exit code ${result.status}`;
    process.stdout.write(`::error::ui phase failed: ${phase} (${detail})\n`);
    process.exit(result.status ?? 1);
  }
  process.stdout.write(`::notice::ui phase passed: ${phase}\n`);
}
