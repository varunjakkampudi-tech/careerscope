#!/usr/bin/env node
/**
 * Localization coverage guard.
 *
 * The interface catalogue (apps/web/src/lib/locale.ts) is complete for
 * en/te/hi, but many screens still carry hard-coded English copy — the
 * language settings help text says so plainly. This check makes that debt
 * measurable and one-directional: it counts hard-coded user-facing strings
 * (JSX text, aria-label, placeholder, title) per file and fails when any
 * file's count grows past the recorded baseline or a new file adds
 * hard-coded copy. Localizing a screen lowers its count; update the
 * baseline in the same change. It also pins the non-copy surfaces:
 * dates must format through the interface locale (never the browser
 * default), verification email must exist in te/hi, and `<html lang>` must
 * sync to the stored interface language.
 *
 * Run: npm run localization:check
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, 'utf8');

/**
 * Baseline hard-coded-string counts, recorded 2026-12-18. These numbers are
 * debt, not approval: every entry is English copy a Telugu/Hindi user sees
 * untranslated. Counts may only go down.
 */
const baseline = {
  'apps/web/src/app/(app)/dashboard/page.tsx': 36,
  'apps/web/src/app/(app)/matching/page.tsx': 5,
  'apps/web/src/components/brand-logo.tsx': 1,
  'apps/web/src/components/career-links-view.tsx': 4,
  'apps/web/src/components/dashboard-shell.tsx': 2,
  'apps/web/src/components/interview-organizer.tsx': 34,
  'apps/web/src/components/job-search-view.tsx': 13,
  'apps/web/src/components/match-evidence.tsx': 8,
  'apps/web/src/components/preparation-panel.tsx': 10,
  'apps/web/src/components/profile-editor.tsx': 59,
  'apps/web/src/components/profile-privacy-claims.tsx': 17,
  'apps/web/src/components/resume-docx-preview.tsx': 2,
  'apps/web/src/components/resume-field-corrections.tsx': 6,
  'apps/web/src/components/resume-panel.tsx': 27,
  'apps/web/src/components/resume-pdf-preview.tsx': 3,
  'apps/web/src/components/saved-leads.tsx': 82,
};

/** User-facing string literals that bypass the catalogue in one source file. */
export function hardCodedCount(source) {
  const jsxText = [...source.matchAll(/>\s*(?!Promise\b)([A-Z][A-Za-z][^<>{}]{2,120}?)\s*</g)]
    .length;
  const ariaLabels = [
    ...source.matchAll(/aria-label=(?:"([^"]*[A-Za-z][^"]*)"|\{`([^`]*[A-Za-z][^`]*)`\})/g),
  ].length;
  const placeholders = [...source.matchAll(/placeholder="([^"]*[A-Za-z][^"]*)"/g)].length;
  const titles = [...source.matchAll(/\btitle="([^"]*[A-Za-z][^"]*)"/g)].length;
  return jsxText + ariaLabels + placeholders + titles;
}

function webSources(dir = 'apps/web/src', out = []) {
  for (const entry of readdirSync(`${root}/${dir}`, { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) webSources(path, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.')) out.push(path);
  }
  return out;
}

export function checkLocalization() {
  const problems = [];
  let total = 0;
  let baselineTotal = 0;
  for (const path of webSources()) {
    if (path === 'apps/web/src/lib/locale.ts') continue;
    const count = hardCodedCount(read(path));
    total += count;
    const allowed = baseline[path] ?? 0;
    baselineTotal += allowed;
    if (count > allowed) {
      problems.push(
        `${path}: ${count} hard-coded user-facing strings, baseline ${allowed}. ` +
          'Add catalogue entries (en/te/hi) instead of literal copy.',
      );
    } else if (count < allowed) {
      problems.push(
        `${path}: improved to ${count} (baseline ${allowed}); lower the baseline in ` +
          'scripts/ci/check-localization-coverage.mjs in the same change.',
      );
    }
  }

  // Dates/numbers: browser-default formatting ignores the interface language.
  for (const path of webSources()) {
    const source = read(path);
    if (/toLocale(?:Date|Time)?String\(\s*\)/.test(source))
      problems.push(`${path}: toLocale*String() without a locale uses the browser default`);
    if (/toLocale(?:Date|Time)?String\(\s*undefined/.test(source))
      problems.push(`${path}: toLocale*String(undefined) uses the browser default`);
    if (/Intl\.DateTimeFormat\(\s*undefined/.test(source))
      problems.push(`${path}: Intl.DateTimeFormat(undefined) uses the browser default`);
  }

  // Verification email exists in every interface language.
  const delivery = read('packages/core/src/email-otp-delivery.ts');
  for (const locale of ['te', 'hi']) {
    if (!delivery.includes(`  ${locale}: {`))
      problems.push(`email-otp-delivery.ts: no ${locale} verification-email copy`);
  }
  if (!delivery.includes('language: locale'))
    problems.push('email-otp-delivery.ts: email HTML lang must follow the message locale');

  // Screen readers and native validation follow <html lang>.
  const localeSource = read('apps/web/src/lib/locale.ts');
  if (!localeSource.includes('syncDocumentLanguage(locale)'))
    problems.push('locale.ts: <html lang> must sync to the stored interface language');

  return { problems, total, baselineTotal };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { problems, total, baselineTotal } = checkLocalization();
  if (problems.length > 0) {
    for (const problem of problems) console.error(`FAIL ${problem}`);
    process.exit(1);
  }
  process.stdout.write(
    `PASS localization coverage: ${total} hard-coded strings at baseline ${baselineTotal} ` +
      '(debt may only shrink); dates, email locales and <html lang> are wired.\n',
  );
}
