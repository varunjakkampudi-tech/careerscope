import assert from 'node:assert/strict';
import test from 'node:test';
import {
  builderAnalysisInputKey,
  builderBulletRewriteInputKey,
  builderCoverLetterInputKey,
  builderLinkedinChecklistInputKey,
  builderPreviewInputKey,
  builderVariantInputKey,
  currentBuilderResult,
  documentToEditorState,
  editorStateToDocument,
  emptyBuilderEditorState,
} from './resume-builder-document.js';

test('editor fields become a structured document', () => {
  const document = editorStateToDocument({
    ...emptyBuilderEditorState,
    fullName: ' Candidate Example ',
    headline: 'Frontend Engineer',
    email: 'candidate@example.test',
    skills: 'React, TypeScript,, CSS ',
    experience:
      'Frontend Engineer | Example Payments | Jan 2022 - Present\n' +
      '- Built React checkout flows\n- Cut load time by 35 percent\n\n' +
      'Intern | Example Studio | 2021 - 2022\n- Shipped marketing pages',
    education: 'B.Tech, IT | Example Institute | 2018 - 2022',
    projects: 'Budget Tracker\nA budgeting app.\n- Offline-first storage',
  });
  assert.equal(document.fullName, 'Candidate Example');
  assert.deepEqual(document.skills, ['React', 'TypeScript', 'CSS']);
  assert.equal(document.experience.length, 2);
  assert.equal(document.experience[0]?.current, true);
  assert.equal(document.experience[0]?.startDate, 'Jan 2022');
  assert.deepEqual(document.experience[0]?.bullets, [
    'Built React checkout flows',
    'Cut load time by 35 percent',
  ]);
  assert.equal(document.experience[1]?.endDate, '2022');
  assert.equal(document.education[0]?.institution, 'Example Institute');
  assert.equal(document.projects[0]?.description, 'A budgeting app.');
  assert.deepEqual(document.projects[0]?.bullets, ['Offline-first storage']);
});

test('incomplete experience and education lines are skipped, not invented', () => {
  const document = editorStateToDocument({
    ...emptyBuilderEditorState,
    fullName: 'Candidate Example',
    experience: 'Just a role with no organization\n- A bullet',
    education: 'Only a qualification',
  });
  assert.deepEqual(document.experience, []);
  assert.deepEqual(document.education, []);
});

test('document round-trips through the editor state', () => {
  const original = editorStateToDocument({
    ...emptyBuilderEditorState,
    fullName: 'Candidate Example',
    headline: 'Frontend Engineer',
    summary: 'Builds accessible React applications.',
    skills: 'React, TypeScript',
    experience: 'Frontend Engineer | Example Payments | Jan 2022 - Present\n- Built flows',
    education: 'B.Tech, IT | Example Institute | 2018 - 2022',
    projects: 'Budget Tracker\nA budgeting app.\n- Offline-first storage',
  });
  assert.deepEqual(editorStateToDocument(documentToEditorState(original)), original);
});

const builderDocument = () =>
  editorStateToDocument({
    ...emptyBuilderEditorState,
    fullName: 'Candidate Example',
    skills: 'React, TypeScript',
    summary: 'Builds accessible React applications.',
  });

test('ATS analysis is current only for the document and job text it analysed', () => {
  const document = builderDocument();
  const inputKey = builderAnalysisInputKey(document, 'React engineer role');
  const stored = { inputKey, result: { score: 82 } };

  assert.deepEqual(currentBuilderResult(stored, inputKey), { score: 82 });
  // Editing the resume or the job text invalidates the previous analysis.
  assert.equal(
    currentBuilderResult(
      stored,
      builderAnalysisInputKey({ ...document, skills: ['React', 'Vue'] }, 'React engineer role'),
    ),
    null,
  );
  assert.equal(
    currentBuilderResult(stored, builderAnalysisInputKey(document, 'Vue engineer role')),
    null,
  );
  assert.equal(currentBuilderResult(stored, builderAnalysisInputKey(document, '')), null);
  // Surrounding whitespace is trimmed before the request, so it changes
  // neither the request nor the key; the analysis stays valid.
  assert.equal(builderAnalysisInputKey(document, '  React engineer role\n'), inputKey);
  assert.equal(builderAnalysisInputKey(document, '   '), builderAnalysisInputKey(document, ''));
  assert.equal(currentBuilderResult(null, inputKey), null);
});

