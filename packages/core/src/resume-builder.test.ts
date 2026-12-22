import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RESUME_TEMPLATES,
  analyzeResumeAts,
  buildCoverLetter,
  buildJobResumeVariant,
  compareResumeKeywords,
  diffResumeDocuments,
  extractJobKeywords,
  parseResumeDocument,
  renderResumeHtml,
  renderPortfolioHtml,
  linkedinProfileChecklist,
  renderResumePdf,
  renderResumeText,
  type ResumeDocument,
} from './resume-builder.js';

const document: ResumeDocument = parseResumeDocument({
  fullName: 'Candidate Example',
  headline: 'Frontend Engineer',
  email: 'candidate@example.test',
  phone: '+91 90000 00000',
  location: 'Hyderabad, India',
  links: [{ label: 'Portfolio', url: 'https://example.test/work' }],
  summary:
    'Frontend engineer who builds accessible React applications for payment and ' +
    'checkout products, with a focus on measurable performance improvements.',
  skills: ['CSS', 'React', 'TypeScript', 'Node.js', 'Testing', 'Accessibility'],
  experience: [
    {
      role: 'Frontend Engineer',
      organization: 'Example Payments',
      location: 'Hyderabad',
      startDate: 'Jan 2022',
      current: true,
      bullets: [
        'Maintained internal dashboards for support teams',
        'Built React checkout flows used by 40000 customers',
        'Cut page load time by 35 percent with code splitting',
      ],
    },
  ],
  education: [
    {
      qualification: 'B.Tech, Information Technology',
      institution: 'Example Institute of Technology',
      startDate: '2018',
      endDate: '2022',
    },
  ],
  projects: [
    {
      name: 'Budget Tracker',
      description: 'A personal budgeting web application.',
      bullets: ['Built offline-first storage with TypeScript'],
    },
  ],
});

const jobText =
  'We need a React and TypeScript engineer with GraphQL and Kubernetes experience. ' +
  'React, TypeScript and testing are essential; React and GraphQL are a plus.';

test('template catalogue has five single-column templates', () => {
  assert.deepEqual(
    RESUME_TEMPLATES.map((template) => template.id),
    ['classic', 'modern', 'compact', 'minimal', 'executive'],
  );
  for (const template of RESUME_TEMPLATES) {
    assert.ok(template.name.length > 0);
    assert.ok(template.description.length > 0);
  }
});

test('document schema applies defaults and rejects unknown or oversized fields', () => {
  const minimal = parseResumeDocument({ fullName: 'Candidate Example' });
  assert.equal(minimal.summary, '');
  assert.deepEqual(minimal.skills, []);
  assert.deepEqual(minimal.experience, []);
  assert.throws(() => parseResumeDocument({ fullName: 'X', nickname: 'Y' }));
  assert.throws(() => parseResumeDocument({ fullName: '' }));
  assert.throws(() => parseResumeDocument({ fullName: 'X', email: 'not-an-email' }));
  assert.throws(() =>
    parseResumeDocument({ fullName: 'X', skills: Array.from({ length: 61 }, () => 'Skill') }),
  );
  assert.throws(() =>
    parseResumeDocument({
      fullName: 'X',
      experience: [{ role: 'Engineer', organization: 'Example', salary: 'hidden' }],
    }),
  );
});

test('plain text rendering contains every section in order', () => {
  const text = renderResumeText(document);
  assert.ok(text.startsWith('Candidate Example\nFrontend Engineer\n'));
  const order = ['SUMMARY', 'SKILLS', 'EXPERIENCE', 'PROJECTS', 'EDUCATION'].map((heading) =>
    text.indexOf(heading),
  );
  assert.ok(order.every((index) => index >= 0));
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  assert.match(text, /Jan 2022 – Present/);
  assert.match(text, /- Built React checkout flows/);
});

test('HTML rendering escapes candidate input and drops unsafe links', () => {
  const hostile = parseResumeDocument({
    fullName: '<script>alert(1)</script>',
    summary: 'Quotes "and" <tags> & ampersands',
    links: [{ label: 'Click', url: 'javascript:alert(1)' }],
    skills: ['<b>React</b>'],
  });
  for (const template of RESUME_TEMPLATES) {
    const html = renderResumeHtml(hostile, template.id);
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(html.includes('&quot;and&quot; &lt;tags&gt; &amp; ampersands'));
    assert.ok(!html.includes('href="javascript:'));
    assert.ok(!html.includes('<b>React</b>'));
  }
  const html = renderResumeHtml(document, 'modern');
  assert.match(html, /href="mailto:candidate@example\.test"/);
  assert.match(html, /href="https:\/\/example\.test\/work"/);
  assert.match(html, /<h2>Experience<\/h2>/);
});

