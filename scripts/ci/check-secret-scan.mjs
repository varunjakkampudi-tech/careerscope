#!/usr/bin/env node
/**
 * Dedicated secret-scanning gate (Stage 19, item 19.16).
 *
 * Scans tracked text files (`git ls-files`) — or an explicit `--dir` tree
 * for fixtures — for high-confidence secret patterns:
 * - private-key blocks;
 * - AWS access key ids (AKIA/ASIA…);
 * - GitHub tokens (ghp_/gho_/… and github_pat_…);
 * - OpenAI/OpenRouter-style `sk-` keys;
 * - Slack `xox…` tokens;
 * - Resend `re_…` keys, Google API/OAuth secrets and JWTs;
 * - credential URLs (`postgres://user:pass@…`, `redis://:pass@…`) on any
 *   host, loopback included: production services bind loopback, so a
 *   committed loopback password is still a leaked production secret.
 *   Template (`${…}`) and obviously fake placeholder passwords are exempt;
 * - generic assigned secrets: a secret/password/api-key/token name assigned
 *   a long, high-entropy-looking literal value.
 *
 * Environment-variable names alone, placeholders (example, changeme,
 * redacted, your-…, …) and obviously fake fixture values are not flagged.
 * Findings report file, line and pattern name only — never the matched
 * value — so the gate output itself cannot leak a secret into CI logs.
 *
 * Honest limit: this is a local pattern scan of the current tracked tree.
 * It is not a hosted scanner (gitleaks/CodeQL secret scanning), it cannot
 * see git history, and it cannot detect entropy-only secrets with no
 * recognisable shape or assignment name.
 *
 * Usage:
 *   node scripts/ci/check-secret-scan.mjs            scan tracked files
 *   node scripts/ci/check-secret-scan.mjs --dir <d>  scan a directory tree
 * A missing directory, or a scan that finds no text files, fails closed.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', 'dist-types', '.next', 'coverage']);
const BINARY_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.woff',
  '.woff2',
  '.ttf',
  '.otf',
  '.pdf',
  '.zip',
  '.gz',
]);

/**
 * Narrow exceptions: one file, one pattern, one exact matched value pinned
 * by SHA-256 fingerprint (the value itself is never stored here), with the
 * reason the match is not a real secret. Anything else in the same file is
 * still flagged. Every entry must match a current raw finding; the test
 * suite checks that, so stale entries fail instead of silently widening.
 */
export const ALLOWLIST = [];

const PATTERNS = [
  ['private-key-block', /-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY-----/g],
  ['aws-access-key-id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  [
    'github-token',
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  ],
  ['provider-secret-key', /\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{20,}\b/g],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
  ['resend-api-key', /\bre_[A-Za-z0-9_-]{20,}\b/g],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b|\bGOCSPX-[A-Za-z0-9_-]{20,}\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  [
    'credential-url',
    /\b(?:postgres(?:ql)?|mysql|redis|rediss|mongodb(?:\+srv)?|amqp):\/\/[^\s:@'"/]*:(?!\$\{|<|\*\*|[^\s@'"/]*(?:example|changeme|change-me|redacted|placeholder|invalid|synthetic|password|secret|your[-_]))[^\s@'"/]{8,}@/gi,
  ],
];

const ASSIGNMENT =
  /([A-Za-z_$][A-Za-z0-9_$.-]*)\s*[:=]\s*(?:'([^'\n]{8,})'|"([^"\n]{8,})"|`([^`$\n]{8,})`|([^\s'",;]{8,}))/g;
const SECRET_NAME =
  /(?:secret|password|passwd|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key)/i;
