import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Repo root from this module, never the caller's cwd: running from a
// subdirectory must not shrink the scan to that subtree and pass.
const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const textExtensions = new Set([
  '.cjs',
  '.css',
  '.csv',
  '.env',
  '.example',
  '.html',
  '.ini',
  '.json',
  '.js',
  '.jsx',
  '.md',
  '.mjs',
  '.ps1',
  '.sh',
  '.sql',
  '.toml',
  '.svg',
  '.xml',
  '.mts',
  '.cts',
  '.properties',
  '.conf',
  '.cfg',
  '.go',
  '.py',
  '.tf',
  '.hcl',
  '.envrc',
  '.npmrc',
  '.netrc',
  '.ts',
  '.tsx',
  '.txt',
  '.yml',
  '.yaml',
  '',
]);

const forbiddenNames =
  /(^|\/)(?:\.env(?:\..*)?|\.npmrc|\.netrc|id_(?:rsa|ed25519|ecdsa)(?!\.pub)|credentials\.json|service[-_]account[^/]*\.json|.*\.(?:pem|key|p8|p12|pfx|jks|keystore|dump|sqlite|sqlite3|db|session|log))(?:$|\/)/i;
const privatePaths = /(^|\/)(?:data|logs|uploads|backups?|screenshots?|\.codeatlas)(?:\/|$)/i;
const allowlistedEmailDomains = new Set([
  'example.com',
  'example.org',
  'example.net',
  'example.invalid',
  'example.test',
  'employer.example',
  'localhost',
  'gserviceaccount.com',
]);
// Exact, non-personal role mailboxes named for transactional auth in the
// approved source set; this does not claim that either sender is live or verified.
// Keep this address-level instead of allowlisting the product domain so a
// future personal address at that domain still triggers review.
const allowlistedOperationalEmails = new Set([
  'noreply@careerscope.tech',
  'noreply@mail.careerscope.tech',
  // Public role mailbox named as the legal/grievance contact in the
  // proprietor Terms/Privacy drafts (owner-approved 2026-12-18); exact
  // address only, personal addresses at this domain still trigger review.
  'admin@careerscope.tech',
]);
// Narrow exceptions: one file, one detector, one exact matched value pinned
// by SHA-256 fingerprint (the value itself is never stored here). Anything
// else in the same file is still flagged.
export const ALLOWLIST = [
  {
    path: 'packages/core/src/admin.test.ts',
    type: 'private-key',
    fingerprint: '3021d90eb9437b2d',
    reason: 'Truncated private-key header string in a redaction test; no key material follows it.',
  },
  {
    path: 'packages/core/src/admin.test.ts',
    type: 'aws-access-key',
    fingerprint: '1a5d44a2dca19669',
    reason: 'Invented AWS-shaped string in a redaction test fixture.',
  },
];

// Only test/spec/fixture paths are exempt from the email/phone review:
// infra/ and design/ are production-shaped trees, so a personal address
// there is exactly what this gate exists to catch.
const fixturePath = /(?:\.test\.|\.spec\.|__fixtures__|^packages\/core\/src\/test-users\.ts$)/i;

