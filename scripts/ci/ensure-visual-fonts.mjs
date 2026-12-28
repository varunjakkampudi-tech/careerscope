/**
 * The visual baselines include Telugu and Hindi screens rendered with the
 * named Noto Sans Telugu / Devanagari faces (every font stack names them
 * explicitly, so generic-family mapping on the runner cannot substitute a
 * different Telugu/Hindi face and change text wrapping or page height).
 *
 * Installing the packages alone is not enough on the GitHub runner: the
 * image can already carry another Devanagari/Telugu face (for example a
 * Lohit or UI variant) that fontconfig prefers for `:lang=hi` / `:lang=te`
 * generic fallback, and its font cache can be stale after apt installs.
 * So this provisions fonts in three steps, unconditionally on GitHub
 * Actions:
 *   1. apt-get update, then install the packages that actually contain
 *      the faces: fonts-noto-core ships NotoSansDevanagari-Regular.ttf
 *      and NotoSansTelugu-Regular.ttf (verified with dpkg -S), and
 *      fonts-noto-extra ships their additional weights. There is no
 *      per-script Noto package for Devanagari on Ubuntu.
 *   2. A fontconfig local rule that prepends the Noto face for Hindi and
 *      Telugu patterns, so generic fallback resolves to the same face
 *      the baselines were generated with instead of a runner-preferred
 *      substitute.
 *   3. fc-cache refresh, then hard verification that fontconfig resolves
 *      both languages (generic and named) to the Noto faces.
 *
 * This runs only on GitHub Actions; locally it is a no-op because the
 * baselines are generated on a machine that already has the fonts. It
 * changes no baseline, threshold or assertion. The workflow file itself
 * cannot carry this step through the snapshot-push integration (no
 * workflows permission), so the visual suite provisions its own fonts.
 */
import { execFileSync } from 'node:child_process';

const FACES = [
  ['hi', 'Noto Sans Devanagari'],
  ['te', 'Noto Sans Telugu'],
];

const FONTCONFIG_RULE = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
${FACES.map(
  ([language, face]) => `  <match target="pattern">
    <test name="lang" compare="contains">
      <string>${language}</string>
    </test>
    <edit name="family" mode="prepend" binding="strong">
      <string>${face}</string>
    </edit>
  </match>`,
).join('\n')}
</fontconfig>
`;

// Surface any failure as a CI annotation, like check-ui/visual-regression:
// without it a fonts failure shows only the generic exit-code annotation
// (develop a6386ca1 browser step, run 52191937640, failed late with no
// named assertion). The error is rethrown unchanged.
try {
  ensureVisualFonts();
} catch (error) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  process.stdout.write(
    `::error::ensure-visual-fonts failed: ${message.replaceAll('\n', ' | ').slice(0, 600)}\n`,
  );
  throw error;
}

function ensureVisualFonts() {
  if (process.env.GITHUB_ACTIONS !== 'true') return;
  process.stdout.write('Installing Noto/DejaVu fonts for visual baselines\n');
  execFileSync('sudo', ['apt-get', 'update', '-qq'], { stdio: 'inherit' });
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
      'fontconfig',
    ],
    { stdio: 'inherit' },
  );
  execFileSync('sudo', ['tee', '/etc/fonts/conf.d/99-careerscope-visual-fonts.conf'], {
    input: FONTCONFIG_RULE,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
  execFileSync('sudo', ['fc-cache', '-f'], { stdio: 'inherit' });
  for (const [language, face] of FACES) {
    for (const pattern of [`:lang=${language}`, `${face}:lang=${language}`]) {
      const resolved = execFileSync('fc-match', [pattern], { encoding: 'utf8' });
      if (!resolved.includes(`"${face}"`)) {
        throw new Error(
          `visual baselines need ${face} for ${pattern}, fontconfig resolves: ${resolved.trim()}`,
        );
      }
    }
  }
  const dejavu = execFileSync('fc-match', ['DejaVu Sans'], { encoding: 'utf8' });
  if (!dejavu.includes('"DejaVu Sans"')) {
    throw new Error(`visual baselines need DejaVu Sans, fontconfig resolves: ${dejavu.trim()}`);
  }
}
