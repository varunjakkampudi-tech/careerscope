import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canInviteTeamMember,
  canMessageCandidate,
  canPublishPosting,
  canScheduleRecruiterInterview,
  effectivePostingStatus,
  employerCan,
  employerVerificationTransition,
  invitationTransition,
  pipelineTransition,
  postingIsExpired,
  postingTransition,
  postingVisibleToCandidates,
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

describe('recruiter fail-closed hardening', () => {
  const consent = { discoverable: true, invitationAccepted: false, withdrawn: false };
  it('unknown stored values fail closed everywhere', () => {
    assert.equal(employerVerificationTransition('bogus' as never, 'pending'), false);
    assert.equal(postingTransition('bogus' as never, 'submit'), null);
    assert.equal(invitationTransition('bogus' as never, 'accepted'), false);
    assert.equal(pipelineTransition('bogus' as never, 'invited'), false);
    assert.equal(recruiterScheduleTransition('bogus' as never, 'confirmed'), false);
    assert.equal(teamInvitationTransition('bogus' as never, 'accepted'), false);
    assert.equal(employerCan('bogus' as never, 'postings:read'), false);
    assert.equal(employerCan('owner', 'bogus' as never), false);
    assert.equal(canInviteTeamMember('admin', 'superuser' as never), false);
    assert.throws(() => recruitingAnalytics(['bogus' as never]), TypeError);
    assert.equal(teamInvitationIsExpired(new Date(Number.NaN), new Date()), true);
  });
  it('four-eyes compares trimmed identifiers', () => {
    assert.equal(
      canPublishPosting({
        verification: 'verified',
        role: 'admin',
        submittedBy: ' user-1 ',
        approverId: 'user-1',
      }),
      false,
    );
  });
  it('ranking dedupes candidates and a withdrawn duplicate excludes', () => {
    const ranked = rankConsentingCandidates({
      requiredSkills: ['React'],
      candidates: [
        { candidateId: 'a', skills: ['React'], consent },
        { candidateId: 'a', skills: ['React'], consent },
        { candidateId: 'b', skills: ['React'], consent },
        { candidateId: 'b', skills: ['React'], consent: { ...consent, withdrawn: true } },
        { candidateId: 'c', skills: ['React'], consent },
      ],
      limit: Number.NaN,
    });
    assert.deepEqual(
      ranked.map((r) => r.candidateId),
      ['a', 'c'],
    );
  });
  it('interview proposals are bounded to a one-year horizon', () => {
    const now = new Date('2026-12-19T00:00:00Z');
    assert.equal(
      canScheduleRecruiterInterview({
        invitation: 'accepted',
        startsAt: new Date('2028-12-19T10:00:00Z'),
        endsAt: new Date('2028-12-19T11:00:00Z'),
        now,
      }),
      false,
    );
  });
});

describe('recruiter fail-closed hardening', () => {
  it('unknown and prototype values never transition or grant', () => {
    assert.equal(employerVerificationTransition('__proto__' as never, 'verified'), false);
    assert.equal(postingTransition('__proto__' as never, 'constructor' as never), null);
    assert.equal(invitationTransition('__proto__' as never, 'accepted'), false);
    assert.equal(pipelineTransition('constructor' as never, 'hired'), false);
    assert.equal(recruiterScheduleTransition('__proto__' as never, 'confirmed'), false);
    assert.equal(teamInvitationTransition('__proto__' as never, 'accepted'), false);
    assert.equal(employerCan('constructor' as never, 'postings:read'), false);
    assert.equal(employerCan('owner', '__proto__' as never), false);
  });

  it('consent must be strict booleans to expose a candidate', () => {
    assert.deepEqual(
      recruiterCandidateView({
        discoverable: 'yes',
        invitationAccepted: 'yes',
        withdrawn: '',
      } as never),
      { visible: false, contactDetails: false, photo: false },
    );
    assert.deepEqual(
      recruiterCandidateView({ discoverable: true, invitationAccepted: true, withdrawn: false }),
      { visible: true, contactDetails: true, photo: false },
    );
    // Malformed ranking rows are excluded, never crash or rank.
    assert.deepEqual(
      rankConsentingCandidates({
        requiredSkills: ['React', 42 as never],
        candidates: [
          null as never,
          {
            candidateId: '',
            skills: ['React'],
            consent: { discoverable: true, invitationAccepted: false, withdrawn: false },
          },
          {
            candidateId: 'candidate-1',
            skills: ['React', null as never],
            consent: { discoverable: true, invitationAccepted: false, withdrawn: false },
          },
        ],
      }).map((match) => match.candidateId),
      ['candidate-1'],
    );
  });
});

describe('recruiter identity and expiry fail closed', () => {
  it('a whitespace variant cannot resurrect a withdrawn candidate in matching', () => {
    const matches = rankConsentingCandidates({
      requiredSkills: ['React'],
      candidates: [
        {
          candidateId: 'candidate-1',
          skills: ['React'],
          consent: { discoverable: true, invitationAccepted: false, withdrawn: true },
        },
        {
          candidateId: ' candidate-1 ',
          skills: ['React'],
          consent: { discoverable: true, invitationAccepted: false, withdrawn: false },
        },
        {
          candidateId: ' candidate-2 ',
          skills: ['React'],
          consent: { discoverable: true, invitationAccepted: false, withdrawn: false },
        },
      ],
    });
    assert.deepEqual(
      matches.map((match) => match.candidateId),
      ['candidate-2'],
    );
  });

  it('an unreadable clock reads a team invitation as expired', () => {
    assert.equal(
      teamInvitationIsExpired(new Date(Date.now() + 60_000), new Date(Number.NaN)),
      true,
    );
  });
});

