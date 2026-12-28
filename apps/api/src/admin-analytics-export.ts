/**
 * CSV export of the platform analytics aggregates (admin console,
 * Analytics/Reports/Exports). The route in `app.ts` supplies the same
 * aggregate counts the JSON analytics route returns — grouped counts only,
 * never per-person rows — so this export can contain no personal data.
 */

export interface AdminAnalytics {
  usersByRole: Record<string, number>;
  leadsByStatus: Record<string, number>;
  moderationByStatus: Record<string, number>;
  privacyByStatus: Record<string, number>;
}

/** Group order in the export, matching the admin panel's analytics list. */
const groups = [
  ['users', 'usersByRole'],
  ['leads', 'leadsByStatus'],
  ['moderation', 'moderationByStatus'],
  ['privacy', 'privacyByStatus'],
] as const;

/** Quotes a value for CSV and neutralises spreadsheet formulas, as in application-export.ts. */
function csvCell(value: string): string {
  let firstContent = 0;
  while (firstContent < value.length) {
    const char = value[firstContent]!;
    if (!/[\p{Cc}\s\u200b-\u200d\u2060\ufeff]/u.test(char)) break;
    firstContent++;
  }
  const firstCharacter = value[firstContent];
  const safe = ['=', '+', '-', '@'].includes(firstCharacter ?? '') ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/**
 * Builds the CSV text with CRLF line endings. One row per group/key, keys
 * sorted for a stable diff between exports, plus a `total` row per group.
 * Counts are clamped to non-negative integers: a malformed count from the
 * database layer must never reach a spreadsheet as-is.
 */
export function adminAnalyticsCsv(analytics: AdminAnalytics): string {
  const rows: string[][] = [['Group', 'Key', 'Count']];
  for (const [group, field] of groups) {
    const entries = Object.entries(analytics[field] ?? {}).sort(([a], [b]) => a.localeCompare(b));
    let total = 0;
    for (const [key, count] of entries) {
      const safeCount = Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
      total += safeCount;
      rows.push([group, key, String(safeCount)]);
    }
    rows.push([group, 'total', String(total)]);
  }
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
