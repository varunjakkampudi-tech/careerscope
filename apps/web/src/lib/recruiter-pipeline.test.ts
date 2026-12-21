import assert from 'node:assert/strict';
import test from 'node:test';
import { groupApplicantsByPipelineStage } from './recruiter-pipeline.js';

test('pipeline board groups applicants by stage in lifecycle order (13.12)', () => {
  const applicants = [
    { id: 'a', pipelineStage: 'interview' },
    { id: 'b', pipelineStage: 'screening' },
    { id: 'c', pipelineStage: 'interview' },
    { id: 'd', pipelineStage: 'invited' },
    { id: 'e', pipelineStage: 'hired' },
  ];
  const groups = groupApplicantsByPipelineStage(applicants);
  assert.deepEqual(
    groups.map((group) => [group.stage, group.applicants.map((applicant) => applicant.id)]),
    [
      ['invited', ['d']],
      ['screening', ['b']],
      ['interview', ['a', 'c']],
      ['hired', ['e']],
    ],
  );
  // No applicant is dropped or duplicated by the board view.
  assert.equal(
    groups.reduce((total, group) => total + group.applicants.length, 0),
    applicants.length,
  );
});

test('pipeline board is empty for no applicants and skips empty stages (13.12)', () => {
  assert.deepEqual(groupApplicantsByPipelineStage([]), []);
  assert.deepEqual(
    groupApplicantsByPipelineStage([{ id: 'a', pipelineStage: 'rejected' }]).map(
      (group) => group.stage,
    ),
    ['rejected'],
  );
});