describe('posting expiry enforcement', () => {
  const now = new Date('2026-12-26T00:00:00Z');
  const past = new Date('2026-12-25T23:59:59Z');
  const future = new Date('2026-12-27T00:00:00Z');

  it('expiry is reached at the boundary instant, and null never expires', () => {
    assert.equal(postingIsExpired(past, now), true);
    assert.equal(postingIsExpired(now, now), true);
    assert.equal(postingIsExpired(future, now), false);
    assert.equal(postingIsExpired(null, now), false);
    // An unreadable expiry or clock fails closed, never reads as live.
    assert.equal(postingIsExpired(new Date(Number.NaN), now), true);
    assert.equal(postingIsExpired(future, new Date(Number.NaN)), true);
    assert.equal(postingIsExpired(undefined as never, now), true);
  });

  it('a past-expiry posting is effectively expired and invisible to candidates', () => {
    assert.equal(effectivePostingStatus('published', past, now), 'expired');
    assert.equal(effectivePostingStatus('published', now, now), 'expired');
    assert.equal(effectivePostingStatus('paused', past, now), 'expired');
    assert.equal(effectivePostingStatus('pending_approval', past, now), 'expired');
    assert.equal(postingVisibleToCandidates('published', past, now), false);
    assert.equal(postingVisibleToCandidates('published', now, now), false);
    // Future and null expiries are unaffected; only published is visible.
    assert.equal(effectivePostingStatus('published', future, now), 'published');
    assert.equal(effectivePostingStatus('published', null, now), 'published');
    assert.equal(postingVisibleToCandidates('published', future, now), true);
    assert.equal(postingVisibleToCandidates('published', null, now), true);
    assert.equal(postingVisibleToCandidates('paused', future, now), false);
    assert.equal(postingVisibleToCandidates('draft', null, now), false);
    // Never-live postings keep their status; unknown stored values fail closed.
    assert.equal(effectivePostingStatus('draft', past, now), 'draft');
    assert.equal(effectivePostingStatus('rejected', past, now), 'rejected');
    assert.equal(effectivePostingStatus('bogus' as never, null, now), null);
    assert.equal(postingVisibleToCandidates('bogus' as never, null, now), false);
  });

  it('a past-expiry posting cannot be approved, paused, resumed or edited back', () => {
    const expiry = { expiresAt: past, now };
    assert.equal(postingTransition('pending_approval', 'approve', expiry), null);
    assert.equal(postingTransition('pending_approval', 'reject', expiry), null);
    assert.equal(postingTransition('published', 'pause', expiry), null);
    assert.equal(postingTransition('paused', 'resume', expiry), null);
    assert.equal(postingTransition('paused', 'edit', expiry), null);
    assert.equal(postingTransition('draft', 'submit', expiry), null);
    // The only move left for a live-path posting is to record the expiry.
    assert.equal(postingTransition('pending_approval', 'expire', expiry), 'expired');
    assert.equal(postingTransition('published', 'expire', expiry), 'expired');
    assert.equal(postingTransition('paused', 'expire', expiry), 'expired');
    // A never-live posting may still be edited so its expiry can be fixed.
    assert.equal(postingTransition('draft', 'edit', expiry), 'draft');
    assert.equal(postingTransition('rejected', 'edit', expiry), 'draft');
    // The boundary instant is already expired for transitions too.
    const boundary = { expiresAt: now, now };
    assert.equal(postingTransition('pending_approval', 'approve', boundary), null);
    assert.equal(postingTransition('published', 'pause', boundary), null);
    assert.equal(postingTransition('paused', 'resume', boundary), null);
  });

  it('future and null expiries leave every lifecycle transition unaffected', () => {
    for (const expiresAt of [future, null]) {
      const expiry = { expiresAt, now };
      assert.equal(postingTransition('draft', 'submit', expiry), 'pending_approval');
      assert.equal(postingTransition('pending_approval', 'approve', expiry), 'published');
      assert.equal(postingTransition('pending_approval', 'reject', expiry), 'rejected');
      assert.equal(postingTransition('published', 'pause', expiry), 'paused');
      assert.equal(postingTransition('paused', 'resume', expiry), 'published');
      assert.equal(postingTransition('paused', 'edit', expiry), 'draft');
      assert.equal(postingTransition('published', 'expire', expiry), 'expired');
    }
  });

  it('publishing refuses a posting whose expiry has passed', () => {
    const base = {
      verification: 'verified' as const,
      role: 'admin' as const,
      submittedBy: 'a',
      approverId: 'b',
    };
    assert.equal(canPublishPosting({ ...base, expiresAt: past, now }), false);
    assert.equal(canPublishPosting({ ...base, expiresAt: now, now }), false);
    assert.equal(canPublishPosting({ ...base, expiresAt: future, now }), true);
    assert.equal(canPublishPosting({ ...base, expiresAt: null, now }), true);
    // An expiry without a readable clock, or an unreadable expiry, refuses.
    assert.equal(canPublishPosting({ ...base, expiresAt: future }), false);
    assert.equal(canPublishPosting({ ...base, expiresAt: new Date(Number.NaN), now }), false);
  });
});