const PLACEHOLDER =
  /(?:example|changeme|change-me|redacted|placeholder|your[-_]|dummy|fake|sample|not[-_ ]?a[-_ ]?secret|test[-_ ]?(?:secret|key|password|token)|^test[-_]|%s|xxxx|\*\*\*|<[^>]*>|\$\{|process\.env)/i;

function fingerprint(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function looksHighEntropy(value) {
  if (value.length < 16 || /\s/.test(value)) return false;
  if (/^(.)\1+$/.test(value)) return false;
  // Long hex (a common assigned-secret shape) counts on length alone.
  if (/^[0-9a-f]{32,}$/i.test(value)) return true;
  const lower = /[a-z]/.test(value);
  const upper = /[A-Z]/.test(value);
  const digit = /[0-9]/.test(value);
  // A symbol beyond slug punctuation (- _ . /) separates a password-like
  // literal from a label such as a header or cookie name.
  const strongSymbol = /[^A-Za-z0-9\-_./]/.test(value);
  if (lower && upper && digit) return true;
  if (lower && digit && strongSymbol && value.length >= 20) return true;
  return value.length >= 40 && [lower, upper, digit, strongSymbol].filter(Boolean).length >= 2;
}

/**
 * Raw findings for one file's source, before the allowlist. `path` is the
 * repo-relative POSIX path. Findings never carry the matched value; the
 * fingerprint exists only so allowlist entries can pin one exact match.
 */
export function scanContentRaw(source, path) {
  const findings = [];
  source.split('\n').forEach((text, index) => {
    const line = index + 1;
    for (const [pattern, regex] of PATTERNS) {
      for (const match of text.matchAll(regex)) {
        if (PLACEHOLDER.test(match[0])) continue;
        findings.push({ path, line, pattern, fingerprint: fingerprint(match[0]) });
      }
    }
    for (const match of text.matchAll(ASSIGNMENT)) {
      const [, name, single, double, backtick, bare] = match;
      if (!SECRET_NAME.test(name)) continue;
      // Names that describe a secret rather than hold one (…_FILE paths,
      // …Pattern/…Name/…Header labels) are not assignments of a value.
      if (/(?:_FILE|_NAME|Pattern|Header|Field)$/.test(name)) continue;
      const quoted = single ?? double ?? backtick;
      // An unquoted value counts only in env-style KEY=value form; in code
      // it is an expression (a call, a variable), not a literal secret.
      const value =
        quoted ?? (/^[A-Z][A-Z0-9_]*$/.test(name) ? bare?.replace(/[`'"]$/, '') : undefined);
      if (!value || PLACEHOLDER.test(value) || !looksHighEntropy(value)) continue;
      // A value already reported by a specific pattern is not double-counted.
      if (PATTERNS.some(([, regex]) => new RegExp(regex.source).test(value))) continue;
      findings.push({
        path,
        line,
        pattern: 'assigned-secret',
        fingerprint: fingerprint(value),
      });
    }
  });
  return findings;
}

/** Findings for one file after the narrow allowlist; no matched values. */
export function scanContent(source, path) {
  return scanContentRaw(source, path).filter(
    (finding) =>
      !ALLOWLIST.some(
        (entry) =>
          entry.path === finding.path &&
          entry.pattern === finding.pattern &&
          entry.fingerprint === finding.fingerprint,
      ),
  );
}

function collectDirectoryFiles(target, out) {
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    if (entry.isDirectory() && SKIPPED_DIRECTORIES.has(entry.name)) continue;
    const path = join(target, entry.name);
    if (entry.isDirectory()) collectDirectoryFiles(path, out);
    else if (entry.isFile()) out.push(path);
  }
}

function trackedFiles() {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root })
    .toString()
    .split('\0')
    .filter(Boolean)
    .map((path) => resolve(root, path))
    .filter((path) => existsSync(path));
}

/**
 * Scan tracked files, or the `--dir` tree when given. Throws on a missing
 * directory or an empty scan so the gate fails closed.
 */
export function checkSecretScan(dir) {
  let files;
  if (dir !== undefined) {
    const target = resolve(root, dir);
    if (!existsSync(target) || !statSync(target).isDirectory())
      throw new Error(`secret scan directory does not exist: ${dir}`);
    files = [];
    collectDirectoryFiles(target, files);
  } else {
    files = trackedFiles();
  }
  const textFiles = [...new Set(files)]
    .sort()
    .filter((file) => !BINARY_EXTENSIONS.has(extname(file).toLowerCase()));
  const findings = [];
  let scanned = 0;
  for (const file of textFiles) {
    const content = readFileSync(file, 'utf8');
    if (content.includes('\0')) continue;
    scanned += 1;
    const path = relative(root, file).split(sep).join('/');
    findings.push(...scanContent(content, path));
  }
  if (scanned === 0)
    throw new Error(
      dir !== undefined
        ? `secret scan found no text files under: ${dir}`
        : 'secret scan found no tracked text files',
    );
  findings.sort(
    (a, b) => a.path.localeCompare(b.path) || a.line - b.line || a.pattern.localeCompare(b.pattern),
  );
  return { files: scanned, findings };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const args = process.argv.slice(2);
    let dir;
    if (args.length === 2 && args[0] === '--dir') dir = args[1];
    else if (args.length !== 0) throw new Error('usage: check-secret-scan.mjs [--dir <directory>]');
    const { files, findings } = checkSecretScan(dir);
    if (findings.length > 0) {
      console.error(`FAIL secret scan: ${findings.length} possible secret(s) found`);
      for (const finding of findings)
        console.error(`  ${finding.path}:${finding.line} [${finding.pattern}]`);
      console.error('Matched values are never printed. Remove the secret and rotate it.');
      process.exit(1);
    }
    process.stdout.write(
      `PASS secret scan: ${files} text files scanned, no high-confidence secret patterns ` +
        '(local pattern scan only; not hosted gitleaks/CodeQL, no history or entropy-only coverage).\n',
    );
  } catch (error) {
    console.error(`FAIL secret scan: ${error.message}`);
    process.exit(1);
  }
}
