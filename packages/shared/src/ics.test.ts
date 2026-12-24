import { describe, expect, it } from 'vitest';
import { escapeIcsText, foldIcsLine, generateIcs } from './ics.js';

const dtstamp = '2026-12-17T10:00:00Z';

describe('escapeIcsText', () => {
  it('escapes unicode line and paragraph separators as newlines', () => {
    // U+2028/U+2029 are not control characters; unescaped they let a
    // title read as extra content lines to parsers that split on them.
    expect(escapeIcsText('a\u2028BEGIN:VEVENT\u2029b')).toBe('a\\nBEGIN:VEVENT\\nb');
    const ics = generateIcs(
      [{ uid: 'x@careerscope', title: 'A\u2028BEGIN:VEVENT', start: '2027-01-05T10:00:00Z' }],
      { dtstamp },
    );
    expect(ics).not.toContain('\u2028');
    expect(ics.split('\r\n').filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(1);
  });

  it('escapes backslash, semicolon, comma and newlines', () => {
    expect(escapeIcsText('a\\b;c,d\ne\r\nf')).toBe('a\\\\b\\;c\\,d\\ne\\nf');
  });
});

describe('foldIcsLine', () => {
  it('leaves short lines untouched', () => {
    expect(foldIcsLine('SUMMARY:Interview')).toBe('SUMMARY:Interview');
  });

  it('folds long lines at 75 octets with CRLF + space continuations', () => {
    const folded = foldIcsLine(`SUMMARY:${'x'.repeat(200)}`);
    const physical = folded.split('\r\n');
    expect(physical.length).toBeGreaterThan(1);
    for (const line of physical) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(physical.slice(1).every((line) => line.startsWith(' '))).toBe(true);
    // Unfolding restores the original logical line.
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'x'.repeat(200)}`);
  });

  it('never splits a multi-byte UTF-8 character', () => {
    const original = `SUMMARY:${'₹'.repeat(60)}`;
    const folded = foldIcsLine(original);
    for (const line of folded.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(folded.replace(/\r\n /g, '')).toBe(original);
  });
});

describe('generateIcs', () => {
  it('renders a timed event in UTC with CRLF endings and injected DTSTAMP', () => {
    const ics = generateIcs(
      [
        {
          uid: 'interview-1@careerscope',
          title: 'Interview, round 1; bring ID',
          start: '2026-12-20T04:30:00Z',
          end: '2026-12-20T05:30:00Z',
          location: 'Video call',
          url: 'https://example.com/meet',
          status: 'CONFIRMED',
          sequence: 1,
        },
      ],
      { dtstamp, calendarName: 'CareerScope interviews' },
    );
    expect(ics).toContain('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n');
    expect(ics).toContain('DTSTAMP:20261217T100000Z');
    expect(ics).toContain('DTSTART:20261220T043000Z');
    expect(ics).toContain('DTEND:20261220T053000Z');
    expect(ics).toContain('SUMMARY:Interview\\, round 1\\; bring ID');
    expect(ics).toContain('X-WR-CALNAME:CareerScope interviews');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('is deterministic for identical input', () => {
    const event = { uid: 'a@careerscope', title: 'Deadline', start: '2027-01-05T00:00:00Z' };
    expect(generateIcs([event], { dtstamp })).toBe(generateIcs([event], { dtstamp }));
  });

  it('defaults timed events to one hour', () => {
    const ics = generateIcs(
      [{ uid: 'a@careerscope', title: 'Call', start: '2027-01-05T10:00:00Z' }],
      { dtstamp },
    );
    expect(ics).toContain('DTEND:20270105T110000Z');
  });

  it('renders all-day events as DATE values with exclusive end', () => {
    const ics = generateIcs(
      [{ uid: 'a@careerscope', title: 'Offer deadline', start: '2027-01-05', allDay: true }],
      { dtstamp },
    );
    expect(ics).toContain('DTSTART;VALUE=DATE:20270105');
    expect(ics).toContain('DTEND;VALUE=DATE:20270106');
  });

  it('supports an empty calendar', () => {
    const ics = generateIcs([], { dtstamp });
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).not.toContain('BEGIN:VEVENT');
  });

  it('rejects invalid input instead of emitting a malformed calendar', () => {
    expect(() =>
      generateIcs([{ uid: '', title: 'X', start: '2027-01-05T10:00:00Z' }], { dtstamp }),
    ).toThrow(TypeError);
    expect(() =>
      generateIcs([{ uid: 'a', title: ' ', start: '2027-01-05T10:00:00Z' }], { dtstamp }),
    ).toThrow(TypeError);
    expect(() => generateIcs([{ uid: 'a', title: 'X', start: 'not a date' }], { dtstamp })).toThrow(
      TypeError,
    );
    expect(() =>
      generateIcs(
        [
          {
            uid: 'a',
            title: 'X',
            start: '2027-01-05T10:00:00Z',
            end: '2027-01-05T09:00:00Z',
          },
        ],
        { dtstamp },
      ),
    ).toThrow(RangeError);
    expect(() =>
      generateIcs(
        [{ uid: 'a', title: 'X', start: '2027-01-05T10:00:00Z', url: 'https://x\nINJECTED:1' }],
        { dtstamp },
      ),
    ).toThrow(TypeError);
    expect(() => generateIcs([], { dtstamp: 'nope' })).toThrow(TypeError);
  });
});

describe('generateIcs control characters and year bounds', () => {
  it('drops control bytes from TEXT instead of malforming the whole file', () => {
    const ics = generateIcs(
      [{ uid: 'a@careerscope', title: 'Round\u0000 1\u0007', start: '2027-01-05T10:00:00Z' }],
      { dtstamp },
    );
    expect(ics).toContain('SUMMARY:Round 1');
    expect(ics).not.toContain('\u0000');
    expect(escapeIcsText('a\u0007b\tc')).toBe('ab\tc');
  });

  it('refuses whitespace or controls inside unescaped UID/URL values', () => {
    expect(() =>
      generateIcs([{ uid: 'a b', title: 'X', start: '2027-01-05T10:00:00Z' }], { dtstamp }),
    ).toThrow(TypeError);
    expect(() =>
      generateIcs(
        [{ uid: 'a', title: 'X', start: '2027-01-05T10:00:00Z', url: 'https://x.example/a b' }],
        { dtstamp },
      ),
    ).toThrow(TypeError);
  });

  it('pads years to four digits and refuses years with no DATE-TIME form', () => {
    const ics = generateIcs([{ uid: 'a', title: 'X', start: '0999-01-05T10:00:00Z' }], {
      dtstamp,
    });
    expect(ics).toContain('DTSTART:09990105T100000Z');
    const farFuture = new Date('2027-01-05T10:00:00Z');
    farFuture.setUTCFullYear(10000);
    expect(() => generateIcs([{ uid: 'a', title: 'X', start: farFuture }], { dtstamp })).toThrow(
      RangeError,
    );
  });
});
