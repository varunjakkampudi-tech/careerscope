/**
 * Deterministic iCalendar (.ics, RFC 5545) export generator.
 *
 * Pure and clock-free: the caller injects `dtstamp`, so the same input always
 * produces byte-identical output (safe for tests, caching and re-exports).
 * Used to let a candidate export interviews and deadlines to their own
 * calendar; CareerScope never sends calendar invites on anyone's behalf.
 *
 * Rules implemented:
 * - TEXT escaping for backslash, semicolon, comma and newlines (RFC 5545 §3.3.11).
 * - CRLF line endings and folding of long lines at 75 octets (§3.1), never
 *   splitting a multi-byte UTF-8 character.
 * - Timed events in UTC (`YYYYMMDDTHHMMSSZ`); all-day events as DATE values
 *   with an exclusive end date.
 */

export interface IcsEventInput {
  /** Stable unique id, e.g. `interview-<id>@careerscope`. Must be non-empty. */
  uid: string;
  /** Event title (SUMMARY). Must be non-empty. */
  title: string;
  /** Start instant (timed) or calendar day (all-day, read in UTC). */
  start: Date | string;
  /**
   * End instant / exclusive end day. Defaults to start + 60 minutes for
   * timed events and start + 1 day for all-day events.
   */
  end?: Date | string;
  allDay?: boolean;
  description?: string;
  location?: string;
  /** Link to the official posting or meeting. Newlines are rejected. */
  url?: string;
  status?: 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED';
  /** Revision counter; integer >= 0. */
  sequence?: number;
}

export interface IcsCalendarOptions {
  /** Injected creation timestamp — required so output stays deterministic. */
  dtstamp: Date | string;
  /** Calendar display name (X-WR-CALNAME). */
  calendarName?: string;
  /** Product identifier; defaults to `-//CareerScope//Export//EN`. */
  prodId?: string;
}

const CRLF = '\r\n';
const MAX_LINE_OCTETS = 75;

/**
 * Escape a TEXT value per RFC 5545 §3.3.11. Order matters: backslash
 * first. Other control characters are dropped rather than emitted: a
 * raw control byte (for example a NUL in a legacy stored title) makes
 * the whole file malformed for every event in it, and refusing would
 * lose the export entirely. Tab and newlines stay (newlines escaped).
 * Unicode line/paragraph separators (U+2028/U+2029) are escaped as
 * newlines too: they are not control characters, so they survived into
 * the file, where parsers that split on them read a title containing
 * one as extra content lines.
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\p{Cc}/gu, (char) => (char === '\t' || char === '\r' || char === '\n' ? char : ''))
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n|\u2028|\u2029/g, '\\n');
}

/**
 * Fold one logical line to physical lines of at most 75 octets, continuing
 * with CRLF + a single space. Folds on UTF-8 character boundaries so no
 * multi-byte character is split.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= MAX_LINE_OCTETS) return line;

  const chunks: string[] = [];
  let current = '';
  let currentOctets = 0;
  // Continuation lines start with a space, leaving 74 octets of content.
  let budget = MAX_LINE_OCTETS;
  for (const char of line) {
    const octets = encoder.encode(char).length;
    if (currentOctets + octets > budget) {
      chunks.push(current);
      current = '';
      currentOctets = 0;
      budget = MAX_LINE_OCTETS - 1;
    }
    current += char;
    currentOctets += octets;
  }
  if (current) chunks.push(current);
  return chunks.join(`${CRLF} `);
}

function toDate(value: Date | string, field: string): Date {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new TypeError(`Invalid ${field}: expected a valid date`);
  }
  return date;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Four-digit year. A year outside 0000-9999 has no RFC 5545 DATE-TIME
 * form, so it is refused instead of emitting a five-digit (or
 * unpadded three-digit) year no calendar can parse.
 */
function formatYear(date: Date, field: string): string {
  const year = date.getUTCFullYear();
  if (year < 0 || year > 9999) throw new RangeError(`Invalid ${field}: year out of range`);
  return String(year).padStart(4, '0');
}

/** `YYYYMMDDTHHMMSSZ` in UTC. */
function formatUtc(date: Date, field = 'date'): string {
  return (
    `${formatYear(date, field)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** `YYYYMMDD` in UTC, for all-day DATE values. */
function formatDate(date: Date, field = 'date'): string {
  return `${formatYear(date, field)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
}

function requireSingleLine(value: string, field: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new TypeError(`Invalid ${field}: must be non-empty`);
  // These values are emitted unescaped (UID, URL, PRODID), so any
  // whitespace or control character inside one breaks the content
  // line itself, not just its value.
  if (/[\s\p{Cc}]/u.test(trimmed)) {
    throw new TypeError(`Invalid ${field}: must not contain whitespace or control characters`);
  }
  return trimmed;
}

function eventLines(event: IcsEventInput, dtstamp: Date): string[] {
  const uid = requireSingleLine(event.uid, 'uid');
  const title = escapeIcsText(event.title.trim());
  if (!title) throw new TypeError('Invalid title: must be non-empty');

  const start = toDate(event.start, 'start');
  const allDay = event.allDay ?? false;
  const end = event.end
    ? toDate(event.end, 'end')
    : new Date(start.getTime() + (allDay ? 86_400_000 : 3_600_000));
  if (allDay ? formatDate(end) <= formatDate(start) : end.getTime() <= start.getTime()) {
    throw new RangeError('Invalid end: must be after start');
  }
  if (event.sequence !== undefined && (!Number.isInteger(event.sequence) || event.sequence < 0)) {
    throw new RangeError('Invalid sequence: must be an integer >= 0');
  }

  const lines = [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatUtc(dtstamp)}`,
    allDay ? `DTSTART;VALUE=DATE:${formatDate(start)}` : `DTSTART:${formatUtc(start)}`,
    allDay ? `DTEND;VALUE=DATE:${formatDate(end)}` : `DTEND:${formatUtc(end)}`,
    `SUMMARY:${title}`,
  ];
  const description = event.description ? escapeIcsText(event.description.trim()) : '';
  if (description) lines.push(`DESCRIPTION:${description}`);
  const location = event.location ? escapeIcsText(event.location.trim()) : '';
  if (location) lines.push(`LOCATION:${location}`);
  if (event.url?.trim()) lines.push(`URL:${requireSingleLine(event.url, 'url')}`);
  if (event.status) lines.push(`STATUS:${event.status}`);
  if (event.sequence !== undefined) lines.push(`SEQUENCE:${event.sequence}`);
  lines.push('END:VEVENT');
  return lines;
}

/**
 * Build a complete VCALENDAR document. Events keep the caller's order.
 * Throws TypeError/RangeError on invalid input rather than emitting a
 * malformed calendar.
 */
export function generateIcs(events: IcsEventInput[], options: IcsCalendarOptions): string {
  const dtstamp = toDate(options.dtstamp, 'dtstamp');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${requireSingleLine(options.prodId ?? '-//CareerScope//Export//EN', 'prodId')}`,
    'CALSCALE:GREGORIAN',
  ];
  if (options.calendarName?.trim()) {
    lines.push(`X-WR-CALNAME:${escapeIcsText(options.calendarName.trim())}`);
  }
  for (const event of events) lines.push(...eventLines(event, dtstamp));
  lines.push('END:VCALENDAR');
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}