test('cover letter is current only for the document, role, organization and job text used', () => {
  const document = builderDocument();
  const inputs = {
    role: 'Frontend Engineer',
    organization: 'Example Payments',
    jobText: 'React engineer role',
  };
  const inputKey = builderCoverLetterInputKey(document, inputs);
  const stored = { inputKey, result: { text: 'Dear hiring team…' } };

  assert.deepEqual(currentBuilderResult(stored, inputKey), { text: 'Dear hiring team…' });
  for (const changed of [
    { ...inputs, role: 'Backend Engineer' },
    { ...inputs, organization: 'Example Studio' },
    { ...inputs, organization: '' },
    { ...inputs, jobText: 'Vue engineer role' },
    { ...inputs, jobText: '' },
  ]) {
    assert.equal(currentBuilderResult(stored, builderCoverLetterInputKey(document, changed)), null);
  }
  assert.equal(
    currentBuilderResult(
      stored,
      builderCoverLetterInputKey({ ...document, summary: 'Changed summary.' }, inputs),
    ),
    null,
  );
  // Trimmed before the request, so surrounding whitespace keeps it current.
  assert.equal(
    builderCoverLetterInputKey(document, {
      role: ' Frontend Engineer ',
      organization: 'Example Payments\n',
      jobText: '  React engineer role',
    }),
    inputKey,
  );
});

test('job variant is current only for the document, job text and template used', () => {
  const document = builderDocument();
  const inputKey = builderVariantInputKey(document, 'React engineer role', 'classic');
  const stored = { inputKey, result: { highlightedSkills: ['React'] } };

  assert.deepEqual(currentBuilderResult(stored, inputKey), { highlightedSkills: ['React'] });
  // Changing the job text or template after building a variant must not
  // keep showing that variant (or its Apply/PDF actions) as current.
  assert.equal(
    currentBuilderResult(stored, builderVariantInputKey(document, 'Vue engineer role', 'classic')),
    null,
  );
  assert.equal(currentBuilderResult(stored, builderVariantInputKey(document, '', 'classic')), null);
  assert.equal(
    currentBuilderResult(stored, builderVariantInputKey(document, 'React engineer role', 'modern')),
    null,
  );
  assert.equal(
    currentBuilderResult(
      stored,
      builderVariantInputKey(
        { ...document, skills: ['React', 'Vue'] },
        'React engineer role',
        'classic',
      ),
    ),
    null,
  );
  // Trimmed by the request and the API schema, so surrounding whitespace
  // keeps the variant current.
  assert.equal(builderVariantInputKey(document, '  React engineer role\n', 'classic'), inputKey);
});

test('LinkedIn checklist is current only for the document it checked', () => {
  const document = builderDocument();
  const inputKey = builderLinkedinChecklistInputKey(document);
  const stored = { inputKey, result: { doneCount: 3, total: 5 } };

  assert.deepEqual(currentBuilderResult(stored, inputKey), { doneCount: 3, total: 5 });
  assert.equal(
    currentBuilderResult(
      stored,
      builderLinkedinChecklistInputKey({ ...document, headline: 'Backend Engineer' }),
    ),
    null,
  );
  assert.equal(
    currentBuilderResult(
      stored,
      builderLinkedinChecklistInputKey({
        ...document,
        links: [{ label: 'LinkedIn', url: 'https://example.test/in/candidate' }],
      }),
    ),
    null,
  );
});

test('bullet suggestion is current only for the bullet it reworded', () => {
  const inputKey = builderBulletRewriteInputKey('Built React checkout flows');
  const stored = { inputKey, result: { suggestion: 'Built accessible React checkout flows.' } };

  assert.deepEqual(currentBuilderResult(stored, inputKey), {
    suggestion: 'Built accessible React checkout flows.',
  });
  // Editing the bullet while a request is in flight: the arriving result is
  // keyed to the submitted bullet and must not render for the edited one.
  assert.equal(
    currentBuilderResult(stored, builderBulletRewriteInputKey('Cut load time by 35 percent')),
    null,
  );
  assert.equal(currentBuilderResult(stored, builderBulletRewriteInputKey('')), null);
  assert.equal(builderBulletRewriteInputKey('  Built React checkout flows\n'), inputKey);
});

test('preview key changes with the document and the template', () => {
  const document = builderDocument();
  const inputKey = builderPreviewInputKey(document, 'classic');

  assert.equal(builderPreviewInputKey(document, 'classic'), inputKey);
  assert.notEqual(builderPreviewInputKey(document, 'modern'), inputKey);
  assert.notEqual(
    builderPreviewInputKey({ ...document, summary: 'Changed summary.' }, 'classic'),
    inputKey,
  );
});
