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
  for (const field of ['headline', 'email', 'links'])
    assert.ok(
      identityDiff.some((entry) => entry.field === field),
      `diff covers ${field}`,
    );
  assert.ok(
    identityDiff.some((entry) => entry.field === 'education[0]' && entry.kind === 'removed'),
    'diff covers education removal',
  );
});

test('diff is complete for education and project nested fields', () => {
  const changed: ResumeDocument = {
    ...document,
    education: [
      {
        ...document.education[0]!,
        location: 'Pune',
        startDate: '2017',
        endDate: '2021',
        details: 'Graduated with honours.',
      },
    ],
    projects: [
      {
        ...document.projects[0]!,
        link: 'https://example.test/budget-tracker',
        description: 'A shared household budgeting application.',
        bullets: ['Added recurring budgets', 'Built offline-first storage with TypeScript'],
      },
    ],
  };
  const fields = diffResumeDocuments(document, changed).map((entry) => entry.field);
  for (const field of [
    'education[0].location',
    'education[0].startDate',
    'education[0].endDate',
    'education[0].details',
    'projects[0].link',
    'projects[0].description',
    'projects[0].bullets',
  ])
    assert.ok(fields.includes(field), `diff covers ${field}`);

  // Adding a nested field (absent -> present) is a change too.
  const detailed = diffResumeDocuments(document, {
    ...document,
    education: [{ ...document.education[0]!, details: 'First class.' }],
  });
  assert.ok(
    detailed.some((entry) => entry.field === 'education[0].details' && entry.kind === 'changed'),
  );

  // Identity fields themselves diff field by field at the same position.
  const renamed = diffResumeDocuments(document, {
    ...document,
    education: [
      {
        ...document.education[0]!,
        qualification: 'B.E., Information Technology',
        institution: 'Example College of Technology',
      },
    ],
    projects: [{ ...document.projects[0]!, name: 'Household Budget Tracker' }],
  });
  for (const field of [
    'education[0].qualification',
    'education[0].institution',
    'projects[0].name',
  ])
    assert.ok(
      renamed.some((entry) => entry.field === field && entry.kind === 'changed'),
      `diff covers ${field}`,
    );
});

test('diff reports education and project reorders as reorders, not changes', () => {
  const twoEducation: ResumeDocument = {
    ...document,
    education: [
      document.education[0]!,
      {
        qualification: 'M.Tech, Computer Science',
        institution: 'Example University',
        location: 'Hyderabad',
        startDate: '2022',
        endDate: '2024',
        details: 'Thesis on accessible checkout flows.',
      },
    ],
    projects: [
      document.projects[0]!,
      {
        name: 'Study Planner',
        link: 'https://example.test/study-planner',
        description: 'A revision timetable.',
        bullets: ['Built spaced-repetition reminders', 'Added calendar export'],
      },
    ],
  };
  const reordered: ResumeDocument = {
    ...twoEducation,
    education: [...twoEducation.education].reverse(),
    projects: [...twoEducation.projects].reverse().map((project) => ({
      ...project,
      bullets: [...project.bullets].reverse(),
    })),
  };
  const diff = diffResumeDocuments(twoEducation, reordered);
  assert.ok(diff.some((entry) => entry.field === 'education' && entry.kind === 'reordered'));
  assert.ok(diff.some((entry) => entry.field === 'projects' && entry.kind === 'reordered'));
  assert.ok(diff.some((entry) => entry.field.endsWith('.bullets') && entry.kind === 'reordered'));
  assert.ok(
    diff.every((entry) => entry.kind === 'reordered'),
    `pure reorder diff: ${JSON.stringify(diff)}`,
  );

  // A nested change alongside a reorder is still reported as a change.
  const reorderedAndChanged: ResumeDocument = {
    ...reordered,
    education: reordered.education.map((entry, index) =>
      index === 0 ? { ...entry, details: 'Updated thesis note.' } : entry,
    ),
  };
  const mixed = diffResumeDocuments(twoEducation, reorderedAndChanged);
  assert.ok(mixed.some((entry) => entry.kind === 'reordered'));
  assert.ok(
    mixed.some((entry) => entry.field.endsWith('.details') && entry.kind === 'changed'),
    `mixed diff: ${JSON.stringify(mixed)}`,
  );
});

