#!/usr/bin/env node
/**
 * Dedicated secret-scanning gate (Stage 19, item 19.16).
 *
 * Scans tracked text files (`git ls-files`) — or an explicit `--dir` tree
 * for fixtures — for high-confidence secret patterns:
 * - private-key blocks;
 * - AWS access key ids (AKIA/ASIA…);
 * - GitHub tokens (ghp_/gho_/… and github_pat_…);
 * - OpenAI/OpenRouter-style `sk-` keys and underscore provider keys
 *   (`sk_live_…`, `whsec_…`, `npm_…`, `glpat-…`, `hf_…`, `sbp_…`, `xai-…`;
 *   publishable `pk_live_…` keys are designed to ship and are not flagged);
 * - Slack `xox…` tokens;
 * - Resend `re_…` keys, Google API/OAuth secrets and JWTs;
 * - credential URLs (`postgres://user:pass@…`, `redis://:pass@…`,
 *   `https://user:pass@…` basic-auth and webhook URLs) on any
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
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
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
  '.wasm',
  '.mp4',
  '.mov',
  '.mp3',
  '.wav',
  '.bin',
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.class',
  '.jar',
  '.tar',
  '.tgz',
  '.7z',
  '.rar',
  '.avif',
  '.bmp',
]);

/**
 * Narrow exceptions: one file, one pattern, one exact matched value pinned
 * by SHA-256 fingerprint (the value itself is never stored here), with the
 * reason the match is not a real secret. Anything else in the same file is
 * still flagged. Every entry must match a current raw finding; the test
 * suite checks that, so stale entries fail instead of silently widening.
 */
export const ALLOWLIST = [
  {
    path: 'packages/core/src/admin.test.ts',
    pattern: 'private-key-block',
    fingerprint: '3021d90eb9437b2d',
    reason: 'Truncated private-key header string in a redaction test; no key material follows it.',
  },
  {
    path: 'packages/core/src/failure.test.ts',
    pattern: 'assigned-secret',
    fingerprint: 'a65cd1cd8f84a67e',
    reason: 'Invented bearer value in a failure-redaction test fixture.',
  },
  {
    path: 'packages/core/src/admin.test.ts',
    pattern: 'assigned-secret',
    fingerprint: '8be5d113c0871ce1',
    reason: 'Canonical base32 TOTP example value in a redaction test fixture.',
  },
];

const PATTERNS = [
  ['private-key-block', /-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY(?: BLOCK)?-----/g],
  ['aws-access-key-id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  [
    'github-token',
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  ],
  [
    'provider-secret-key',
    /\bsk-(?:proj-|or-v1-)?[A-Za-z0-9_-]{20,}\b|\b(?:(?:sk|rk)_(?:live|test)_|whsec_|npm_|hf_|sbp_)[A-Za-z0-9_-]{20,}\b|\bglpat-[A-Za-z0-9_-]{20,}\b|\bxai-[A-Za-z0-9_-]{20,}\b/g,
  ],
  ['slack-token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g],
  // Webhook URLs are bearer credentials in URL form: anyone holding one can post.
  [
    'webhook-url',
    /https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9]+\/B[A-Za-z0-9]+\/[A-Za-z0-9]{16,}|https:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/g,
  ],
  ['telegram-bot-token', /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}\b/g],
  ['resend-api-key', /\bre_[A-Za-z0-9_-]{20,}\b/g],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b|\bGOCSPX-[A-Za-z0-9_-]{20,}\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  [
    'credential-url',
    /\b(?:postgres(?:ql)?(?:\+[a-z0-9]+)?|mysql|mariadb|mssql|sqlserver|cockroachdb|redis|rediss|mongodb(?:\+srv)?|amqps?|ldaps?|sftp|ssh|nats|https?|ftp):\/\/[^\s:@'"/]*:([^\s@'"/]{4,})@/gi,
  ],
  // Token-as-username URLs (`https://<token>@host`, the git-clone shape):
  // no colon, so the credential-url pattern above cannot see them. A long
  // mixed-case alphanumeric userinfo with a digit is a token, not a username.
  [
    'url-embedded-token',
    /\bhttps?:\/\/(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Z])(?=[A-Za-z0-9_-]*[a-z])[A-Za-z0-9_-]{20,}@/g,
  ],
];

