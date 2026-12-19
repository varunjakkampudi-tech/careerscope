import assert from 'node:assert/strict';
import test from 'node:test';
import {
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