test('diff reports experience reorders as reorders, not role changes', () => {
  const twoRoles: ResumeDocument = {
    ...document,
    experience: [
      document.experience[0]!,
      {
        role: 'Software Engineer',
        organization: 'Example Studio',
        location: 'Pune',
        startDate: 'Jun 2019',
        endDate: 'Dec 2021',
        current: false,
        bullets: ['Built marketing pages', 'Added analytics events'],
      },
    ],
  };
  const reordered: ResumeDocument = {
    ...twoRoles,
    experience: [...twoRoles.experience].reverse().map((job) => ({
      ...job,
      bullets: [...job.bullets].reverse(),
    })),
  };
  const diff = diffResumeDocuments(twoRoles, reordered);
  assert.ok(diff.some((entry) => entry.field === 'experience' && entry.kind === 'reordered'));
  assert.ok(
    diff.every((entry) => entry.kind === 'reordered'),
    `pure reorder diff: ${JSON.stringify(diff)}`,
  );

  // A nested change alongside the reorder is still a per-field change.
  const mixed = diffResumeDocuments(twoRoles, {
    ...reordered,
    experience: reordered.experience.map((job, index) =>
      index === 0 ? { ...job, current: true, location: 'Remote' } : job,
    ),
  });
  assert.ok(mixed.some((entry) => entry.kind === 'reordered'));
  assert.ok(
    mixed.some((entry) => entry.field.endsWith('.current') && entry.kind === 'changed'),
    `mixed diff: ${JSON.stringify(mixed)}`,
  );
  assert.ok(mixed.some((entry) => entry.field.endsWith('.location') && entry.kind === 'changed'));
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

test('cover letter never invents current or most-recent employment', () => {
  const role = { role: 'Engineer' };
  // The headline is quoted neutrally, and the fixture's current role is the
  // only "currently" claim — it comes from the current flag, not the headline.
  const current = buildCoverLetter(document, role);
  assert.match(current.text, /My professional headline is Frontend Engineer\./);
  assert.equal(current.text.split('currently work as Frontend Engineer').length - 1, 1);
  assert.match(current.text, /I currently work as Frontend Engineer at Example Payments/);

  // Oldest-first list order with no current flag: the dated latest role is
  // the most recent one, not experience[0].
  const oldestFirst = buildCoverLetter(
    parseResumeDocument({
      fullName: 'Candidate Example',
      headline: 'Frontend Engineer',
      experience: [
        {
          role: 'Junior Engineer',
          organization: 'Example Studio',
          startDate: 'Jan 2019',
          endDate: 'Dec 2021',
          bullets: ['Built marketing pages'],
        },
        {
          role: 'Frontend Engineer',
          organization: 'Example Payments',
          startDate: 'Jan 2022',
          endDate: 'Jun 2024',
          bullets: ['Built React checkout flows'],
        },
      ],
    }),
    role,
  );
  assert.match(
    oldestFirst.text,
    /Most recently, I have worked as Frontend Engineer at Example Payments/,
  );
  assert.ok(!oldestFirst.text.includes('currently'));
  assert.ok(!oldestFirst.text.includes('Junior Engineer'));

  // Undated roles prove neither current nor most-recent: neutral wording,
  // and no claim about which role came last.
  const undated = buildCoverLetter(
    parseResumeDocument({
      fullName: 'Candidate Example',
      headline: 'Frontend Engineer',
      experience: [
        { role: 'Junior Engineer', organization: 'Example Studio', bullets: [] },
        { role: 'Frontend Engineer', organization: 'Example Payments', bullets: [] },
      ],
    }),
    role,
  );
  assert.match(undated.text, /My experience includes working as Junior Engineer at Example Studio/);
  assert.ok(!undated.text.includes('currently'));
  assert.ok(!undated.text.includes('Most recently'));
  assert.ok(!undated.text.includes('currently work as Frontend Engineer'));

  // A current flag on a later entry wins over list order and older dates.
  const currentLater = buildCoverLetter(
    parseResumeDocument({
      fullName: 'Candidate Example',
      experience: [
        {
          role: 'Junior Engineer',
          organization: 'Example Studio',
          startDate: '2019',
          endDate: '2021',
        },
        {
          role: 'Frontend Engineer',
          organization: 'Example Payments',
          startDate: '2022-01',
          current: true,
        },
      ],
    }),
    role,
  );
  assert.match(currentLater.text, /I currently work as Frontend Engineer at Example Payments/);
  assert.ok(!currentLater.text.includes('Most recently'));

  // One undated entry among dated ones blocks the most-recent claim: the
  // undated role could be the latest.
  const partlyDated = buildCoverLetter(
    parseResumeDocument({
      fullName: 'Candidate Example',
      experience: [
        {
          role: 'Frontend Engineer',
          organization: 'Example Payments',
          startDate: 'Jan 2022',
          endDate: 'Jun 2024',
        },
        { role: 'Consultant', organization: 'Example Studio' },
      ],
    }),
    role,
  );
  assert.ok(!partlyDated.text.includes('Most recently'));
  assert.ok(!partlyDated.text.includes('currently'));
  assert.match(
    partlyDated.text,
    /My experience includes working as Frontend Engineer at Example Payments/,
  );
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

test('PDF export wraps by glyph width and splits long unbroken words', () => {
  // A 221-character portfolio URL is one word: character-count wrapping left
  // it on a single line clipped off the page, and wide glyphs overflowed
  // the right margin well before the old 96-character limit.
  const wide = parseResumeDocument({
    fullName: 'Candidate Example',
    links: [{ label: 'Portfolio', url: `https://example.test/${'a'.repeat(200)}` }],
    summary: Array.from({ length: 40 }, () => 'WWWW').join(' '),
    experience: [
      {
        role: 'Engineer',
        organization: 'Example',
        bullets: [`Built ${'word '.repeat(60)}`],
      },
    ],
  });
  const text = Buffer.from(renderResumePdf(wide)).toString('latin1');
  const runLengths = [...text.matchAll(/<([0-9a-f]+)> Tj/g)].map((match) => match[1]!.length / 4);
  assert.ok(runLengths.length >= 10, `runs ${runLengths.length}`);
  assert.ok(
    Math.max(...runLengths) <= 90,
    `longest rendered run ${Math.max(...runLengths)} characters`,
  );
  assert.deepEqual(renderResumePdf(wide), renderResumePdf(wide));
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
  // An https prefix alone is not a pass: a credential-bearing or
  // whitespace-bearing link is never rendered as an anchor, so the ATS
  // check must warn on it too. An uppercase scheme is still https.
  for (const url of ['https://user:pass@example.test/work', 'https://example.test/a b']) {
    const check = analyzeResumeAts(
      parseResumeDocument({ fullName: 'Candidate Example', links: [{ label: 'P', url }] }),
    ).checks.find((entry) => entry.id === 'profile-links');
    assert.equal(check?.status, 'warn', url);
  }
  const upper = analyzeResumeAts(
    parseResumeDocument({
      fullName: 'Candidate Example',
      links: [{ label: 'P', url: 'HTTPS://example.test/work' }],
    }),
  ).checks.find((entry) => entry.id === 'profile-links');
  assert.equal(upper?.status, 'pass');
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

test('an empty optional date does not hide the other end of the range', () => {
  const text = renderResumeText(
    parseResumeDocument({
      fullName: 'Candidate Example',
      experience: [
        { role: 'Dev', organization: 'Example', startDate: '', endDate: '2024', bullets: [] },
        { role: 'Dev', organization: 'Example', startDate: '2022', endDate: '  ', bullets: [] },
      ],
      education: [
        {
          qualification: 'B.Tech',
          institution: 'Example College',
          startDate: '',
          endDate: '2020',
        },
      ],
    }),
  );
  assert.match(text, /Dev, Example \(2024\)/);
  assert.match(text, /Dev, Example \(2022\)/);
  assert.match(text, /B\.Tech, Example College \(2020\)/);
});

test('diff cannot be fooled by separator characters inside field text', () => {
  const before = parseResumeDocument({
    fullName: 'Candidate Example',
    skills: ['a\nb'],
    links: [{ label: 'a|b', url: 'https://example.test/c' }],
    projects: [{ name: 'P', bullets: ['x\ny'] }],
  });
  const after = parseResumeDocument({
    fullName: 'Candidate Example',
    skills: ['a', 'b'],
    links: [{ label: 'a', url: 'https://example.test/b|c' }],
    projects: [{ name: 'P', bullets: ['x', 'y'] }],
  });
  const fields = diffResumeDocuments(before, after).map((entry) => entry.field);
  assert.ok(fields.includes('skills'), JSON.stringify(fields));
  assert.ok(fields.includes('links'), JSON.stringify(fields));
  assert.ok(fields.includes('projects[0].bullets'), JSON.stringify(fields));
});

test('cover letter claims only proven relevance, recency and grammar', () => {
  const letter = buildCoverLetter(
    parseResumeDocument({
      fullName: 'Candidate Example',
      skills: ['React'],
      experience: [
        {
          role: 'Dev',
          organization: 'Example',
          startDate: 'Janitor 2022',
          endDate: 'Marathon 2024',
          bullets: ['I built the checkout API'],
        },
        {
          role: 'Junior Dev',
          organization: 'Earlier',
          startDate: 'Jan 2020',
          endDate: 'Jan 2021',
          bullets: [],
        },
      ],
    }),
    { role: 'Engineer', jobText: 'python python django' },
  );
  // No skill matches the job text, so none may be called relevant.
  assert.ok(!letter.text.includes('relevant skills'), letter.text);
  assert.match(letter.text, /My resume lists skills including React\./);
  // "Janitor"/"Marathon" are not months, so recency is unproven.
  assert.ok(!letter.text.includes('Most recently'), letter.text);
  // A first-person bullet is not prefixed with a second subject.
  assert.match(letter.text, /; I built the checkout API\./);
  assert.ok(!letter.text.includes('where I i built'), letter.text);

  const matched = buildCoverLetter(
    parseResumeDocument({ fullName: 'Candidate Example', skills: ['React', 'CSS'] }),
    { role: 'Engineer', jobText: 'react react typescript' },
  );
  assert.match(matched.text, /My relevant skills include React,/);
});

test('exported anchors refuse credentials, whitespace and hostless URLs', () => {
  const html = renderResumeHtml(
    parseResumeDocument({
      fullName: 'Candidate Example',
      links: [
        { label: 'Creds', url: 'https://user:pass@example.test/work' },
        { label: 'Tabbed', url: 'https://exa\tmple.test/work' },
        { label: 'Hostless', url: 'https://' },
        { label: 'Good', url: 'https://example.test/work' },
      ],
    }),
  );
  assert.ok(!html.includes('user:pass@'), html);
  assert.ok(!html.includes('href="https://exa\t'), html);
  assert.ok(!html.includes('href="https://"'), html);
  assert.match(html, /href="https:\/\/example\.test\/work"/);
});

test('LinkedIn checklist host-checks the profile link', () => {
  const statusFor = (url: string) =>
    linkedinProfileChecklist(
      parseResumeDocument({ fullName: 'Candidate Example', links: [{ label: 'In', url }] }),
    ).find((item) => item.id === 'profile-link')?.status;
  assert.equal(statusFor('https://www.linkedin.com/in/example'), 'done');
  assert.equal(statusFor('linkedin.com/in/example'), 'done');
  assert.equal(statusFor('https://linkedin.com.evil.example/in/example'), 'todo');
  assert.equal(statusFor('https://evil.example/linkedin.com/in/example'), 'todo');
  assert.equal(statusFor('https://notlinkedin.com/in/example'), 'todo');
  // A non-web scheme or a credential-bearing URL is not a recorded profile
  // link, even when its host is linkedin.com; backslash separators still
  // open as the https URL a browser would resolve.
  assert.equal(statusFor('javascript://linkedin.com/in/example'), 'todo');
  assert.equal(statusFor('ftp://linkedin.com/in/example'), 'todo');
  assert.equal(statusFor('https://user:pass@linkedin.com/in/example'), 'todo');
  assert.equal(statusFor('https:\\\\linkedin.com\\in\\example'), 'done');
});

test('variant relevance counts distinct keywords, not repetitions', () => {
  const variant = buildJobResumeVariant(
    parseResumeDocument({
      fullName: 'Candidate Example',
      experience: [
        {
          role: 'Dev',
          organization: 'Example',
          bullets: ['React react react react', 'Built React and TypeScript services'],
        },
      ],
    }),
    'react typescript',
  );
  assert.equal(variant.document.experience[0]?.bullets[0], 'Built React and TypeScript services');
});

test('exported contact line never mailto-ifies phone/location or leaks mailto credentials', () => {
  const doc = parseResumeDocument({
    fullName: 'Candidate Example',
    email: 'candidate@example.test',
    phone: 'call@me.example',
    location: 'home@office.example',
    links: [
      { label: 'Mail', url: 'mailto:user:secret@example.test' },
      { label: 'Bare', url: 'user:secret2@example.test' },
      { label: 'Normal', url: 'mailto:other@example.test' },
    ],
    projects: [{ name: 'P', link: 'mailto:user:secret@example.test' }],
  });
  for (const rendered of [renderResumeText(doc), renderResumeHtml(doc), renderPortfolioHtml(doc)]) {
    assert.ok(!rendered.includes('secret'), rendered);
    assert.ok(!rendered.includes('secret2'), rendered);
    assert.ok(!rendered.includes('href="mailto:call@me.example"'), rendered);
    assert.ok(!rendered.includes('href="mailto:home@office.example"'), rendered);
  }
  const html = renderResumeHtml(doc);
  assert.match(html, /href="mailto:candidate@example\.test"/);
  assert.ok(html.includes('call@me.example'));
  assert.ok(html.includes('home@office.example'));
  assert.ok(html.includes('mailto:other@example.test'));
});

test('a builder document with unstorable text is refused at parse time', () => {
  // Saved versions land in JSONB, which cannot hold a NUL or a lone
  // surrogate; accepting them here would fail the insert as a 500.
  assert.throws(() => parseResumeDocument({ fullName: 'Candidate\u0000Example' }));
  assert.throws(() => parseResumeDocument({ fullName: 'Candidate \uD800Example' }));
  assert.throws(() =>
    parseResumeDocument({
      fullName: 'Candidate Example',
      experience: [{ role: 'Dev', organization: 'Example', bullets: ['Built \uDC00things'] }],
    }),
  );
  // A well-formed astral character is storable and stays accepted.
  assert.equal(
    parseResumeDocument({ fullName: 'Candidate \u{1F600}' }).fullName,
    'Candidate \u{1F600}',
  );
});

test('protocol-relative and hostless credential spellings never print the password', () => {
  for (const url of [
    '//user:secret@example.test/work',
    '\\\\user:secret@example.test/work',
    '/\\user:secret@example.test/work',
    'user:secret@',
  ]) {
    const doc = parseResumeDocument({
      fullName: 'Candidate Example',
      links: [{ label: 'Profile', url }],
      projects: [{ name: 'Project', link: url }],
    });
    for (const rendered of [renderResumeText(doc), renderResumeHtml(doc), renderPortfolioHtml(doc)])
      assert.ok(!rendered.includes('secret'), `${url} leaked into: ${rendered}`);
  }
  // First-person pronouns are flagged in any case, not only capitalised.
  const lower = analyzeResumeAts(
    parseResumeDocument({
      fullName: 'Candidate Example',
      summary: 'i built my own tools and we shipped them to our users over several years.',
    }),
  ).checks.find((check) => check.id === 'first-person');
  assert.equal(lower?.status, 'warn');
});