test('ATS analysis scores a complete resume above an empty one', () => {
  const complete = analyzeResumeAts(document);
  assert.ok(complete.score >= 80, `score ${complete.score}`);
  assert.deepEqual(complete.sectionsMissing, []);
  assert.equal(complete.bulletCount, 4);
  assert.ok(complete.checks.every((check) => check.detail.length > 0));

  const empty = analyzeResumeAts(parseResumeDocument({ fullName: 'Candidate Example' }));
  assert.ok(empty.score < 40, `score ${empty.score}`);
  assert.deepEqual(empty.sectionsMissing, [
    'Summary',
    'Skills',
    'Experience',
    'Projects',
    'Education',
  ]);
  const byId = new Map(empty.checks.map((check) => [check.id, check.status]));
  assert.equal(byId.get('contact-email'), 'fail');
  assert.equal(byId.get('experience'), 'fail');
  assert.equal(byId.get('length'), 'fail');
});

test('keyword extraction is deterministic and drops stopwords', () => {
  const keywords = extractJobKeywords(jobText);
  assert.equal(keywords[0], 'react');
  assert.ok(keywords.includes('typescript'));
  assert.ok(keywords.includes('graphql'));
  assert.ok(!keywords.includes('experience'));
  assert.ok(!keywords.includes('the'));
  assert.deepEqual(extractJobKeywords(jobText), keywords);
});

test('keyword comparison reports matched and missing without inventing', () => {
  const comparison = compareResumeKeywords(document, jobText);
  assert.ok(comparison.matched.includes('react'));
  assert.ok(comparison.matched.includes('typescript'));
  assert.ok(comparison.missing.includes('graphql'));
  assert.ok(comparison.missing.includes('kubernetes'));
  assert.equal(comparison.matched.length + comparison.missing.length, comparison.totalKeywords);
  assert.ok(comparison.coveragePercent > 0 && comparison.coveragePercent < 100);
  assert.deepEqual(compareResumeKeywords(document, ''), {
    matched: [],
    missing: [],
    totalKeywords: 0,
    distinctKeywords: 0,
    omittedKeywords: 0,
    truncated: false,
    coveragePercent: 0,
  });
});

test('variant only reorders existing facts and highlights matching skills', () => {
  const variant = buildJobResumeVariant(document, jobText);
  // Matching existing skills lead; nothing is added or removed.
  assert.deepEqual([...variant.document.skills].sort(), [...document.skills].sort());
  assert.ok(variant.highlightedSkills.includes('React'));
  assert.ok(variant.highlightedSkills.includes('TypeScript'));
  assert.ok(!variant.highlightedSkills.includes('GraphQL'));
  assert.equal(variant.document.skills[0], 'React');
  // The most relevant bullet moves first within the role.
  assert.match(variant.document.experience[0]!.bullets[0]!, /React checkout/);
  assert.deepEqual(
    [...variant.document.experience[0]!.bullets].sort(),
    [...document.experience[0]!.bullets].sort(),
  );
  // Summary and identity are untouched, and the diff is reorder-only.
  assert.equal(variant.document.summary, document.summary);
  assert.equal(variant.document.fullName, document.fullName);
  assert.ok(variant.diff.length > 0);
  assert.ok(variant.diff.every((entry) => entry.kind === 'reordered'));
});

test('diff reports changes, additions and removals', () => {
  assert.deepEqual(diffResumeDocuments(document, document), []);
  const changed: ResumeDocument = {
    ...document,
    summary: 'A different summary.',
    experience: [],
  };
  const diff = diffResumeDocuments(document, changed);
  assert.ok(diff.some((entry) => entry.field === 'summary' && entry.kind === 'changed'));
  assert.ok(diff.some((entry) => entry.kind === 'removed'));
  const grown = diffResumeDocuments(changed, document);
  assert.ok(grown.some((entry) => entry.kind === 'added'));
  // Identity, contact, links and education are covered too (10.09).
  const identity: ResumeDocument = {
    ...document,
    headline: 'Staff Engineer',
    email: 'other@example.test',
    links: [{ label: 'Site', url: 'https://example.test/other' }],
    education: [],
  };
  const identityDiff = diffResumeDocuments(document, identity);
  for (const field of ['headline', 'email', 'links', 'education'])
    assert.ok(
      identityDiff.some((entry) => entry.field === field),
      `diff covers ${field}`,
    );
});

