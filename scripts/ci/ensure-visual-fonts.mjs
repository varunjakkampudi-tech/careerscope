/**
 * The visual baselines include Telugu and Hindi screens rendered with the
 * Noto Sans Telugu / Devanagari system faces. The GitHub runner image ships
 * neither, so Chromium silently falls back to a different face and every
 * Telugu screen diffs by percent rather than pixels (exact-head CI,
 * 2026-12-22: sign-in-te-mobile 4.191% changed). Installing the same Noto
 * families on the runner makes those screens match at 0 changed pixels.
 *
 * This runs only on GitHub Actions; locally it is a no-op because the
 * baselines are generated on a machine that already has the fonts. It
 * changes no baseline, threshold or assertion. The workflow file itself
 * cannot carry this step through the snapshot-push integration (no
 * workflows permission), so the visual suite provisions its own fonts.
 */
import { execFileSync } from 'node:child_process';

if (process.env.GITHUB_ACTIONS === 'true') {
  let teluguFace = '';
  try {
    teluguFace = execFileSync('fc-match', [':lang=te'], { encoding: 'utf8' });
  } catch {
    teluguFace = '';
  }
  if (!teluguFace.includes('Noto Sans Telugu')) {
    process.stdout.write(
      `Installing Noto fonts for Telugu/Hindi visual baselines (fc-match: ${teluguFace.trim() || 'none'})\n`,
    );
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
  }
}
