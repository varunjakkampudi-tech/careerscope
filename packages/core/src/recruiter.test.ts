import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canMessageCandidate,
  canPublishPosting,
  canScheduleRecruiterInterview,
  employerCan,
  employerVerificationTransition,
  invitationTransition,
  pipelineTransition,
  postingTransition,
  recruiterCandidateView,
  recruitingAnalytics,
} from './recruiter.js';

describe('recruiter portal domain (Stage 13, flagged off)', () => {
  it('verification must pass through pending and can be suspended', () => {
    assert.equal(employerVerificationTransition('unverified', 'verified'), false);
    assert.equal(employerVerificationTransition('unverified', 'pending'), true);
    assert.equal(employerVerificationTransition('pending', 'verified'), true);
    assert.equal(employerVerificationTransition('verified', 'suspended'), true);
    assert.equal(employerVerificationTransition('suspended', 'verified'), false);
  });

  it('team permissions follow the role hierarchy', () => {
    assert.equal(employerCan('viewer', 'postings:read'), true);
    assert.equal(employerCan('viewer', 'postings:write'), false);
    assert.equal(employerCan('recruiter', 'candidates:invite'), true);
    assert.equal(employerCan('recruiter', 'postings:publish'), false);
    assert.equal(employerCan('admin', 'team:manage'), true);
    assert.equal(employerCan('admin', 'employer:manage'), false);
    assert.equal(employerCan('owner', 'employer:manage'), true);
  });

  it('posting lifecycle requires approval and never reopens expired postings', () => {
    assert.equal(postingTransition('draft', 'submit'), 'pending_approval');
    assert.equal(postingTransition('draft', 'approve'), null);
    assert.equal(postingTransition('pending_approval', 'approve'), 'published');
    assert.equal(postingTransition('published', 'pause'), 'paused');
    assert.equal(postingTransition('paused', 'edit'), 'draft');
    assert.equal(postingTransition('expired', 'resume'), null);
  });

  it('publishing needs verified employer, publish role and a second approver', () => {
    const base = {
      verification: 'verified' as const,
      role: 'admin' as const,
      submittedBy: 'a',
      approverId: 'b',
    };
    assert.equal(canPublishPosting(base), true);
    assert.equal(canPublishPosting({ ...base, verification: 'pending' }), false);
    assert.equal(canPublishPosting({ ...base, role: 'recruiter' }), false);
    assert.equal(canPublishPosting({ ...base, approverId: 'a' }), false);
  });

  it('candidate view is consent-gated, contact needs acceptance, photo never shown', () => {
    assert.deepEqual(
      recruiterCandidateView({ discoverable: false, invitationAccepted: true, withdrawn: false }),
      { visible: false, contactDetails: false, photo: false },
    );
    assert.deepEqual(
      recruiterCandidateView({ discoverable: true, invitationAccepted: false, withdrawn: false }),
      { visible: true, contactDetails: false, photo: false },
    );
    assert.deepEqual(
      recruiterCandidateView({ discoverable: true, invitationAccepted: true, withdrawn: true }),
      { visible: false, contactDetails: false, photo: false },
    );
  });

  it('messaging and scheduling require an accepted invitation', () => {
    assert.equal(invitationTransition('sent', 'accepted'), true);
    assert.equal(invitationTransition('declined', 'accepted'), false);
    assert.equal(canMessageCandidate('sent'), false);
    assert.equal(canMessageCandidate('accepted'), true);
    const now = new Date('2026-12-19T00:00:00Z');
    assert.equal(
      canScheduleRecruiterInterview({
        invitation: 'accepted',
        startsAt: new Date('2026-12-20T10:00:00Z'),
        endsAt: new Date('2026-12-20T11:00:00Z'),
        now,
      }),
      true,
    );
    assert.equal(
      canScheduleRecruiterInterview({
        invitation: 'sent',
        startsAt: new Date('2026-12-20T10:00:00Z'),
        endsAt: new Date('2026-12-20T11:00:00Z'),
        now,
      }),
      false,
    );
  });

  it('pipeline transitions and analytics never invent rates', () => {
    assert.equal(pipelineTransition('sourced', 'invited'), true);
    assert.equal(pipelineTransition('sourced', 'hired'), false);
    assert.equal(pipelineTransition('hired', 'rejected'), false);
    const empty = recruitingAnalytics([]);
    assert.equal(empty.hireRate, null);
    const stats = recruitingAnalytics(['hired', 'rejected', 'interview']);
    assert.equal(stats.total, 3);
    assert.equal(stats.byStage.hired, 1);
    assert.ok(Math.abs((stats.hireRate ?? 0) - 1 / 3) < 1e-9);
  });
});