const detectors = [
  ['private-key', /-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY(?: BLOCK)?-----/g],
  ['aws-access-key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  [
    'github-token',
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/g,
  ],
  [
    'provider-api-key',
    /\b(?:sk-(?:proj-|ant-|or-v1-)?[A-Za-z0-9_-]{20,}|xai-[A-Za-z0-9_-]{20,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9_-]{20,}|whsec_[A-Za-z0-9_-]{20,}|npm_[A-Za-z0-9_-]{20,}|glpat-[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9_-]{20,}|sbp_[A-Za-z0-9_-]{20,})\b/g,
  ],
  ['jwt', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  // Any host, loopback included, and an empty user (`redis://:pass@…`):
  // production services bind loopback, so exempting it hid exactly the
  // committed-password shape this gate exists to catch. Template and
  // obviously fake placeholder passwords stay exempt.
  [
    'database-credential-url',
    /\b(?:postgres(?:ql)?(?:\+[a-z0-9]+)?|mysql|mariadb|mssql|sqlserver|cockroachdb|redis|rediss|mongodb(?:\+srv)?|amqps?|ldaps?|sftp|ssh|nats|https?|ftp):\/\/[^\s:@'"/]*:([^\s@'"/]{4,})@/gi,
  ],
  ['resend-api-key', /\bre_(?!placeholder)[A-Za-z0-9_-]{20,}\b/g],
  [
    'webhook-url',
    /https:\/\/hooks\.slack\.com\/services\/T[A-Za-z0-9]+\/B[A-Za-z0-9]+\/[A-Za-z0-9]{16,}|https:\/\/(?:discord\.com|discordapp\.com)\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/g,
  ],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b|\bGOCSPX-[A-Za-z0-9_-]{20,}\b/g],
];

function trackedFiles() {
  return execFileSync('git', ['ls-files', '-z'], { cwd: root })
    .toString()
    .split('\0')
    .filter((path) => path && existsSync(join(root, path)));
}

function isTextPath(path) {
  return textExtensions.has(extname(path).toLowerCase()) || basename(path).startsWith('.env');
}

export function scanContent(content, path = '<memory>') {
  const findings = [];
  for (const [type, pattern] of detectors) {
    // Every match is judged: a placeholder or allowlisted first match must
    // not hide a real credential later in the same file.
    for (const match of content.matchAll(pattern)) {
      if (type === 'database-credential-url') {
        // Placeholder words exempt only a password that does not look real:
        // `url-password-kept` stays clean, a mixed-case password with digits
        // containing "password"/"secret" is still a leaked credential.
        const password = match[1] ?? '';
        if (/^(?:\$\{|<|\*\*)/.test(password)) continue;
        const placeholder =
          /(?:example|changeme|change-me|redacted|placeholder|invalid|synthetic|password|secret|your[-_])/i.test(
            password,
          );
        const looksReal =
          /[a-z]/.test(password) && /[A-Z]/.test(password) && /[0-9]/.test(password);
        if (placeholder && !looksReal) continue;
        // Short passwords count only when strong (mixed case, digit and
        // symbol); a short documentation password stays clean.
        if (!placeholder && password.length < 8 && !(looksReal && /[^A-Za-z0-9]/.test(password)))
          continue;
      }
      const fingerprint = createHash('sha256').update(match[0]).digest('hex').slice(0, 16);
      if (
        ALLOWLIST.some(
          (entry) =>
            entry.path === path && entry.type === type && entry.fingerprint === fingerprint,
        )
      )
        continue;
      findings.push({ type, path, severity: 'P1' });
    }
  }
  // A credential URL's `user:password@host` is not an email address; it is
  // already reported (or placeholder-exempted) as a credential above.
  const withoutCredentialUrls = content.replace(
    /\b(?:postgres(?:ql)?(?:\+[a-z0-9]+)?|mysql|mariadb|mssql|sqlserver|cockroachdb|redis|rediss|mongodb(?:\+srv)?|amqps?|ldaps?|sftp|ssh|nats|https?|ftp):\/\/[^\s'"/]+/gi,
    ' ',
  );
  const emailPattern = /\b[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,})\b/gi;
  for (const match of withoutCredentialUrls.matchAll(emailPattern)) {
    const domain = match[1].toLowerCase();
    if (
      !allowlistedOperationalEmails.has(match[0].toLowerCase()) &&
      !allowlistedEmailDomains.has(domain) &&
      !domain.endsWith('.invalid') &&
      // RFC 2606/6761 reserved TLDs can never be a real mailbox, however
      // many labels precede them (acme.example, team.test, host.localhost).
      !domain.endsWith('.example') &&
      !domain.endsWith('.test') &&
      !domain.endsWith('.localhost') &&
      !domain.endsWith('.gserviceaccount.com') &&
      domain !== 'openssh.com' &&
      !fixturePath.test(path)
    ) {
      findings.push({ type: 'possible-personal-email', path, severity: 'P2' });
      break;
    }
  }
  // Indian mobiles in +91, trunk-0 and bare 5-5 grouped forms. Alphanumeric
  // boundaries keep digit runs inside hex hashes from matching.
  if (
    !fixturePath.test(path) &&
    (/(?<![0-9A-Za-z+])(?:\+91[- .]?[6-9](?:\d{9}|\d{4}[- .]\d{5})|91[- .][6-9](?:\d{9}|\d{4}[- .]\d{5})|0[6-9]\d{9}|[6-9]\d{4}[- ]\d{5})(?![0-9A-Za-z])/.test(
      content,
    ) ||
      // A bare 10-digit mobile is only identifiable in a phone-shaped
      // field; elsewhere it is indistinguishable from an id.
      /(?:phone|mobile|whatsapp|contact[_-]?number)[^0-9A-Za-z]{0,20}[6-9]\d{9}(?![0-9A-Za-z])/i.test(
        content,
      ))
  ) {
    findings.push({ type: 'possible-personal-phone', path, severity: 'P2' });
  }
  return findings;
}

export function scanTracked(paths = trackedFiles()) {
  if (paths.length === 0) return [{ type: 'no-tracked-files-scanned', path: root, severity: 'P1' }];
  const findings = [];
  for (const path of paths) {
    if (forbiddenNames.test(path)) {
      findings.push({ type: 'forbidden-private-file', path, severity: 'P1' });
      continue;
    }
    if (privatePaths.test(path))
      findings.push({ type: 'private-artifact-path', path, severity: 'P2' });
    if (!isTextPath(path)) continue;
    let content;
    try {
      content = readFileSync(join(root, path), 'utf8');
    } catch {
      findings.push({ type: 'unreadable-tracked-file', path, severity: 'P1' });
      continue;
    }
    findings.push(...scanContent(content, path));
  }
  return findings;
}

export function scanHistory() {
  let names = '';
  try {
    names = execFileSync('git', ['log', '--all', '--name-only', '--format='], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 30000,
      maxBuffer: 64 * 1024 * 1024,
    }).toString();
  } catch {
    return [{ type: 'history-scan-timeout', path: 'git history', severity: 'P2' }];
  }
  const findings = [];
  const unique = [...new Set(names.split(/\r?\n/).filter(Boolean))];
  if (
    unique.some((path) =>
      /(?:\.env(?:\.|$)|\.npmrc$|\.netrc$|id_(?:rsa|ed25519|ecdsa)(?!\.pub)|credentials\.json$|service[-_]account[^/]*\.json$|\.(?:pem|key|p8|p12|pfx|jks|keystore|dump|sqlite|db|session|log)$|(?:^|\/)(?:data|logs|uploads|backups?)(?:\/|$))/i.test(
        path,
      ),
    )
  ) {
    findings.push({
      type: 'historical-private-path',
      path: `${unique.filter((path) => /(?:\.env(?:\.|$)|\.npmrc$|\.netrc$|id_(?:rsa|ed25519|ecdsa)(?!\.pub)|credentials\.json$|service[-_]account[^/]*\.json$|\.(?:pem|key|p8|p12|pfx|jks|keystore|dump|sqlite|db|session|log)$|(?:^|\/)(?:data|logs|uploads|backups?)(?:\/|$))/i.test(path)).length} historical path(s)`,
      severity: 'P2',
    });
  }
  return findings;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const unknown = process.argv.slice(2).filter((arg) => arg !== '--history');
  if (unknown.length > 0) {
    console.error(
      `privacy:P1 unknown argument: ${unknown.join(', ')} (only --history is supported)`,
    );
    process.exit(1);
  }
  const findings = scanTracked();
  const history = process.argv.includes('--history') ? scanHistory() : [];
  const all = [...findings, ...history];
  if (all.length) {
    for (const finding of all)
      console.error(`privacy:${finding.severity} ${finding.type} at ${finding.path}`);
    // Every finding blocks: a P2 personal email/phone or private-artifact
    // path that exits 0 is a gate that reports and then waves it through.
    process.exitCode = 1;
  } else {
    process.stdout.write(
      'Privacy scan passed: no high-confidence secrets or private artifacts in tracked files.',
    );
  }
  if (process.argv.includes('--history') && !history.length)
    process.stdout.write('History scan passed: no matching secret/private-path evidence.\n');
}
