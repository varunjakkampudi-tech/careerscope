// Automated release-notes generation from CHANGELOG.md (Stage 21, item 21.09).
// Extracts one version (or Unreleased) section, prepends a title/version/date header and
// appends the traceability verification counts. While gated or unverified items remain
// the notes say NOT READY and that registration stays closed; generating notes never
// authorizes a tag, a GitHub Release, or a deployment. Fail-closed: a missing or empty
// section exits non-zero and writes nothing.
// Usage: node scripts/release/generate-release-notes.mjs [--version <x.y.z>|Unreleased]
//          [--date YYYY-MM-DD] [--changelog <path>] [--traceability <path>] [--out <file>]
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { completionCounts } from './release-candidate.mjs';

function normalizeVersion(version) {
  const text = String(version ?? 'Unreleased').trim();
  return /^unreleased$/i.test(text) ? 'Unreleased' : text.replace(/^v/, '');
}

/**
 * Returns the body of the `## [<version>]` section (without its heading), or null when
 * the section does not exist. A versioned heading may carry a ` - YYYY-MM-DD` suffix.
 */
export function extractSection(changelog, version = 'Unreleased') {
  const wanted = normalizeVersion(version);
  const lines = String(changelog).split('\n');
  let start = -1;
  let end = lines.length;
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^## \[([^\]]+)\]/.exec(lines[index]);
    if (!match) continue;
    if (start >= 0) {
      end = index;
      break;
    }
    if (normalizeVersion(match[1]) === wanted) start = index + 1;
  }
  if (start < 0) return null;
  return lines.slice(start, end).join('\n').trim();
}

/** Builds release notes. Throws when the changelog section is missing or has no entries. */
export function buildReleaseNotes({ changelog, traceability, version = 'Unreleased', date }) {
  const label = normalizeVersion(version);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) throw new Error(`date must be YYYY-MM-DD: ${date}`);
  const body = extractSection(changelog, label);
  if (body === null) throw new Error(`CHANGELOG.md has no [${label}] section`);
  if (!/^- /m.test(body))
    throw new Error(`CHANGELOG.md [${label}] section has no entries; refusing empty release notes`);
  const counts = completionCounts(traceability.items ?? []);
  if (!counts.total) throw new Error('traceability inventory has no items');
  const ready = counts.gated === 0 && counts.verified === counts.total;
  const status = ready
    ? 'READY: all traceability items verified, no gated items.'
    : 'NOT READY: gated/unverified items remain. Registration stays closed pending ' +
      'owner-approved legal text at public URLs, no discovery provider is activated by ' +
      'these notes, and generating them does not authorize a tag, release, or deployment.';
  return [
    `# CareerScope ${label} release notes`,
    '',
    `Date: ${date}`,
    '',
    body,
    '',
    '## Verification status',
    '',
    `- Verified: ${counts.verified}/${counts.total} (${counts.verifiedPercent}%)`,
    `- Partial: ${counts.partial} · Gated: ${counts.gated} · Not started: ${counts['not-started']}`,
    `- ${status}`,
    '',
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const value = (flag) => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : null;
  };
  try {
    const root = process.cwd();
    const notes = buildReleaseNotes({
      changelog: readFileSync(value('--changelog') ?? join(root, 'CHANGELOG.md'), 'utf8'),
      traceability: JSON.parse(
        readFileSync(
          value('--traceability') ??
            join(root, 'docs/requirements/OWNER-ROADMAP-TRACEABILITY.json'),
          'utf8',
        ),
      ),
      version: value('--version') ?? 'Unreleased',
      date: value('--date') ?? new Date().toISOString().slice(0, 10),
    });
    if (value('--out')) writeFileSync(value('--out'), notes);
    else process.stdout.write(notes);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}
