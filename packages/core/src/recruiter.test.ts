import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canInviteTeamMember,
  canMessageCandidate,
  canPublishPosting,
  canScheduleRecruiterInterview,
  employerCan,
  employerVerificationTransition,
  invitationTransition,
  pipelineTransition,
  postingTransition,
  recruiterCandidateView,
  rankConsentingCandidates,
  recruitingAnalytics,
  recruiterScheduleTransition,
  teamInvitationExpiresAt,
  teamInvitationIsExpired,
  teamInvitationTransition,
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
    // Employer audit history (13.16) is admin-and-above only.
    assert.equal(employerCan('viewer', 'audit:read'), false);
    assert.equal(employerCan('recruiter', 'audit:read'), false);
    assert.equal(employerCan('admin', 'audit:read'), true);
    assert.equal(employerCan('owner', 'audit:read'), true);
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
    // Four-eyes fails closed on a missing submitter or approver.
    assert.equal(canPublishPosting({ ...base, submittedBy: '' }), false);
    assert.equal(canPublishPosting({ ...base, approverId: '' }), false);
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

  it('schedule lifecycle is candidate-decided and terminal states never reopen', () => {
    assert.equal(recruiterScheduleTransition('proposed', 'confirmed'), true);
    assert.equal(recruiterScheduleTransition('proposed', 'declined'), true);
    assert.equal(recruiterScheduleTransition('confirmed', 'cancelled'), true);
    assert.equal(recruiterScheduleTransition('confirmed', 'declined'), false);
    assert.equal(recruiterScheduleTransition('declined', 'confirmed'), false);
    assert.equal(recruiterScheduleTransition('cancelled', 'proposed'), false);
  });

  it('pipeline transitions and analytics never invent rates', () => {
    assert.equal(pipelineTransition('sourced', 'invited'), true);
    assert.equal(pipelineTransition('sourced', 'hired'), false);
    assert.equal(pipelineTransition('hired', 'rejected'), false);
    // No stage skipping or backwards moves on the happy path.
    assert.equal(pipelineTransition('invited', 'offer'), false);
    assert.equal(pipelineTransition('screening', 'hired'), false);
    assert.equal(pipelineTransition('interview', 'screening'), false);
    assert.equal(pipelineTransition('offer', 'hired'), true);
    const empty = recruitingAnalytics([]);
    assert.equal(empty.hireRate, null);
    const stats = recruitingAnalytics(['hired', 'rejected', 'interview']);
    assert.equal(stats.total, 3);
    assert.equal(stats.byStage.hired, 1);
    assert.ok(Math.abs((stats.hireRate ?? 0) - 1 / 3) < 1e-9);
  });
});

describe('recruiter candidate matching (13.10)', () => {
  const consent = { discoverable: true, invitationAccepted: false, withdrawn: false };
  it('ranks only consenting candidates by skill coverage with explanation', () => {
    const ranked = rankConsentingCandidates({
      requiredSkills: ['React', 'TypeScript'],
      preferredSkills: ['Node.js'],
      candidates: [
        { candidateId: 'b', skills: ['react'], consent },
        { candidateId: 'a', skills: ['React', 'typescript', 'node.js'], consent },
        {
          candidateId: 'c',
          skills: ['React', 'TypeScript', 'Node.js'],
          consent: { ...consent, withdrawn: true },
        },
        {
          candidateId: 'd',
          skills: ['React', 'TypeScript'],
          consent: { ...consent, discoverable: false },
        },
      ],
    });
    assert.deepEqual(
      ranked.map((r) => [r.candidateId, r.scorePercent]),
      [
        ['a', 100],
        ['b', 40],
      ],
    );
    assert.deepEqual(ranked[1]!.missingRequired, ['TypeScript']);
    assert.deepEqual(Object.keys(ranked[0]!).sort(), [
      'candidateId',
      'matchedPreferred',
      'matchedRequired',
      'missingRequired',
      'scorePercent',
    ]);
  });
  it('returns empty when no required skills are stated, never an invented ranking', () => {
    assert.deepEqual(
      rankConsentingCandidates({
        requiredSkills: ['  '],
        candidates: [{ candidateId: 'a', skills: ['React'], consent }],
      }),
      [],
    );
  });
  it('is deterministic on ties and caps the limit', () => {
    const candidates = ['c', 'a', 'b'].map((candidateId) => ({
      candidateId,
      skills: ['React'],
      consent,
    }));
    const ranked = rankConsentingCandidates({ requiredSkills: ['React'], candidates, limit: 2 });
    assert.deepEqual(
      ranked.map((r) => r.candidateId),
      ['a', 'b'],
    );
  });
});

describe('team member invitations (13.15)', () => {
  it('pending invites can be accepted, declined, revoked or expire; terminal states never reopen', () => {
    assert.equal(teamInvitationTransition('pending', 'accepted'), true);
    assert.equal(teamInvitationTransition('pending', 'declined'), true);
    assert.equal(teamInvitationTransition('pending', 'revoked'), true);
    assert.equal(teamInvitationTransition('pending', 'expired'), true);
    assert.equal(teamInvitationTransition('accepted', 'revoked'), false);
    assert.equal(teamInvitationTransition('declined', 'accepted'), false);
    assert.equal(teamInvitationTransition('expired', 'accepted'), false);
  });

  it('invitations expire seven days after creation', () => {
    const now = new Date('2026-12-21T00:00:00Z');
    const expiresAt = teamInvitationExpiresAt(now);
    assert.equal(expiresAt.toISOString(), '2026-12-28T00:00:00.000Z');
    assert.equal(teamInvitationIsExpired(expiresAt, now), false);
    assert.equal(teamInvitationIsExpired(expiresAt, expiresAt), true);
  });

  it('only team managers invite, and only an owner invites an owner', () => {
    assert.equal(canInviteTeamMember('viewer', 'viewer'), false);
    assert.equal(canInviteTeamMember('recruiter', 'viewer'), false);
    assert.equal(canInviteTeamMember('admin', 'admin'), true);
    assert.equal(canInviteTeamMember('admin', 'owner'), false);
    assert.equal(canInviteTeamMember('owner', 'owner'), true);
  });
});