test('cover letter quotes only document facts and omits absent ones', () => {
  const letter = buildCoverLetter(document, {
    role: 'Senior Frontend Engineer',
    organization: 'Example Health',
    jobText,
  });
  assert.match(letter.text, /Senior Frontend Engineer role at Example Health/);
  assert.match(letter.text, /React/);
  assert.match(letter.text, /Frontend Engineer at Example Payments/);
  assert.match(letter.text, /Budget Tracker/);
  assert.match(letter.text, /B\.Tech, Information Technology/);
  assert.ok(!letter.text.includes('GraphQL'));
  assert.ok(!letter.text.includes('Kubernetes'));
  assert.ok(letter.usedFacts.length >= 4);

  const bare = buildCoverLetter(parseResumeDocument({ fullName: 'Candidate Example' }), {
    role: 'Engineer',
  });
  assert.match(bare.text, /applying for the Engineer role/);
  assert.ok(!bare.text.includes('skills include'));
  assert.ok(!bare.text.includes('Most recently'));
  assert.deepEqual(bare.usedFacts, []);
});

test('PDF export is a valid deterministic multi-object document', () => {
  const pdf = renderResumePdf(document, 'modern');
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.match(text, /\/Type \/Catalog/);
  // Composite embedded-font export: Type0/CIDFontType2 with ToUnicode.
  assert.match(text, /\/Subtype \/Type0/);
  assert.match(text, /\/Subtype \/CIDFontType2/);
  assert.match(text, /\/FontFile2 /);
  assert.match(text, /beginbfchar/);
  assert.ok(pdfToUnicodeCodePoints(text).has('C'.codePointAt(0)!));
  // startxref must point at the xref table.
  const startxref = Number(/startxref\n(\d+)\n/.exec(text)![1]);
  assert.equal(text.slice(startxref, startxref + 4), 'xref');
  // Every xref offset must point at its object header.
  const offsets = [...text.matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
  assert.ok(offsets.length >= 6);
  offsets.forEach((offset, index) => {
    assert.ok(
      text.startsWith(`${index + 1} 0 obj`, offset),
      `object ${index + 1} offset ${offset}`,
    );
  });
  // Deterministic: identical input, identical bytes.
  assert.deepEqual(renderResumePdf(document, 'modern'), pdf);
});

test('PDF export paginates long resumes', () => {
  const long = parseResumeDocument({
    fullName: 'Candidate (Example) \\ Test',
    experience: Array.from({ length: 12 }, (_, index) => ({
      role: `Engineer ${index}`,
      organization: 'Example Organisation',
      bullets: Array.from(
        { length: 8 },
        (__, bullet) => `Delivered feature ${bullet} for the platform team in production`,
      ),
    })),
  });
  const text = Buffer.from(renderResumePdf(long)).toString('latin1');
  // Parentheses/backslash are ordinary glyphs in the hex-encoded runs.
  const codePoints = pdfToUnicodeCodePoints(text);
  for (const character of 'Candidate (Example) \\ Test')
    assert.ok(codePoints.has(character.codePointAt(0)!), character);
  const count = Number(/\/Count (\d+)/.exec(text)![1]);
  assert.ok(count >= 2, `pages ${count}`);
});

/** Code points named by every ToUnicode bfchar entry in the PDF. */
function pdfToUnicodeCodePoints(pdfLatin1: string): Set<number> {
  const codePoints = new Set<number>();
  for (const match of pdfLatin1.matchAll(/<([0-9a-f]{4})> <([0-9a-f]+)>/g)) {
    const units = match[2]!.match(/.{4}/g)!.map((unit) => parseInt(unit, 16));
    codePoints.add(String.fromCharCode(...units).codePointAt(0)!);
  }
  return codePoints;
}

test('PDF export preserves Telugu and Hindi text with embedded fonts', () => {
  const indic = parseResumeDocument({
    fullName: 'అభ్యర్థి उदाहरण',
    headline: 'సాఫ్ట్‌వేర్ ఇంజనీర్ · सॉफ़्टवेयर इंजीनियर',
    summary: 'హైదరాబాద్‌లో పని చేస్తున్నాను। मैं हैदराबाद में काम करता हूँ। ₹7,10,000',
  });
  const pdf = renderResumePdf(indic);
  const text = Buffer.from(pdf).toString('latin1');
  assert.match(text, /\/BaseFont \/NotoSansTelugu/);
  assert.match(text, /\/BaseFont \/NotoSansDevanagari/);
  const codePoints = pdfToUnicodeCodePoints(text);
  for (const character of 'అభ్యర్థి उदाहरण సాఫ్ట్‌వేర్ सॉफ़्टवेयर ₹')
    assert.ok(codePoints.has(character.codePointAt(0)!), character);
  assert.deepEqual(renderResumePdf(indic), pdf);
});

test('PDF export keeps unsupported characters in ToUnicode instead of corrupting them', () => {
  const emoji = parseResumeDocument({ fullName: 'Candidate 🚀 Example' });
  const text = Buffer.from(renderResumePdf(emoji)).toString('latin1');
  assert.ok(pdfToUnicodeCodePoints(text).has(0x1f680));
});

test('deeper ATS checks flag duplicates, pronouns and mixed dates', () => {
  const messy = parseResumeDocument({
    fullName: 'Candidate Example',
    email: 'candidate@example.test',
    skills: ['React', 'react', 'CSS'],
    summary: 'I built my own tools and we shipped them.',
    experience: [
      {
        role: 'Engineer',
        organization: 'Example',
        startDate: 'Jan 2022',
        endDate: '2023-05',
        bullets: ['Responsible for dashboards', 'Helped with releases'],
      },
    ],
  });
  const byId = new Map(analyzeResumeAts(messy).checks.map((check) => [check.id, check.status]));
  assert.equal(byId.get('duplicate-skills'), 'warn');
  assert.equal(byId.get('first-person'), 'warn');
  assert.equal(byId.get('date-format'), 'warn');
  assert.equal(byId.get('action-verbs'), 'warn');
  assert.equal(byId.get('headline'), 'warn');
  const clean = new Map(analyzeResumeAts(document).checks.map((check) => [check.id, check.status]));
  assert.equal(clean.get('duplicate-skills'), 'pass');
  assert.equal(clean.get('profile-links'), 'pass');
  assert.equal(clean.get('headline'), 'pass');
});

test('portfolio export is a standalone escaped page with no scripts', () => {
  const html = renderPortfolioHtml(document);
  assert.match(html, /<title>Candidate Example — Frontend Engineer<\/title>/);
  assert.match(html, /property="og:title"/);
  assert.match(html, /<h2>Projects<\/h2>/);
  assert.match(html, /Budget Tracker/);
  assert.ok(!html.includes('<script'));
  const hostile = renderPortfolioHtml(
    parseResumeDocument({
      fullName: '<script>alert(1)</script>',
      links: [{ label: 'Click', url: 'javascript:alert(1)' }],
      projects: [{ name: '<b>X</b>', link: 'javascript:alert(2)' }],
    }),
  );
  assert.ok(!hostile.includes('<script>alert(1)</script>'));
  assert.ok(!hostile.includes('href="javascript:'));
  assert.ok(hostile.includes('&lt;b&gt;X&lt;/b&gt;'));
});

test('LinkedIn checklist derives only from the document', () => {
  const items = linkedinProfileChecklist(document);
  assert.equal(items.length, 10);
  const byId = new Map(items.map((item) => [item.id, item.status]));
  assert.equal(byId.get('skills'), 'done');
  assert.equal(byId.get('projects'), 'done');
  assert.equal(byId.get('profile-link'), 'todo');
  const empty = linkedinProfileChecklist(parseResumeDocument({ fullName: 'Candidate Example' }));
  assert.ok(empty.every((item) => item.status === 'todo'));
  assert.ok(empty.every((item) => item.detail.length > 0));
});

test('keyword comparison discloses keywords omitted by the comparison bound', () => {
  // 80 distinct non-stopword keywords: only the ranked top 60 are compared,
  // and the other 20 must be reported, not silently dropped from coverage.
  const jobText = Array.from({ length: 80 }, (_, index) => `keyword${index}`).join(' ');
  const comparison = compareResumeKeywords(document, jobText);
  assert.equal(comparison.totalKeywords, 60);
  assert.equal(comparison.distinctKeywords, 80);
  assert.equal(comparison.omittedKeywords, 20);
  assert.equal(comparison.truncated, true);
  assert.equal(comparison.matched.length + comparison.missing.length, 60);
});
