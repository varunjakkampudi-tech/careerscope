/**
 * CSV export of a user's applications. Takes `LeadRecord`s from `@careerscope/core`; the route in
 * `app.ts` supplies only the signed-in user's rows.
 */

import type { LeadRecord } from '@careerscope/core';

/** Header row. Columns that come from the candidate's own claim are labelled "Candidate-reported". */
const columns = [
  'Job title',
  'Company',
  'Location',
  'Source',
  'Official job URL',
  'Application status',
  'Status updated at (UTC)',
  'Candidate-reported applied at (UTC)',
  'Candidate-reported method',
  'Candidate-reported confirmation',
  'Candidate-reported confidence',
  'Candidate-reported source',
  'Candidate-reported withdrawal reason',
  'Candidate-reported withdrawal note',
  'Tags',
  'Notes',
] as const;

/** Quotes a value for CSV and neutralises spreadsheet formulas: a leading `=`, `+`, `-` or `@` (after any whitespace or control characters) gets a `'` prefix. */
function csvCell(value: string | Date | null): string {
  const text = value instanceof Date ? value.toISOString() : (value ?? '');
  // Spreadsheet applications may execute cells beginning with formula
  // operators. Prefix those values as text, including when whitespace/control
  // characters precede the operator. CSV quoting alone does not prevent this.
  let firstContent = 0;
  while (firstContent < text.length) {
    const char = text[firstContent]!;
    // ASCII controls/space, Unicode whitespace (NBSP, ideographic space,
    // BOM, line/paragraph separators) and zero-width characters: a
    // spreadsheet that trims any of these before parsing would otherwise
    // see the formula operator first.
    if (!/[\p{Cc}\s\u200b-\u200d\u2060\ufeff]/u.test(char)) break;
    firstContent++;
  }
  const firstCharacter = text[firstContent];
  const safe = ['=', '+', '-', '@'].includes(firstCharacter ?? '') ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** Builds the CSV text with CRLF line endings. Every cell is quoted and formula-safe. */
export function applicationsCsv(records: readonly LeadRecord[]): string {
  const rows = records.map((record) => {
    const evidence = record.applicationEvidence;
    // The column is labelled UTC, but `appliedAt` is stored as the
    // candidate typed it, offset included ("2026-10-20T17:30:00+05:30"):
    // export the same instant in UTC instead of relabelling local time.
    const appliedAt = evidence ? new Date(evidence.appliedAt) : null;
    return [
      record.data.title,
      record.data.company,
      record.data.location,
      record.data.source,
      record.data.applyUrl,
      record.status,
      record.statusChangedAt,
      appliedAt && Number.isFinite(appliedAt.getTime()) ? appliedAt : (evidence?.appliedAt ?? null),
      evidence?.method ?? null,
      evidence?.confirmation ?? null,
      evidence?.confidence ?? null,
      evidence?.source ?? null,
      record.withdrawal?.reason ?? null,
      record.withdrawal?.note ?? null,
      record.tags.join('; '),
      record.notes,
    ] as const;
  });
  // UTF-8 BOM so spreadsheet apps render Telugu/Hindi names correctly.
  return (
    '\uFEFF' + [columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
  );
}
