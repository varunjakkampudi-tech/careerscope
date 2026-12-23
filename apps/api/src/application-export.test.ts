import assert from 'node:assert/strict';
import test from 'node:test';
import type { LeadRecord } from '@careerscope/core';
import { applicationsCsv } from './application-export.js';

test('application CSV exports candidate claims and escapes spreadsheet formulas', () => {
  const record: LeadRecord = {
    id: 'application-id',
    data: {
      fingerprint: 'job-fingerprint',
      title: '=HYPERLINK("https://attacker.test")',
      company: 'Acme, "Research"',
      location: 'Bengaluru\nIndia',
      description: 'Private source description is not exported',
      source: 'greenhouse',
      sourceUrl: 'https://jobs.example.test/role',
      applyUrl: 'https://jobs.example.test/apply',
      postedAt: null,
      match: null,
    },
    notes: ' +SUM(1,1)\r\nCandidate note',
    status: 'applied',
    applicationEvidence: {
      method: 'Employer site',
      appliedAt: '2026-10-20T12:00:00.000Z',
      confirmation: 'unknown',
      source: 'Candidate entry',
      confidence: 'medium',
    },
    livenessStatus: 'unknown',
    livenessCheckedAt: null,
    withdrawal: { reason: 'role_not_fit', note: '=not a formula' },
    employerAcknowledgement: null,
    tags: ['remote', 'priority'],
    customStageId: null,
    customStageName: null,
    revision: 2,
    createdAt: new Date('2026-10-19T00:00:00.000Z'),
    updatedAt: new Date('2026-10-20T12:30:00.000Z'),
    statusChangedAt: new Date('2026-10-20T12:30:00.000Z'),
  };

  const csv = applicationsCsv([record]);
  assert.match(csv, /^\uFEFF"Job title","Company","Location"/);
  assert.match(csv, /"'=HYPERLINK\(""https:\/\/attacker\.test""\)"/);
  assert.match(csv, /"Acme, ""Research"""/);
  assert.match(csv, /"Bengaluru\nIndia"/);
  assert.match(csv, /"' \+SUM\(1,1\)\r\nCandidate note"/);
  assert.match(csv, /"Candidate-reported confirmation"/);
  assert.match(
    csv,
    /"Candidate-reported withdrawal reason","Candidate-reported withdrawal note","Tags","Notes"/,
  );
  assert.match(csv, /"role_not_fit","'=not a formula"/);
  assert.match(csv, /"remote; priority"/);
  assert.match(csv, /"unknown","medium","Candidate entry"/);
  assert.doesNotMatch(csv, /Private source description|application-id|job-fingerprint/);
  assert.equal(csv.endsWith('\r\n'), true);
});

test('empty application export contains only its stable CSV header', () => {
  const csv = applicationsCsv([]);
  assert.equal(csv.split('\r\n').length, 2);
  assert.match(csv, /^\uFEFF"Job title".*"Notes"\r\n$/);
});

test('application CSV neutralises formulas after Unicode whitespace too', () => {
  const record = {
    id: 'application-id',
    data: {
      fingerprint: 'job-fingerprint',
      title: '\u00a0=HYPERLINK("https://attacker.test")',
      company: '\u200b+SUM(1,1)',
      location: '\ufeff@SUM(1,1)',
      description: '',
      source: 'manual',
      sourceUrl: 'https://jobs.example.test/role',
      applyUrl: 'https://jobs.example.test/apply',
      postedAt: null,
      match: null,
    },
    notes: '\u3000-2+2',
    status: 'applied',
    applicationEvidence: null,
    livenessStatus: 'unknown',
    livenessCheckedAt: null,
    withdrawal: null,
    employerAcknowledgement: null,
    tags: [],
    customStageId: null,
    customStageName: null,
    revision: 1,
    createdAt: new Date('2026-10-19T00:00:00.000Z'),
    updatedAt: new Date('2026-10-20T12:30:00.000Z'),
    statusChangedAt: new Date('2026-10-20T12:30:00.000Z'),
  } as LeadRecord;
  const csv = applicationsCsv([record]);
  assert.match(csv, /"'\u00a0=HYPERLINK/);
  assert.match(csv, /"'\u200b\+SUM/);
  assert.match(csv, /"'\ufeff@SUM/);
  assert.match(csv, /"'\u3000-2\+2"/);
});

test('application CSV converts the candidate-reported applied time to UTC', () => {
  const record = {
    id: 'application-id',
    data: {
      fingerprint: 'job-fingerprint',
      title: 'Engineer',
      company: 'Acme',
      location: 'Bengaluru',
      description: '',
      source: 'manual',
      sourceUrl: 'https://jobs.example.test/role',
      applyUrl: 'https://jobs.example.test/apply',
      postedAt: null,
      match: null,
    },
    notes: '',
    status: 'applied',
    applicationEvidence: {
      method: 'Employer site',
      // Stored exactly as typed, offset included; the column is labelled
      // UTC, so the export must show the same instant in UTC (12:00Z),
      // not the local wall time under a UTC heading.
      appliedAt: '2026-10-20T17:30:00+05:30',
      confirmation: 'unknown',
      source: 'Candidate entry',
      confidence: 'medium',
    },
    livenessStatus: 'unknown',
    livenessCheckedAt: null,
    withdrawal: null,
    employerAcknowledgement: null,
    tags: [],
    customStageId: null,
    customStageName: null,
    revision: 1,
    createdAt: new Date('2026-10-19T00:00:00.000Z'),
    updatedAt: new Date('2026-10-20T12:30:00.000Z'),
    statusChangedAt: new Date('2026-10-20T12:30:00.000Z'),
  } as LeadRecord;
  const csv = applicationsCsv([record]);
  assert.match(csv, /"2026-10-20T12:00:00\.000Z"/);
  assert.doesNotMatch(csv, /17:30/);
});