const ASSIGNMENT =
  /['"]?([A-Za-z_$][A-Za-z0-9_$.-]*)['"]?\s*\]?\s*[:=]\s*\(?\s*(?:'([^'\n]{4,})'|"([^"\n]{4,})"|`([^`$\n]{4,})`|([^\s'",;)\\]{8,}))/g;
const SECRET_NAME =
  /(?:secret|password|passwd|passphrase|api[_-]?key|access[_-]?token|auth[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?token|private[_-]?key|signing[_-]?key|encryption[_-]?key|authorization|bearer|credential|(?:^|[^A-Za-z])pwd(?:$|[^A-Za-z])|(?:^|[^A-Za-z])token(?:$|[^A-Za-z])|token$)/i;
const PLACEHOLDER =
  /(?:example|changeme|change-me|redacted|placeholder|your[-_]|dummy|fake|sample|not[-_ ]?a[-_ ]?secret|test[-_ ]?(?:secret|key|password|token)|^test[-_]|%s|xxxx|\*\*\*|<[^>]*>|\$\{|process\.env)/i;

const PLACEHOLDER_WORD =
  /(?:^|[-_./0-9])(?:example|changeme|change-me|redacted|placeholder|dummy|fake|sample|synthetic|invalid|test|your)(?:[-_./0-9]|$)/i;

/**
 * A value is a placeholder only when it is structurally a template
 * (`${...}`, `%s`, `<...>`, `process.env...`) or a placeholder word stands
 * as its own separated token (`your-secret-here`, `test-access-token`).
 * The same word embedded in a random-looking literal (`fake` glued to a
 * high-entropy suffix) does not exempt it.
 */
function isPlaceholderValue(value) {
  // Whole-value templates only: appending `${}`, `***` or `<x>` to a real
  // literal must not exempt it, and neither may prefixing it with a
  // placeholder token (`test-<real key>`). A placeholder word exempts only
  // a value whose remainder does not itself look like a secret.
  if (/^(?:\$\{[^}]*\}|<[^>]*>|\*+|%s|process\.env(?:\.[A-Za-z_$][\w$]*)?)$/.test(value))
    return true;
  // Template-led values from compose/shell/printf shapes
  // (`${VAR:?required}`, `$(command)`, `%s\n`): the literal part is the
  // template syntax, not a secret, provided nothing secret-shaped follows.
  if (/^\$\{[^}]*\}[^A-Za-z0-9]*$/.test(value) || /^\$\([^)]*\)$/.test(value)) return true;
  // An unclosed `${VAR:?message` is a compose template truncated at the
  // first space of its message, not a literal.
  if (/^\$\{[A-Za-z_][A-Za-z0-9_]*:[?+=-]/.test(value) && !value.includes('}')) return true;
  if (/^%s(?:[^A-Za-z0-9]|$)/.test(value) && !looksHighEntropy(value.slice(2))) return true;
  if (!PLACEHOLDER_WORD.test(value)) return false;
  const remainder = value
    .replace(
      /(?:example|changeme|change-me|redacted|placeholder|dummy|fake|sample|synthetic|invalid|test|your)/gi,
      '',
    )
    .replace(/^[-_./]+|[-_./]+$/g, '');
  // A sequential remainder (`placeholder-abcdef0123…`) is a fixture
  // sequence, not entropy, however long it runs.
  const sequential =
    remainder.length >= 8 &&
    [...remainder].every(
      (char, index, chars) =>
        index === 0 ||
        char.charCodeAt(0) - chars[index - 1].charCodeAt(0) === 1 ||
        char === '0' ||
        char === '1' ||
        char === 'a' ||
        char === 'A',
    );
  return sequential || (!looksHighEntropy(value) && !looksHighEntropy(remainder));
}

function fingerprint(value) {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function looksHighEntropy(value) {
  if (value.length < 16 || /\s/.test(value)) return false;
  if (/^(.)\1+$/.test(value)) return false;
  // Sequential fixture runs (`abcdef1234567890`) are not entropy.
  if (
    /^[A-Za-z0-9]+$/.test(value) &&
    [...value].every(
      (char, index, chars) =>
        index === 0 ||
        char.charCodeAt(0) - chars[index - 1].charCodeAt(0) === 1 ||
        char === '0' ||
        char === '1' ||
        char === 'a' ||
        char === 'A',
    )
  )
    return false;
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
  // A long single-case alphanumeric literal assigned to a secret-shaped
  // name is a key shape even without mixed case. Separated word slugs
  // (`synthetic-password-123`, HKDF info labels) stay labels, not secrets.
  if ((lower || upper) && digit && value.length >= 16 && /^[A-Za-z0-9]+$/.test(value)) return true;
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
        if (pattern === 'credential-url') {
          // Placeholder words exempt only a password that does not itself
          // look real: `url-password-kept` stays clean, while a mixed-case
          // password with digits that merely contains "password"/"secret"
          // (or any placeholder word) is still a leaked credential.
          const password = match[1] ?? '';
          if (/^(?:\$\{|<|\*\*)/.test(password)) continue;
          const placeholder =
            PLACEHOLDER.test(password) || /(?:password|secret|invalid|synthetic)/i.test(password);
          const looksReal =
            /[a-z]/.test(password) && /[A-Z]/.test(password) && /[0-9]/.test(password);
          if (placeholder && !looksReal) continue;
          // Short passwords count only when strong (mixed case, digit and
          // symbol): a short strong URL password is a leak, `pass` in
          // documentation is not.
          const strongShort = looksReal && /[^A-Za-z0-9]/.test(password);
          if (!placeholder && password.length < 8 && !strongShort) continue;
        } else if (
          PLACEHOLDER.test(match[0]) &&
          (!looksHighEntropy(match[0]) || match[0].includes('EXAMPLE'))
        )
          continue;
        findings.push({ path, line, pattern, fingerprint: fingerprint(match[0]) });
      }
    }
  });
  // Assignments are scanned per candidate line, joined with the next line
  // when the operator ends the line: a formatter wrapping
  // `const apiKey =\n  '…'` must not hide the literal, while lines with no
  // secret-shaped name (lockfile hashes, base64 baselines) never reach the
  // assignment regex at all.
  const lines = source.split('\n');
  const seenAssignments = new Set();
  lines.forEach((text, index) => {
    if (!SECRET_NAME.test(text)) return;
    const candidate =
      /[:=+]\s*$/.test(text) && index + 1 < lines.length ? `${text}\n${lines[index + 1]}` : text;
    for (const match of candidate.matchAll(ASSIGNMENT)) {
      const [, name, single, double, backtick, bare] = match;
      if (!SECRET_NAME.test(name)) continue;
      // Names that describe a secret rather than hold one (…_FILE paths,
      // …Pattern/…Name/…Header labels) are not assignments of a value.
      if (
        /(?:_FILE|_NAME|_URL|_PATH|Pattern|Header|Field|Url|URL|Path|Endpoint|Type|Length|Count|Expiry|Ttl|TTL|Info)$/.test(
          name,
        )
      )
        continue;
      let quoted = single ?? double ?? backtick;
      // String concatenation must not split a literal past the gate: two
      // quoted parts joined with `+` are one assigned value.
      if (quoted !== undefined) {
        let rest = candidate.slice(match.index + match[0].length);
        for (;;) {
          const part = /^\s*\+\s*(?:'([^'\n]*)'|"([^"\n]*)"|`([^`$\n]*)`)/.exec(rest);
          if (!part) break;
          quoted += part[1] ?? part[2] ?? part[3] ?? '';
          rest = rest.slice(part[0].length);
        }
      }
      // An unquoted value counts only in env-style KEY=value form; in code
      // it is an expression (a call, a variable), not a literal secret.
      const rawValue =
        quoted ?? (/^[A-Z][A-Z0-9_]*$/.test(name) ? bare?.replace(/[`'"]$/, '') : undefined);
      // An Authorization scheme word is not part of the secret and its
      // space must not defeat the entropy check. A URL value is judged by
      // the credential-url pattern, not here.
      const value = rawValue?.replace(/^(?:Bearer|Basic)\s+/i, '');
      if (!value || value.includes('://') || isPlaceholderValue(value) || !looksHighEntropy(value))
        continue;
      // A value already reported by a specific pattern is not double-counted.
      if (PATTERNS.some(([, regex]) => new RegExp(regex.source).test(value))) continue;
      const line = index + 1 + (match.index > text.length ? 1 : 0);
      const key = `${line}|${fingerprint(value)}`;
      if (seenAssignments.has(key)) continue;
      seenAssignments.add(key);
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

function collectDirectoryFiles(target, out, visited = new Set()) {
  // Follow symlinked files and directories: a link must not hide a secret
  // from the scan. Real paths are visited once, so link cycles terminate.
  const real = realpathSync(target);
  if (visited.has(real)) return;
  visited.add(real);
  for (const entry of readdirSync(target, { withFileTypes: true })) {
    const path = join(target, entry.name);
    let stat;
    try {
      stat = statSync(path); // follows symlinks; broken links throw
    } catch {
      throw new Error(`secret scan cannot stat: ${path}`);
    }
    if (stat.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) collectDirectoryFiles(path, out, visited);
    } else if (stat.isFile()) out.push(path);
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
    // A NUL byte in a text-extension file does not exempt it: the ASCII secret
    // patterns are still legible, and skipping would let one stray byte hide
    // a credential. Genuinely binary formats are excluded by extension above.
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
