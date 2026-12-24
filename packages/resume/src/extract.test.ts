import { describe, expect, it } from 'vitest';
import { detectFormat, extractText, ResumeParseError, tidy } from './extract.js';
import { splitSections, headerBlock } from './sections.js';

function bytes(...values: number[]): Uint8Array {
  return Uint8Array.from(values);
}

describe('detectFormat', () => {
  it('identifies a PDF by its magic bytes, not its name or MIME type', () => {
    expect(detectFormat(bytes(0x25, 0x50, 0x44, 0x46, 0x2d))).toBe('pdf');
  });

  it('identifies a DOCX by the zip header it is built on', () => {
    expect(detectFormat(bytes(0x50, 0x4b, 0x03, 0x04, 0x14))).toBe('docx');
  });

  it('rejects anything else, including a truncated file', () => {
    expect(detectFormat(bytes(0x89, 0x50, 0x4e, 0x47))).toBeNull(); // PNG
    expect(detectFormat(bytes(0x25))).toBeNull();
    expect(detectFormat(new Uint8Array())).toBeNull();
  });
});

describe('extractText', () => {
  it('refuses a file that is neither PDF nor DOCX', async () => {
    await expect(extractText(bytes(1, 2, 3, 4))).rejects.toMatchObject({
      name: 'ResumeParseError',
      code: 'unsupported_format',
    });
  });

  it('reports a corrupt PDF as an extraction failure rather than crashing', async () => {
    const header = bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a);
    await expect(extractText(header)).rejects.toBeInstanceOf(ResumeParseError);
  });

  it('rejects a truncated PDF whose objects and cross-reference are cut off', async () => {
    const truncated = new TextEncoder().encode(
      '%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pa',
    );
    await expect(extractText(truncated)).rejects.toMatchObject({
      name: 'ResumeParseError',
      code: 'extraction_failed',
    });
  });

  it('rejects wrong-magic content even when a format is declared for it', async () => {
    const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4);
    await expect(extractText(png, 'pdf')).rejects.toBeInstanceOf(ResumeParseError);
    await expect(extractText(png, 'docx')).rejects.toBeInstanceOf(ResumeParseError);
    // A PDF signature over a zip body, and the reverse, must not parse either.
    const pdfOverZip = bytes(0x25, 0x50, 0x44, 0x46, 0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0);
    await expect(extractText(pdfOverZip)).rejects.toBeInstanceOf(ResumeParseError);
    const zipOverPdf = bytes(0x50, 0x4b, 0x03, 0x04, 0x25, 0x50, 0x44, 0x46, 0, 0, 0, 0);
    await expect(extractText(zipOverPdf)).rejects.toBeInstanceOf(ResumeParseError);
  });

  it('rejects a truncated DOCX archive and an empty file', async () => {
    const truncatedZip = bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x08, 0x00);
    await expect(extractText(truncatedZip)).rejects.toMatchObject({
      name: 'ResumeParseError',
      code: 'extraction_failed',
    });
    await expect(extractText(new Uint8Array())).rejects.toMatchObject({
      code: 'unsupported_format',
    });
    await expect(extractText(bytes(0x25, 0x50, 0x44))).rejects.toMatchObject({
      code: 'unsupported_format',
    });
  });
});

describe('splitSections', () => {
  const text = `Candidate Example
candidate@example.invalid

PROFESSIONAL EXPERIENCE
Example Systems — Senior Engineer
- Shipped things

TECHNICAL SKILLS
React, Node.js

EDUCATION
B.Tech, 2019`;

  it('routes each block to its section', () => {
    const sections = splitSections(text);
    expect(sections.experience).toContain('Example Systems');
    expect(sections.skills).toContain('React');
    expect(sections.education).toContain('B.Tech');
  });

  it('keeps the pre-heading block so contact parsing can find it', () => {
    expect(splitSections(text).other).toContain('candidate@example.invalid');
  });

  it('does not start a section on a sentence that merely mentions one', () => {
    const prose = 'SUMMARY\nI have experience across the stack.\nAlso strong skills in testing.';
    const sections = splitSections(prose);
    expect(sections.summary).toContain('experience across the stack');
    expect(sections.experience).toBe('');
  });

  it('accepts a decorated heading', () => {
    expect(splitSections('WORK EXPERIENCE:\nExample Systems').experience).toBe('Example Systems');
    expect(splitSections('• Technical Skills •\nGo').skills).toBe('Go');
  });
});

describe('headerBlock', () => {
  it('is limited to the top of the document', () => {
    const lines = Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n');
    expect(headerBlock(lines)).toContain('line 14');
    expect(headerBlock(lines)).not.toContain('line 15');
  });
});

describe('tidy', () => {
  it('replaces unstorable characters from a PDF text layer with spaces', () => {
    // A NUL or lone surrogate cannot be stored in the parsed-result JSONB;
    // leaving one in would fail settlement and retry the parse forever.
    expect(tidy('Senior\u0000Engineer \uD800React \uDC00Node')).toBe('Senior Engineer React Node');
    expect(tidy('Candidate \u{1F600} Engineer')).toBe('Candidate \u{1F600} Engineer');
  });
});
