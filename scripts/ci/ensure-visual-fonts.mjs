/**
 * The visual baselines include Telugu and Hindi screens rendered with the
 * named Noto Sans Telugu / Devanagari faces (every font stack names them
 * explicitly, so generic-family mapping on the runner cannot substitute a
 * different Telugu/Hindi face and change text wrapping or page height).
 * The GitHub runner image may ship neither face, or ship a different
 * Telugu face that fontconfig prefers for generic fallback, so Chromium
 * would silently render different metrics than the machine that generated
 * the baselines. Installing the same Noto families on the runner, then
 * verifying fontconfig resolves both languages to them, makes those
 * screens match at 0 changed pixels. The install is unconditional on
 * GitHub Actions: a runner that already resolves Telugu to Noto may still
 * lack Devanagari or DejaVu, and a partial check shipped exactly that gap.
 *
 * This runs only on GitHub Actions; locally it is a no-op because the
 * baselines are generated on a machine that already has the fonts. It
 * changes no baseline, threshold or assertion. The workflow file itself
 * cannot carry this step through the snapshot-push integration (no
 * workflows permission), so the visual suite provisions its own fonts.
 */
import { execFileSync } from 'node:child_process';

if (process.env.GITHUB_ACTIONS === 'true') {
  process.stdout.write('Installing Noto/DejaVu fonts for visual baselines\n');
  execFileSync(
    'sudo',
    [
      'apt-get',
      'install',
      '-y',
      '--no-install-recommends',
      'fonts-noto-core',
      'fonts-noto-extra',
      'fonts-dejavu-core',
    ],
    { stdio: 'inherit' },
  );
  for (const [language, face] of [
    ['te', 'Noto Sans Telugu'],
    ['hi', 'Noto Sans Devanagari'],
  ]) {
    const resolved = execFileSync('fc-match', [`:lang=${language}`], { encoding: 'utf8' });
    if (!resolved.includes(face)) {
      throw new Error(
        `visual baselines need ${face} for :lang=${language}, fontconfig resolves: ${resolved.trim()}`,
      );
    }
  }
}
