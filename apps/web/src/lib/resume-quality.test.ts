import assert from 'node:assert/strict';
import test from 'node:test';
import { derivedResumeSchema } from '@careerscope/shared';
import { assessResumeQuality } from './resume-quality.js';

const emptyDerived = derivedResumeSchema.parse({
  techStack: [],
  recentSkills: [],
  titles: [],
  yearsOfExperience: null,
  education: [],
  educationClaims: [],
  experienceClaims: [],
  extractionEvidence: [],
});

test('resume quality report labels parser omissions without assigning a quality score', () => {
  const report = assessResumeQuality('  extracted text  ', emptyDerived);

  assert.equal(report.extractedCharacters, 14);
  assert.deepEqual(
    report.checks.map(({ section, detected }) => [section, detected]),
    [
      ['contact', false],
      ['skills', false],
      ['experience', false],
      ['education', false],
    ],
  );
  assert.equal('score' in report, false);
});

test('resume quality report recognizes parser evidence for each section', () => {
  const derived = derivedResumeSchema.parse({
    ...emptyDerived,
    techStack: ['TypeScript'],
    titles: ['Software Engineer'],
    yearsOfExperience: 0,
    education: ['BSc Computer Science'],
  });
  const report = assessResumeQuality('Resume text', derived);

  assert.equal(report.extractedCharacters, 11);
  assert.deepEqual(
    report.checks.map(({ detected }) => detected),
    [false, true, true, true],
  );
  assert.equal(report.sectionsDetected, 3);
  assert.equal(report.sectionsChecked, 4);
});

test('resume quality report treats claims as detections even when normalized lists are empty', () => {
  const derived = derivedResumeSchema.parse({
    ...emptyDerived,
    educationClaims: [
      {
        normalizedText: 'BSc Computer Science',
        sourceText: 'Bachelor of Science in Computer Science',
        sourceSection: 'education',
        extractionConfidence: 'unverified',
        credentialStatus: 'unverified',
      },
    ],
    experienceClaims: [
      {
        normalizedText: 'Software Engineer at Example Co',
        sourceText: 'Software Engineer at Example Co 2020 - 2023',
        sourceSection: 'experience',
        extractionConfidence: 'unverified',
        claimStatus: 'unverified',
        startDate: Date.UTC(2020, 0, 1),
        endDate: Date.UTC(2023, 0, 1),
      },
    ],
  });

  const report = assessResumeQuality('Experience and education', derived);
  assert.deepEqual(
    report.checks.map(({ detected }) => detected),
    [false, false, true, true],
  );
  assert.equal(report.experienceClaims, 1);
  assert.equal(report.educationClaims, 1);
  assert.equal(report.educationClaimsWithYear, 0);
});

test('resume quality counts visible characters in multilingual text', () => {
  // Telugu letter plus vowel sign, a decomposed accent, and a joined emoji.
  const text = '  \u0c28\u0c40 e\u0301 \u{1f469}\u200d\u{1f680}  ';
  assert.equal(assessResumeQuality(text, emptyDerived).extractedCharacters, 5);
  assert.equal(assessResumeQuality('  ', emptyDerived).extractedCharacters, 0);
});

test('resume quality report counts contact channels and dated education claims', () => {
  const derived = derivedResumeSchema.parse({
    ...emptyDerived,
    email: 'synthetic@example.test',
    linkedin: 'https://example.test/in/synthetic',
    educationClaims: [
      {
        normalizedText: 'BSc Computer Science',
        sourceText: 'Bachelor of Science in Computer Science 2019',
        sourceSection: 'education',
        extractionConfidence: 'probable',
        credentialStatus: 'unverified',
        endYear: 2019,
      },
      {
        normalizedText: 'MSc Computer Science',
        sourceText: 'Master of Science in Computer Science',
        sourceSection: 'education',
        extractionConfidence: 'unverified',
        credentialStatus: 'unverified',
      },
    ],
  });
  const report = assessResumeQuality('Resume text', derived);
  assert.deepEqual(report.contact, { email: true, phone: false, profileLink: true });
  assert.equal(report.checks[0]?.detected, true);
  assert.equal(report.educationClaims, 2);
  assert.equal(report.educationClaimsWithYear, 1);
});
