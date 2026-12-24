// Test artifact/report collection (Stage 19, item 19.19).
// Scans explicitly named directories for test reports/logs and writes one
// deterministic JSON manifest (path, SHA-256, size) so a hosted or local run
// can retain exactly what was produced. Screenshots are excluded by default:
// they may show personal data, so including them requires both
// --include-screenshots and --privacy-reviewed. Secret-looking files
// (.env*, *secret*, *credential*, keys) are always excluded and listed as
// excluded, never hashed into the manifest. Fail-closed: a missing directory
// or zero collectable artifacts exits non-zero and writes nothing.
// Usage: node scripts/ci/collect-test-artifacts.mjs --dir <path> [--dir <path> ...]
//          [--include-screenshots --privacy-reviewed] [--out <manifest.json>]
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';

const reportExtensions = new Set(['.log', '.txt', '.json', '.xml', '.html', '.md']);
const screenshotExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const secretPattern =
  /(^|\/)(\.env($|\.)|.*(secret|credential|private[-_]?key|password|api[-_]?key|access[-_]?token|auth[-_]?token|session|id_rsa|id_ed25519).*|.*\.(pem|key|p12|p8|keystore|tfstate|har))$/i;

function walk(dir, found = [], symlinks = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const path = join(dir, entry.name);
    // Symlinks are never followed into the manifest (their target may live
    // outside the artifact tree) and never silently omitted either: they
    // are listed as excluded so the manifest accounts for every entry.
    if (entry.isSymbolicLink()) symlinks.push(path);
    else if (entry.isDirectory()) walk(path, found, symlinks);
    else if (entry.isFile()) found.push(path);
  }
  return { files: found, symlinks };
}

/**
 * Collects artifact records from directories. Paths in the manifest are
 * relative to each scanned directory's parent invocation form (`dir/file`)
 * with forward slashes, sorted, so the same tree yields the same manifest.
 */
export function collectTestArtifacts(
  dirs,
  { includeScreenshots = false, privacyReviewed = false } = {},
) {
  if (!Array.isArray(dirs) || dirs.length === 0)
    throw new Error('at least one --dir <path> is required');
  if (includeScreenshots && !privacyReviewed)
    throw new Error(
      'screenshots may show personal data: pass --privacy-reviewed only after reviewing them',
    );
  if (new Set(dirs).size !== dirs.length)
    throw new Error('duplicate --dir: each artifact directory may be named once');
  const artifacts = [];
  const excluded = [];
  for (const dir of dirs) {
    let stat;
    try {
      stat = statSync(dir);
    } catch (error) {
      throw new Error(`artifact directory missing: ${dir}: ${error.message}`);
    }
    if (!stat.isDirectory()) throw new Error(`artifact path is not a directory: ${dir}`);
    const { files, symlinks } = walk(dir);
    for (const path of symlinks)
      excluded.push({
        path: `${dir}/${relative(dir, path).split(sep).join('/')}`,
        reason: 'symlink, never collected',
      });
    for (const path of files) {
      const display = `${dir}/${relative(dir, path).split(sep).join('/')}`;
      const extension = extname(path).toLowerCase();
      if (secretPattern.test(display)) {
        excluded.push({ path: display, reason: 'secret-looking file, never collected' });
        continue;
      }
      const isScreenshot = screenshotExtensions.has(extension);
      if (isScreenshot && !includeScreenshots) {
        excluded.push({ path: display, reason: 'screenshot excluded pending privacy review' });
        continue;
      }
      if (!isScreenshot && !reportExtensions.has(extension)) {
        excluded.push({ path: display, reason: 'not a test report/log artifact' });
        continue;
      }
      const bytes = readFileSync(path);
      if (bytes.length === 0) {
        excluded.push({ path: display, reason: 'empty file' });
        continue;
      }
      artifacts.push({
        path: display,
        kind: isScreenshot ? 'screenshot' : 'report',
        sha256: createHash('sha256').update(bytes).digest('hex'),
        sizeBytes: bytes.length,
      });
    }
  }
  artifacts.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  excluded.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  if (artifacts.length === 0)
    throw new Error('no collectable test artifacts found; refusing an empty manifest');
  return {
    schemaVersion: 1,
    kind: 'test-artifacts',
    directories: [...dirs],
    screenshotsIncluded: includeScreenshots,
    privacyReviewed: includeScreenshots ? privacyReviewed : false,
    artifacts,
    excluded,
    counts: {
      artifacts: artifacts.length,
      reports: artifacts.filter((entry) => entry.kind === 'report').length,
      screenshots: artifacts.filter((entry) => entry.kind === 'screenshot').length,
      excluded: excluded.length,
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    // Strict parsing: an unknown, duplicated or value-less flag fails
    // instead of silently collecting (or writing) something else.
    const dirs = [];
    let out = null;
    let includeScreenshots = false;
    let privacyReviewed = false;
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (arg === '--include-screenshots' || arg === '--privacy-reviewed') {
        if (arg === '--include-screenshots' ? includeScreenshots : privacyReviewed)
          throw new Error(`duplicate argument: ${arg}`);
        if (arg === '--include-screenshots') includeScreenshots = true;
        else privacyReviewed = true;
        continue;
      }
      if (arg !== '--dir' && arg !== '--out') throw new Error(`unknown argument: ${arg}`);
      const value = args[index + 1];
      if (!value || value.startsWith('--')) throw new Error(`${arg} needs a value`);
      index += 1;
      if (arg === '--dir') dirs.push(value);
      else {
        if (out !== null) throw new Error('duplicate argument: --out');
        out = value;
      }
    }
    const manifest = collectTestArtifacts(dirs, { includeScreenshots, privacyReviewed });
    const text = `${JSON.stringify(manifest, null, 2)}\n`;
    if (out) writeFileSync(out, text);
    else process.stdout.write(text);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}
