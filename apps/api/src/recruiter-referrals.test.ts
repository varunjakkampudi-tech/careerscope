import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database } from '@careerscope/core';
import { createApp } from './app.js';

/**
 * Stage 13/14 routes are feature-flagged off: with default options every recruiter and
 * referral route refuses with 403 and writes nothing. Enabling a flag in a test harness
 * proves the consent route works, without implying any production surface is open.
 */

const origin = 'http://localhost:5280';
const cookie = `careerscope_v2_session=${'a'.repeat(64)}`;
const ownerId = '11111111-1111-4111-8111-111111111111';
const sessionId = '22222222-2222-4222-8222-222222222222';
const otherId = '44444444-4444-4444-8444-444444444444';
const employerId = '55555555-5555-4555-8555-555555555555';
const invitationId = '66666666-6666-4666-8666-666666666666';
const scheduleId = '77777777-7777-4777-8777-777777777777';
const postingId = '88888888-8888-4888-8888-888888888888';
const thirdId = '99999999-9999-4999-8999-999999999999';
const unknownId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

type FakeOptions = {
  role?: string;
  teamRole?: string;
  verificationStatus?: string;
  recruiterNotificationsOff?: boolean;
  failNotificationEnqueue?: boolean;
  membership?: boolean;
  pipeline?: Array<{ stage: string; count: number }>;
  referral?: {
    candidateId: string;
    referrerId?: string;
    status: string;
    outcome: string;
    candidateConsented?: boolean;
    referrerConsented?: boolean;
  };
  schedule?: {
    invitationId: string;
    employerId: string;
    candidateId: string;
    status: string;
    startsAt: string;
  } | null;
  consent?: 'discoverable' | 'not-discoverable' | 'withdrawn' | 'missing';
  existingInvitation?: boolean;
  referralDuplicate?: boolean;
  invitation?: {
    employerId: string;
    candidateId: string;
    status: string;
    pipelineStage: string;
  } | null;
  posting?: { status?: string; submittedBy?: string | null; expiresAt?: string | null };
  dashboardPostings?: Array<{ status: string; expiresAt: string | null }>;
  members?: Array<{ userId: string; teamRole: string }>;
  teamInvitations?: Array<{
    id: string;
    employerId: string;
    userId: string;
    teamRole: string;
    status: string;
    expiresAt: string;
  }>;
  knownUsers?: string[];
  referralList?: Array<Record<string, unknown>>;
  referralDirectory?: Array<Record<string, unknown>>;
  referrerProfile?: {
    companyName?: string;
    companyDomain?: string;
    workEmailDomain?: string | null;
    verificationStatus: string;
    associationVerified: boolean;
    available: boolean;
    openRequests: string;
  } | null;
  applicants?: Array<Record<string, unknown>>;
  candidateSuspended?: boolean;
  employerAudit?: Array<Record<string, unknown>>;
  candidateInvitations?: Array<Record<string, unknown>>;
  recruiterMessages?: Array<{
    id: string;
    invitationId: string;
    senderId: string;
    body: string;
    createdAt: string;
  }>;
  recruiterMessageCount?: number;
  employerProfile?: {
    description: string;
    industry: string | null;
    headquarters: string | null;
    website: string | null;
  };
};

function fakeDatabase(options: FakeOptions = {}) {
  const writes: string[] = [];
  const writeParams: unknown[][] = [];
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  let members = options.members
    ? options.members.map((member) => ({ ...member }))
    : [
        { userId: ownerId, teamRole: options.teamRole ?? 'admin' },
        { userId: otherId, teamRole: 'recruiter' },
      ];
  let referrerProfile =
    options.referrerProfile === undefined
      ? {
          verificationStatus: 'verified',
          associationVerified: true,
          available: false,
          openRequests: '1',
        }
      : options.referrerProfile
        ? { ...options.referrerProfile }
        : null;
  let posting: {
    id: string;
    employerId: string;
    title: string;
    description: string;
    status: string;
    submittedBy: string | null;
    approvedBy: string | null;
    expiresAt: string | null;
  } = {
    id: postingId,
    employerId,
    title: 'Example role',
    description: 'Example description',
    status: options.posting?.status ?? 'draft',
    submittedBy:
      options.posting && 'submittedBy' in options.posting ? options.posting.submittedBy! : otherId,
    approvedBy: null,
    expiresAt: options.posting?.expiresAt ?? null,
  };
  let teamInvitations = (options.teamInvitations ?? []).map((entry) => ({ ...entry }));
  let postingActionCount = 0;
  let employerDecisionCount = 0;
  let invitation =
    options.invitation === undefined
      ? { employerId, candidateId: ownerId, status: 'sent', pipelineStage: 'invited' }
      : options.invitation;
  const recruiterMessages = [...(options.recruiterMessages ?? [])];
  let employerProfile = options.employerProfile ?? {
    description: 'Example company profile.',
    industry: 'Software',
    headquarters: 'Hyderabad',
    website: 'https://example.com',
  };
  const query = async (sql: string, params: unknown[] = []) => {
    queries.push({ sql, params });
    if (sql.includes('access_expires_at > now()'))
      return { rows: [{ id: sessionId, owner_id: ownerId }], rowCount: 1 };
    if (sql.includes('FROM referrer_profiles p') && sql.includes('AS reference')) {
      const rows = (options.referralDirectory ?? []).filter((row) => row.reference !== params[0]);
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('SELECT 1 FROM employer_members') && !sql.includes('UNION ALL')) {
      const found = members.some((member) => member.userId === params[1]);
      return { rows: found ? [{ '?column?': 1 }] : [], rowCount: found ? 1 : 0 };
    }
    if (sql.includes('employer_member_invitations')) {
      if (sql.includes("SET status = 'expired'")) {
        writes.push(sql);
        writeParams.push(params);
        teamInvitations = teamInvitations.map((entry) =>
          entry.status === 'pending' && new Date(entry.expiresAt).getTime() <= Date.now()
            ? { ...entry, status: 'expired' }
            : entry,
        );
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UNION ALL')) {
        const duplicate =
          members.some((member) => member.userId === params[1]) ||
          teamInvitations.some((entry) => entry.userId === params[1] && entry.status === 'pending');
        return { rows: duplicate ? [{ '?column?': 1 }] : [], rowCount: duplicate ? 1 : 0 };
      }
      if (sql.includes('AS count')) {
        const count =
          members.length + teamInvitations.filter((entry) => entry.status === 'pending').length;
        return { rows: [{ count: String(count) }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO employer_member_invitations')) {
        writes.push(sql);
        writeParams.push(params);
        teamInvitations = [
          ...teamInvitations,
          {
            id: params[0] as string,
            employerId: params[1] as string,
            userId: params[2] as string,
            teamRole: params[4] as string,
            status: 'pending',
            expiresAt: (params[5] as Date).toISOString(),
          },
        ];
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE employer_member_invitations')) {
        writes.push(sql);
        writeParams.push(params);
        const next = sql.includes("status = 'revoked'") ? 'revoked' : (params[1] as string);
        teamInvitations = teamInvitations.map((entry) =>
          entry.id === params[0] ? { ...entry, status: next } : entry,
        );
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('JOIN employers e')) {
        const rows = teamInvitations
          .filter((entry) => entry.userId === params[0] && entry.status === 'pending')
          .map((entry) => ({
            ...entry,
            employerName: 'Example Employer',
            createdAt: '2026-12-20T10:00:00.000Z',
          }));
        return { rows, rowCount: rows.length };
      }
      if (sql.includes('WHERE id = $1 AND employer_id = $2')) {
        const found = teamInvitations.find(
          (entry) => entry.id === params[0] && entry.employerId === params[1],
        );
        return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
      }
      if (sql.includes('WHERE id = $1 FOR UPDATE') || sql.includes('WHERE id = $1')) {
        const found = teamInvitations.find((entry) => entry.id === params[0]);
        return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
      }
      const rows = teamInvitations.map((entry) => ({
        ...entry,
        createdAt: '2026-12-20T10:00:00.000Z',
      }));
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('SELECT email, email_verified_at FROM users'))
      return { rows: [{ email: null, email_verified_at: null }], rowCount: 1 };
    if (
      sql.includes(
        'SELECT verification_status AS "verificationStatus" FROM employers WHERE id = $1',
      ) &&
      !sql.includes('FOR UPDATE')
    )
      return {
        rows: [{ verificationStatus: options.verificationStatus ?? 'verified' }],
        rowCount: 1,
      };
    if (sql.includes('FROM referrer_profiles WHERE owner_id = $1') && !sql.includes('FOR UPDATE'))
      return referrerProfile
        ? {
            rows: [
              {
                verificationStatus: referrerProfile.verificationStatus,
                associationVerified: referrerProfile.associationVerified,
              },
            ],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 };
    if (sql.includes('UPDATE employers SET verification_status')) {
      writes.push(sql);
      writeParams.push(params);
      employerDecisionCount += 1;
      return {
        rows: [
          {
            updatedAt: new Date(Date.UTC(2026, 11, 21, 11, employerDecisionCount)).toISOString(),
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('LEFT JOIN employer_postings')) {
      // Seeded postings are counted the way the declared SQL counts them:
      // the expiry reclassification applies only when the query itself
      // carries the expires_at <= now() rule for live-ish statuses.
      const counts = {
        totalPostings: 6,
        draft: 1,
        pendingApproval: 1,
        published: 2,
        paused: 1,
        expired: 1,
        rejected: 0,
      };
      if (options.dashboardPostings) {
        const buckets: Record<string, number> = {
          draft: 0,
          pending_approval: 0,
          published: 0,
          paused: 0,
          expired: 0,
          rejected: 0,
        };
        for (const seeded of options.dashboardPostings) {
          const pastExpiry =
            sql.includes('expires_at <= now()') &&
            ['pending_approval', 'published', 'paused'].includes(seeded.status) &&
            seeded.expiresAt !== null &&
            new Date(seeded.expiresAt).getTime() <= Date.now();
          buckets[pastExpiry ? 'expired' : seeded.status]! += 1;
        }
        counts.totalPostings = options.dashboardPostings.length;
        counts.draft = buckets.draft!;
        counts.pendingApproval = buckets.pending_approval!;
        counts.published = buckets.published!;
        counts.paused = buckets.paused!;
        counts.expired = buckets.expired!;
        counts.rejected = buckets.rejected!;
      }
      return {
        rows: [
          {
            id: employerId,
            name: 'Example Employer',
            domain: 'example.com',
            verificationStatus: 'verified',
            teamRole: 'admin',
            ...counts,
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('WHERE i.candidate_id = $1')) {
      // Simulate the own-only scoping the SQL declares: rows addressed
      // to anyone else never leave the database.
      const rows = (options.candidateInvitations ?? []).filter(
        (row) => row.candidateId === params[0],
      );
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('LEFT JOIN candidate_consents'))
      return {
        rows: options.applicants ?? [
          {
            id: invitationId,
            candidateId: otherId,
            status: 'accepted',
            pipelineStage: 'screening',
            createdAt: '2026-12-20T10:00:00.000Z',
            updatedAt: '2026-12-20T11:00:00.000Z',
            discoverable: true,
            withdrawnAt: null,
            skills: ['React', 'TypeScript'],
          },
          {
            id: scheduleId,
            candidateId: thirdId,
            status: 'accepted',
            pipelineStage: 'interview',
            createdAt: '2026-12-20T10:00:00.000Z',
            updatedAt: '2026-12-20T10:30:00.000Z',
            discoverable: false,
            withdrawnAt: '2026-12-20T10:15:00.000Z',
            skills: ['Node'],
          },
          {
            id: postingId,
            candidateId: unknownId,
            status: 'sent',
            pipelineStage: 'invited',
            createdAt: '2026-12-20T10:00:00.000Z',
            updatedAt: '2026-12-20T10:00:00.000Z',
            discoverable: null,
            withdrawnAt: null,
            skills: ['Go'],
          },
        ],
        rowCount: (options.applicants ?? [1, 2, 3]).length,
      };
    if (sql.includes('description, industry, headquarters, website') && sql.includes('SELECT'))
      return {
        rows: [
          {
            id: employerId,
            name: 'Example Employer',
            domain: 'example.com',
            ...employerProfile,
            verificationStatus: options.verificationStatus ?? 'verified',
            createdAt: '2026-12-20T10:00:00.000Z',
            updatedAt: '2026-12-20T10:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    if (sql.includes('UPDATE employers') && sql.includes('SET description')) {
      writes.push(sql);
      writeParams.push(params);
      employerProfile = {
        description: params[1] as string,
        industry: params[2] as string | null,
        headquarters: params[3] as string | null,
        website: params[4] as string | null,
      };
      return {
        rows: [
          {
            id: employerId,
            name: 'Example Employer',
            domain: 'example.com',
            ...employerProfile,
            verificationStatus: options.verificationStatus ?? 'verified',
            createdAt: '2026-12-20T10:00:00.000Z',
            updatedAt: '2026-12-20T11:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM candidate_consents c')) {
      // Simulate the caller exclusion the SQL declares (owner_id <> $1).
      const rows = [
        { candidateId: otherId, skills: ['React', 'TypeScript'] },
        { candidateId: ownerId, skills: ['React'] },
      ].filter((row) => !sql.includes('owner_id <> $1') || row.candidateId !== params[0]);
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('SELECT role FROM users'))
      return { rows: [{ role: options.role ?? 'candidate' }], rowCount: 1 };
    if (sql.includes('FROM candidate_consents WHERE owner_id'))
      return options.consent === 'missing'
        ? { rows: [], rowCount: 0 }
        : {
            rows: [
              {
                discoverable:
                  options.consent !== 'not-discoverable' && options.consent !== 'withdrawn',
                withdrawnAt: options.consent === 'withdrawn' ? '2026-12-20T10:00:00.000Z' : null,
              },
            ],
            rowCount: 1,
          };
    if (sql.includes('SELECT id FROM recruiter_invitations WHERE employer_id'))
      return options.existingInvitation
        ? { rows: [{ id: invitationId }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    if (sql.includes('FROM recruiter_invitations WHERE id = $1 FOR UPDATE'))
      return invitation ? { rows: [{ ...invitation }], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (sql.includes('INSERT INTO recruiter_invitations')) {
      writes.push(sql);
      writeParams.push(params);
      invitation = {
        employerId: params[1] as string,
        candidateId: params[2] as string,
        status: 'sent',
        pipelineStage: 'invited',
      };
      return { rows: [{ id: params[0], status: 'sent', pipelineStage: 'invited' }], rowCount: 1 };
    }
    if (sql.includes('UPDATE recruiter_invitations SET status')) {
      writes.push(sql);
      writeParams.push(params);
      if (invitation)
        invitation = {
          ...invitation,
          status: params[1] as string,
          pipelineStage: params[2] as string,
        };
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE recruiter_invitations SET pipeline_stage')) {
      writes.push(sql);
      writeParams.push(params);
      if (invitation) invitation = { ...invitation, pipelineStage: params[1] as string };
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM recruiter_interview_schedules WHERE id = $1 FOR UPDATE'))
      return options.schedule
        ? { rows: [{ ...options.schedule }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    if (sql.includes('count(*)::text AS count FROM recruiter_interview_schedules'))
      return { rows: [{ count: '0' }], rowCount: 1 };
    if (sql.includes('INSERT INTO recruiter_interview_schedules')) {
      writes.push(sql);
      writeParams.push(params);
      return { rows: [{ id: params[0], status: 'proposed' }], rowCount: 1 };
    }
    if (sql.includes('UPDATE recruiter_interview_schedules SET status')) {
      writes.push(sql);
      writeParams.push(params);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM recruiter_interview_schedules WHERE invitation_id'))
      return { rows: [], rowCount: 0 };
    if (sql.includes('FROM recruiter_invitations WHERE id = $1'))
      return invitation ? { rows: [{ ...invitation }], rowCount: 1 } : { rows: [], rowCount: 0 };
    if (sql.includes('FROM recruiter_invitations'))
      return { rows: options.pipeline ?? [], rowCount: (options.pipeline ?? []).length };
    if (sql.includes('LEFT JOIN referrer_profiles p ON p.owner_id = r.referrer_id'))
      return {
        rows: options.referralList ?? [],
        rowCount: (options.referralList ?? []).length,
      };
    if (sql.includes('count(*)::text AS count FROM referral_requests'))
      return { rows: [{ count: '0' }], rowCount: 1 };
    if (sql.includes('candidate_id = $1 AND referrer_id = $2'))
      return options.referralDuplicate
        ? { rows: [{ id: invitationId }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    if (sql.includes('INSERT INTO referral_requests')) {
      writes.push(sql);
      writeParams.push(params);
      return { rows: [{ id: params[0], status: 'pending' }], rowCount: 1 };
    }
    if (
      sql.includes('FROM referral_requests WHERE id = $1 FOR UPDATE') ||
      sql.includes('FROM referral_requests WHERE id = $1')
    ) {
      const referral = options.referral ?? {
        candidateId: ownerId,
        status: 'introduced',
        outcome: 'unknown',
      };
      return {
        rows: [
          {
            referrerId: otherId,
            candidateConsented: true,
            referrerConsented: true,
            ...referral,
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('count(*)::text AS count FROM recruiter_messages'))
      return {
        rows: [{ count: String(options.recruiterMessageCount ?? recruiterMessages.length) }],
        rowCount: 1,
      };
    if (sql.includes('INSERT INTO recruiter_messages')) {
      writes.push(sql);
      writeParams.push(params);
      recruiterMessages.push({
        id: params[0] as string,
        invitationId: params[1] as string,
        senderId: params[2] as string,
        body: params[3] as string,
        createdAt: '2026-12-20T12:00:00.000Z',
      });
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }
    if (sql.includes('FROM recruiter_messages WHERE invitation_id'))
      return {
        rows: recruiterMessages.map((message) => ({
          id: message.id,
          invitationId: message.invitationId,
          mine: message.senderId === params[1],
          body: message.body,
          createdAt: message.createdAt,
        })),
        rowCount: recruiterMessages.length,
      };
    if (sql.includes('count(*)::text AS count FROM referral_messages'))
      return { rows: [{ count: '0' }], rowCount: 1 };
    if (sql.includes('INSERT INTO referral_messages')) {
      writes.push(sql);
      writeParams.push(params);
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }
    if (sql.includes('DELETE FROM referral_messages')) {
      writes.push(sql);
      writeParams.push(params);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM referral_messages WHERE request_id')) return { rows: [], rowCount: 0 };
    if (sql.includes('FROM referrer_profiles p WHERE p.owner_id'))
      return referrerProfile
        ? {
            rows: [
              {
                ownerId,
                companyName: 'Example Employer',
                companyDomain: 'example.com',
                workEmailDomain: 'example.com',
                createdAt: '2026-12-20T10:00:00.000Z',
                updatedAt: '2026-12-20T10:00:00.000Z',
                ...referrerProfile,
              },
            ],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 };
    if (sql.includes('INSERT INTO referrer_profiles')) {
      writes.push(sql);
      writeParams.push(params);
      referrerProfile = {
        companyName: params[1] as string,
        companyDomain: params[2] as string,
        workEmailDomain: params[3] as string,
        verificationStatus: 'pending',
        associationVerified: false,
        available: false,
        openRequests: referrerProfile?.openRequests ?? '0',
      };
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM referrer_profiles') && sql.includes('ORDER BY created_at ASC'))
      return referrerProfile
        ? {
            rows: [
              {
                ownerId,
                companyName: referrerProfile.companyName ?? 'Example Employer',
                companyDomain: referrerProfile.companyDomain ?? 'example.com',
                workEmailDomain: referrerProfile.workEmailDomain ?? 'example.com',
                verificationStatus: referrerProfile.verificationStatus,
                associationVerified: referrerProfile.associationVerified,
                available: referrerProfile.available,
                createdAt: '2026-12-20T10:00:00.000Z',
                updatedAt: '2026-12-20T10:00:00.000Z',
              },
            ],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 };
    if (sql.includes('FROM referrer_profiles WHERE owner_id = $1 FOR UPDATE'))
      return referrerProfile
        ? {
            rows: [
              {
                companyDomain: referrerProfile.companyDomain ?? 'example.com',
                workEmailDomain: referrerProfile.workEmailDomain ?? 'example.com',
                verificationStatus: referrerProfile.verificationStatus,
              },
            ],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 };
    if (sql.includes('UPDATE referrer_profiles') && sql.includes('verification_status = $2')) {
      writes.push(sql);
      writeParams.push(params);
      if (referrerProfile)
        referrerProfile = {
          ...referrerProfile,
          verificationStatus: params[1] as string,
          associationVerified: params[2] as boolean,
          available: params[1] === 'verified' ? referrerProfile.available : false,
        };
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE referrer_profiles SET available')) {
      writes.push(sql);
      writeParams.push(params);
      if (referrerProfile)
        referrerProfile = { ...referrerProfile, available: params[1] as boolean };
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('SELECT id FROM employers WHERE id = $1 FOR UPDATE'))
      return { rows: [{ id: employerId }], rowCount: 1 };
    if (sql.includes('SELECT id FROM users WHERE id = $1'))
      return (options.knownUsers ?? [ownerId, otherId, thirdId]).includes(params[0] as string)
        ? { rows: [{ id: params[0] }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    if (sql.includes("team_role = 'owner'"))
      return {
        rows: [{ count: String(members.filter((member) => member.teamRole === 'owner').length) }],
        rowCount: 1,
      };
    if (sql.includes('count(*)::text AS count FROM employer_members'))
      return { rows: [{ count: String(members.length) }], rowCount: 1 };
    if (
      sql.includes('SELECT team_role AS "teamRole" FROM employer_members') ||
      sql.includes('SELECT m.team_role AS "teamRole" FROM employer_members')
    ) {
      if (params.length === 1 && sql.includes("verification_status = 'verified'")) {
        if (options.membership === false) return { rows: [], rowCount: 0 };
        if ((options.verificationStatus ?? 'verified') !== 'verified')
          return { rows: [], rowCount: 0 };
        const self = members.find((entry) => entry.userId === params[0]);
        return self
          ? { rows: [{ teamRole: self.teamRole }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      const member = members.find((entry) => entry.userId === params[1]);
      return member
        ? { rows: [{ teamRole: member.teamRole }], rowCount: 1 }
        : { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM employer_members WHERE employer_id = $1'))
      return {
        rows: members.map((member) => ({
          ...member,
          createdAt: '2026-12-20T10:00:00.000Z',
        })),
        rowCount: members.length,
      };
    if (sql.includes('INSERT INTO employer_members')) {
      writes.push(sql);
      writeParams.push(params);
      members = [...members, { userId: params[1] as string, teamRole: params[2] as string }];
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE employer_members SET team_role')) {
      writes.push(sql);
      writeParams.push(params);
      members = members.map((member) =>
        member.userId === params[1] ? { ...member, teamRole: params[2] as string } : member,
      );
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('DELETE FROM employer_members')) {
      writes.push(sql);
      writeParams.push(params);
      members = members.filter((member) => member.userId !== params[1]);
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('FROM audit_logs')) {
      const rows = options.employerAudit ?? [];
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('FROM employer_members m JOIN employers e') && !sql.includes('LEFT JOIN')) {
      if (options.membership === false) return { rows: [], rowCount: 0 };
      // Candidates-list membership binds only the caller as $1 and filters
      // verified employers in SQL; simulate that filter too.
      if (params.length === 1 && sql.includes("verification_status = 'verified'")) {
        if ((options.verificationStatus ?? 'verified') !== 'verified')
          return { rows: [], rowCount: 0 };
        const self = members.find((member) => member.userId === params[0]);
        return self
          ? { rows: [{ teamRole: self.teamRole }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      const actor = members.find((member) => member.userId === params[1]);
      return actor
        ? {
            rows: [
              {
                teamRole: actor.teamRole,
                verificationStatus: options.verificationStatus ?? 'verified',
              },
            ],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM employers WHERE id = $1 FOR UPDATE'))
      return {
        rows: [{ verificationStatus: options.verificationStatus ?? 'unverified' }],
        rowCount: 1,
      };
    if (sql.includes('FROM employers') && sql.includes('ORDER BY created_at ASC'))
      return {
        rows: [
          {
            id: employerId,
            name: 'Example Employer',
            domain: 'example.com',
            verificationStatus: options.verificationStatus ?? 'pending',
            createdAt: '2026-12-20T10:00:00.000Z',
            updatedAt: '2026-12-20T10:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    if (sql.includes("team_role IN ('owner', 'admin')")) {
      // Simulate the declared owner/admin filter, and the actor
      // exclusion when the query binds one as $2.
      const rows = members
        .filter((member) => member.teamRole === 'owner' || member.teamRole === 'admin')
        .filter((member) => params.length < 2 || member.userId !== params[1])
        .map((member) => ({ userId: member.userId, teamRole: member.teamRole }));
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('suspended_at IS NOT NULL AS suspended FROM users'))
      return {
        rows: [{ suspended: options.candidateSuspended === true && params[0] !== ownerId }],
        rowCount: 1,
      };
    if (sql.includes('FROM notification_preferences preference'))
      return options.recruiterNotificationsOff
        ? {
            rows: [
              {
                interviewRemindersInAppEnabled: true,
                interviewEmailEnabled: false,
                jobMatchInAppEnabled: true,
                jobMatchEmailEnabled: false,
                applicationInAppEnabled: true,
                applicationEmailEnabled: false,
                recruiterInAppEnabled: false,
                recruiterEmailEnabled: false,
                locale: 'en',
                timeZone: 'Asia/Kolkata',
                quietHoursEnabled: false,
                quietHoursStart: '22:00',
                quietHoursEnd: '07:00',
                digestMode: 'immediate',
                digestTime: '08:00',
                jobMatchThresholdPercent: 70,
                marketingOptIn: false,
              },
            ],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 };
    if (sql.includes('INSERT INTO notification_events')) {
      if (options.failNotificationEnqueue) throw new Error('injected enqueue failure');
      writes.push(sql);
      writeParams.push(params);
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }
    if (sql.includes('FROM employer_postings') && sql.includes('WHERE employer_id = $1'))
      return {
        rows: [
          {
            id: posting.id,
            title: posting.title,
            description: posting.description,
            status: posting.status,
            submittedBySelf: posting.submittedBy === params[1],
            expiresAt: posting.expiresAt,
            createdAt: '2026-12-20T10:00:00.000Z',
            updatedAt: '2026-12-20T10:00:00.000Z',
          },
        ],
        rowCount: 1,
      };
    if (sql.includes('INSERT INTO employer_postings')) {
      posting = {
        id: params[0] as string,
        employerId: params[1] as string,
        title: params[2] as string,
        description: params[3] as string,
        status: 'draft',
        submittedBy: null,
        approvedBy: null,
        expiresAt: null,
      };
      return { rows: [{ id: params[0], status: 'draft' }], rowCount: 1 };
    }
    if (sql.includes('FROM employer_postings WHERE id'))
      return {
        rows: [
          {
            employerId: posting.employerId,
            title: posting.title,
            description: posting.description,
            status: posting.status,
            submittedBy: posting.submittedBy,
            expiresAt: posting.expiresAt,
          },
        ],
        rowCount: 1,
      };
    if (sql.includes('UPDATE employer_postings') && sql.includes('SET title')) {
      writes.push(sql);
      writeParams.push(params);
      posting = {
        ...posting,
        title: params[1] as string,
        description: params[2] as string,
        expiresAt: params[3] ? (params[3] as Date).toISOString() : null,
        status: params[4] as string,
        submittedBy: null,
        approvedBy: null,
      };
      return { rows: [], rowCount: 1 };
    }
    if (sql.includes('UPDATE employer_postings SET status')) {
      writes.push(sql);
      writeParams.push(params);
      posting = {
        ...posting,
        status: params[1] as string,
        submittedBy: params[2] === 'submit' ? (params[3] as string) : posting.submittedBy,
      };
      // Each action stamps a later updated_at, as now() would, so a
      // repeated decision in a later cycle carries a distinct time.
      postingActionCount += 1;
      return {
        rows: [
          { updatedAt: new Date(Date.UTC(2026, 11, 21, 10, postingActionCount)).toISOString() },
        ],
        rowCount: 1,
      };
    }
    if (sql.startsWith('INSERT') || sql.startsWith('UPDATE')) {
      writes.push(sql);
      writeParams.push(params);
    }
    return { rows: [], rowCount: 0 };
  };
  const database = {
    pool: { query, connect: async () => ({ query, release: () => undefined }) },
  } as unknown as Database;
  return { database, writes, writeParams, queries };
}

async function harness(
  options: { recruiterPortalEnabled?: boolean; referralsEnabled?: boolean } & FakeOptions,
) {
  const { database, writes, writeParams, queries } = fakeDatabase(options);
  const app = await createApp(database, origin, async () => true, options);
  const session = await app.inject({ method: 'GET', url: '/api/session', headers: { cookie } });
  const headers = { cookie, origin, 'x-csrf-token': session.json().csrf as string };
  return { app, writes, writeParams, queries, headers };
}

test('recruiter and referral routes refuse while flags are off and write nothing', async () => {
  const { app, writes, queries, headers } = await harness({});
  try {
    const attempts = [
      {
        method: 'POST' as const,
        url: '/api/recruiter/employers',
        payload: { name: 'Example', domain: 'example.com' },
      },
      { method: 'GET' as const, url: '/api/recruiter/candidates' },
      {
        method: 'POST' as const,
        url: '/api/recruiter/candidates/match',
        payload: { employerId, requiredSkills: ['React'] },
      },
      { method: 'GET' as const, url: '/api/recruiter/dashboard' },
      { method: 'GET' as const, url: `/api/recruiter/analytics?employerId=${employerId}` },
      {
        method: 'PUT' as const,
        url: '/api/account/recruiter-consent',
        payload: { discoverable: true },
      },
      { method: 'GET' as const, url: `/api/recruiter/employers/${employerId}/postings` },
      {
        method: 'POST' as const,
        url: `/api/recruiter/employers/${employerId}/postings`,
        payload: { title: 'Example role' },
      },
      {
        method: 'POST' as const,
        url: `/api/recruiter/postings/${employerId}/action`,
        payload: { action: 'submit' },
      },
      {
        method: 'PATCH' as const,
        url: `/api/recruiter/postings/${postingId}`,
        payload: { title: 'Edited role' },
      },
      {
        method: 'POST' as const,
        url: `/api/recruiter/employers/${employerId}/verification-request`,
        payload: {},
      },
      { method: 'GET' as const, url: '/api/admin/employers?status=pending' },
      {
        method: 'POST' as const,
        url: `/api/admin/employers/${employerId}/verification`,
        payload: { decision: 'verified' },
      },
      { method: 'GET' as const, url: '/api/recruiter/invitations' },
      {
        method: 'POST' as const,
        url: '/api/recruiter/invitations',
        payload: { employerId, candidateId: otherId },
      },
      {
        method: 'POST' as const,
        url: `/api/recruiter/invitations/${invitationId}/decision`,
        payload: { action: 'accept' },
      },
      {
        method: 'POST' as const,
        url: `/api/recruiter/invitations/${invitationId}/withdraw`,
        payload: {},
      },
      {
        method: 'POST' as const,
        url: `/api/recruiter/invitations/${invitationId}/pipeline`,
        payload: { stage: 'interview' },
      },
      { method: 'GET' as const, url: '/api/referrals/directory' },
      { method: 'GET' as const, url: '/api/referrals/requests' },
      { method: 'POST' as const, url: '/api/referrals/requests', payload: { referrerId: otherId } },
      {
        method: 'POST' as const,
        url: `/api/referrals/requests/${otherId}/decision`,
        payload: { action: 'accept' },
      },
      {
        method: 'POST' as const,
        url: `/api/referrals/requests/${otherId}/outcome`,
        payload: { outcome: 'applied', confirmed: true },
      },
      {
        method: 'POST' as const,
        url: `/api/recruiter/invitations/${invitationId}/schedule`,
        payload: {
          startsAt: new Date(Date.now() + 86_400_000).toISOString(),
          endsAt: new Date(Date.now() + 90_000_000).toISOString(),
          timeZone: 'Asia/Kolkata',
          format: 'video',
        },
      },
      { method: 'GET' as const, url: `/api/recruiter/invitations/${invitationId}/schedules` },
      {
        method: 'POST' as const,
        url: `/api/recruiter/schedules/${scheduleId}/decision`,
        payload: { action: 'accept' },
      },
      {
        method: 'POST' as const,
        url: `/api/referrals/requests/${otherId}/messages`,
        payload: { body: 'Hello' },
      },
      { method: 'GET' as const, url: `/api/referrals/requests/${otherId}/messages` },
      { method: 'GET' as const, url: `/api/recruiter/employers/${employerId}/members` },
      { method: 'GET' as const, url: `/api/recruiter/employers/${employerId}/audit` },
      { method: 'GET' as const, url: `/api/recruiter/employers/${employerId}/audit/export` },
      {
        method: 'POST' as const,
        url: `/api/recruiter/employers/${employerId}/members`,
        payload: { userId: thirdId, teamRole: 'viewer' },
      },
      {
        method: 'PATCH' as const,
        url: `/api/recruiter/employers/${employerId}/members/${otherId}`,
        payload: { teamRole: 'admin' },
      },
      {
        method: 'DELETE' as const,
        url: `/api/recruiter/employers/${employerId}/members/${otherId}`,
      },
      { method: 'GET' as const, url: `/api/recruiter/employers/${employerId}/member-invitations` },
      {
        method: 'POST' as const,
        url: `/api/recruiter/employers/${employerId}/member-invitations`,
        payload: { userId: thirdId, teamRole: 'viewer' },
      },
      {
        method: 'DELETE' as const,
        url: `/api/recruiter/employers/${employerId}/member-invitations/${invitationId}`,
      },
      { method: 'GET' as const, url: '/api/recruiter/member-invitations' },
      {
        method: 'POST' as const,
        url: `/api/recruiter/member-invitations/${invitationId}/respond`,
        payload: { decision: 'accept' },
      },
      { method: 'GET' as const, url: '/api/referrals/profile' },
      {
        method: 'POST' as const,
        url: '/api/referrals/profile',
        payload: {
          companyName: 'Example',
          companyDomain: 'example.com',
          workEmail: 'person@example.com',
        },
      },
      { method: 'GET' as const, url: '/api/admin/referrers?status=pending' },
      {
        method: 'POST' as const,
        url: `/api/admin/referrers/${ownerId}/verification`,
        payload: { decision: 'verified' },
      },
      {
        method: 'PUT' as const,
        url: '/api/referrals/profile/availability',
        payload: { available: true },
      },
      {
        method: 'POST' as const,
        url: `/api/recruiter/invitations/${invitationId}/messages`,
        payload: { body: 'Hello' },
      },
      { method: 'GET' as const, url: `/api/recruiter/invitations/${invitationId}/messages` },
      { method: 'GET' as const, url: `/api/recruiter/employers/${employerId}/applicants` },
      { method: 'GET' as const, url: `/api/recruiter/employers/${employerId}/profile` },
      {
        method: 'PATCH' as const,
        url: `/api/recruiter/employers/${employerId}/profile`,
        payload: { description: 'Example company profile.' },
      },
    ];
    for (const attempt of attempts) {
      const response = await app.inject({ ...attempt, headers });
      assert.equal(response.statusCode, 403, attempt.url);
    }
    assert.deepEqual(writes, []);
    // Flag-off refuses before the database: no employer, posting, consent or
    // audit query is issued at all (13.16).
    assert.equal(
      queries.some((entry) =>
        /employers|employer_postings|candidate_consents|audit_logs|notification_events|recruiter_invitations|recruiter_interview_schedules|referral_requests|referral_messages|recruiter_messages|employer_members|employer_member_invitations|referrer_profiles/.test(
          entry.sql,
        ),
      ),
      false,
    );
    // Pre-database means pre-session too: with no cookie and no Origin
    // every flagged route still answers the same 403 and issues no query
    // at all (no session lookup, no legal-status read).
    const queriesBefore = queries.length;
    for (const attempt of attempts) {
      const response = await app.inject({ ...attempt });
      assert.equal(response.statusCode, 403, `unauthenticated ${attempt.url}`);
    }
    assert.equal(queries.length, queriesBefore);
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('candidate consent is writable only by the candidate when the flag is on', async () => {
  const { app, writes, writeParams, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const response = await app.inject({
      method: 'PUT',
      url: '/api/account/recruiter-consent',
      headers,
      payload: { discoverable: false },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { discoverable: false });
    // The consent upsert and its audit entry commit in one transaction.
    assert.equal(writes.length, 2);
    assert.match(writes[0]!, /candidate_consents/);
    assert.match(writes[1]!, /INSERT INTO audit_logs/);
    assert.equal(writeParams[1]![3], 'recruiter.consent.update');
    assert.equal(writeParams[1]![1], ownerId);
    assert.deepEqual(JSON.parse(writeParams[1]![6] as string), { discoverable: false });
  } finally {
    await app.close();
  }
});

test('recruiter dashboard is membership-scoped with posting counts only when the flag is on', async () => {
  const { app, writes, queries, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/recruiter/dashboard',
      headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      employers: [
        {
          id: employerId,
          name: 'Example Employer',
          domain: 'example.com',
          verificationStatus: 'verified',
          teamRole: 'admin',
          totalPostings: 6,
          postingsByStatus: {
            draft: 1,
            pendingApproval: 1,
            published: 2,
            paused: 1,
            expired: 1,
            rejected: 0,
          },
        },
      ],
    });
    // No candidate, contact or photo data anywhere in the payload.
    assert.doesNotMatch(JSON.stringify(response.json()), /candidate|contact|photo|email|phone/i);
    const dashboardQuery = queries.find((entry) =>
      entry.sql.includes('LEFT JOIN employer_postings'),
    );
    assert.ok(dashboardQuery);
    assert.match(dashboardQuery.sql, /WHERE m\.user_id = \$1/);
    assert.deepEqual(dashboardQuery.params, [ownerId]);
    assert.doesNotMatch(dashboardQuery.sql, /candidate_consents|profile_photos|users/);
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('employer create and posting writes record audit entries without personal data', async () => {
  const { app, writes, writeParams, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const employer = await app.inject({
      method: 'POST',
      url: '/api/recruiter/employers',
      headers,
      payload: { name: 'Example Employer', domain: 'example.com' },
    });
    assert.equal(employer.statusCode, 201);
    const posting = await app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/postings`,
      headers,
      payload: { title: 'Example role', description: 'Example description' },
    });
    assert.equal(posting.statusCode, 201);
    const action = await app.inject({
      method: 'POST',
      url: `/api/recruiter/postings/${posting.json().id}/action`,
      headers,
      payload: { action: 'submit' },
    });
    assert.equal(action.statusCode, 200);
    assert.deepEqual(action.json(), { id: posting.json().id, status: 'pending_approval' });

    const auditWrites = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.deepEqual(
      auditWrites.map((entry) => entry.params[3]),
      ['employer.create', 'employer.posting.create', 'employer.posting.action'],
    );
    for (const entry of auditWrites) {
      assert.equal(entry.params[1], ownerId);
      assert.equal(entry.params[2], 'candidate');
      // Metadata is identifiers and state only: no employer name/domain,
      // posting text, candidate contact or photo data.
      assert.doesNotMatch(
        entry.params[6] as string,
        /Example|example\.com|contact|photo|email|phone/i,
      );
    }
    assert.deepEqual(JSON.parse(auditWrites[0]!.params[6] as string), {
      verificationStatus: 'unverified',
      teamRole: 'owner',
    });
    assert.deepEqual(JSON.parse(auditWrites[2]!.params[6] as string), {
      employerId,
      action: 'submit',
      from: 'draft',
      to: 'pending_approval',
    });
  } finally {
    await app.close();
  }
});

test('employer domain is stored normalised and non-bare domains are refused', async () => {
  const { app, writes, writeParams, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const created = await app.inject({
      method: 'POST',
      url: '/api/recruiter/employers',
      headers,
      payload: { name: 'Example Employer', domain: ' www.Example.COM. ' },
    });
    assert.equal(created.statusCode, 201);
    const inserts = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO employers'));
    assert.equal(inserts.length, 1);
    assert.equal(inserts[0]!.params[2], 'example.com');

    for (const domain of [
      'example.com/path',
      'https://example.com',
      'exam ple.com',
      'example .com',
      'example.com:8080',
      'person@example.com',
      'example',
      'example..com',
    ]) {
      const refused = await app.inject({
        method: 'POST',
        url: '/api/recruiter/employers',
        headers,
        payload: { name: 'Example Employer', domain },
      });
      assert.equal(refused.statusCode, 400, domain);
    }
    // No refused domain wrote an employer, membership or audit row.
    assert.equal(writes.filter((sql) => sql.includes('INSERT INTO employers')).length, 1);
  } finally {
    await app.close();
  }
});

test('posting list is membership-scoped with no candidate data when the flag is on (13.05/13.06)', async () => {
  const viewer = await harness({ recruiterPortalEnabled: true, teamRole: 'viewer' });
  try {
    const response = await viewer.app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/postings`,
      headers: viewer.headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      employerId,
      items: [
        {
          id: postingId,
          title: 'Example role',
          description: 'Example description',
          status: 'draft',
          submittedBySelf: false,
          expiresAt: null,
          createdAt: '2026-12-20T10:00:00.000Z',
          updatedAt: '2026-12-20T10:00:00.000Z',
        },
      ],
    });
    assert.doesNotMatch(JSON.stringify(response.json()), /candidate|contact|photo|email|phone/i);
    const listQuery = viewer.queries.find((entry) => entry.sql.includes('submittedBySelf'));
    assert.ok(listQuery);
    assert.match(listQuery.sql, /WHERE employer_id = \$1/);
    assert.deepEqual(listQuery.params, [employerId, ownerId]);
    assert.doesNotMatch(listQuery.sql, /candidate_consents|profile_photos|submitted_by AS/);
    assert.deepEqual(viewer.writes, []);
  } finally {
    await viewer.app.close();
  }
  const outsider = await harness({ recruiterPortalEnabled: true, membership: false });
  try {
    const response = await outsider.app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/postings`,
      headers: outsider.headers,
    });
    assert.equal(response.statusCode, 403);
    // A non-member is refused before the postings query itself.
    assert.equal(
      outsider.queries.some((entry) => entry.sql.includes('submittedBySelf')),
      false,
    );
    assert.deepEqual(outsider.writes, []);
  } finally {
    await outsider.app.close();
  }
});

test('posting draft submits, four-eyes blocks self-approval, reject returns to draft (13.05/13.06)', async () => {
  const { app, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const created = await app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/postings`,
      headers,
      payload: { title: 'Draft role', description: 'Draft description' },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().status, 'draft');
    const id = created.json().id as string;
    const act = (action: string) =>
      app.inject({
        method: 'POST',
        url: `/api/recruiter/postings/${id}/action`,
        headers,
        payload: { action },
      });
    // A draft cannot be approved directly.
    assert.equal((await act('approve')).statusCode, 409);
    const submitted = await act('submit');
    assert.deepEqual(submitted.json(), { id, status: 'pending_approval' });
    const list = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/postings`,
      headers,
    });
    assert.equal(list.json().items[0].title, 'Draft role');
    assert.equal(list.json().items[0].submittedBySelf, true);
    // Four-eyes: the submitter cannot approve their own posting, even as
    // an admin of a verified employer.
    assert.equal((await act('approve')).statusCode, 403);
    assert.deepEqual((await act('reject')).json(), { id, status: 'rejected' });
    assert.deepEqual((await act('edit')).json(), { id, status: 'draft' });
  } finally {
    await app.close();
  }
});

test('second approver publishes, then pause, resume and expire follow the lifecycle (13.06)', async () => {
  const { app, headers } = await harness({
    recruiterPortalEnabled: true,
    posting: { status: 'pending_approval', submittedBy: otherId },
  });
  try {
    const act = (action: string) =>
      app.inject({
        method: 'POST',
        url: `/api/recruiter/postings/${postingId}/action`,
        headers,
        payload: { action },
      });
    assert.deepEqual((await act('approve')).json(), { id: postingId, status: 'published' });
    assert.deepEqual((await act('pause')).json(), { id: postingId, status: 'paused' });
    assert.deepEqual((await act('resume')).json(), { id: postingId, status: 'published' });
    assert.deepEqual((await act('expire')).json(), { id: postingId, status: 'expired' });
    // Expired postings never reopen.
    assert.equal((await act('resume')).statusCode, 409);
  } finally {
    await app.close();
  }
  for (const options of [{ verificationStatus: 'pending' }, { teamRole: 'recruiter' }]) {
    const blocked = await harness({
      recruiterPortalEnabled: true,
      posting: { status: 'pending_approval', submittedBy: otherId },
      ...options,
    });
    try {
      const response = await blocked.app.inject({
        method: 'POST',
        url: `/api/recruiter/postings/${postingId}/action`,
        headers: blocked.headers,
        payload: { action: 'approve' },
      });
      // Publishing needs a verified employer and an admin-and-above approver.
      assert.equal(response.statusCode, 403);
    } finally {
      await blocked.app.close();
    }
  }
});

test('posting approve/reject notifies other owners and admins only (12.06)', async () => {
  const members = [
    { userId: ownerId, teamRole: 'admin' },
    { userId: otherId, teamRole: 'owner' },
    { userId: thirdId, teamRole: 'recruiter' },
    { userId: unknownId, teamRole: 'viewer' },
  ];
  const eventsOf = (writes: string[], writeParams: unknown[][]) =>
    writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO notification_events'));

  const approved = await harness({
    recruiterPortalEnabled: true,
    members,
    posting: { status: 'pending_approval', submittedBy: otherId },
  });
  try {
    const act = (action: string) =>
      approved.app.inject({
        method: 'POST',
        url: `/api/recruiter/postings/${postingId}/action`,
        headers: approved.headers,
        payload: { action },
      });
    assert.deepEqual((await act('approve')).json(), { id: postingId, status: 'published' });
    // Only the other owner is notified: not the actor, not the
    // recruiter or viewer members. Identifiers only in the payload.
    let events = eventsOf(approved.writes, approved.writeParams);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.params[1], otherId);
    assert.equal(events[0]!.params[2], 'recruiter');
    assert.equal(events[0]!.params[3], 'recruiter_update');
    assert.deepEqual(JSON.parse(events[0]!.params[5] as string), {
      employerId,
      postingId,
    });
    assert.match(
      events[0]!.params[6] as string,
      new RegExp(`^recruiter:posting:${postingId}:approve:`),
    );
    // Non-decision actions notify nobody.
    assert.equal((await act('pause')).statusCode, 200);
    assert.equal((await act('resume')).statusCode, 200);
    events = eventsOf(approved.writes, approved.writeParams);
    assert.equal(events.length, 1);
  } finally {
    await approved.app.close();
  }

  const rejected = await harness({
    recruiterPortalEnabled: true,
    members,
    posting: { status: 'pending_approval', submittedBy: otherId },
  });
  try {
    const act = (action: string) =>
      rejected.app.inject({
        method: 'POST',
        url: `/api/recruiter/postings/${postingId}/action`,
        headers: rejected.headers,
        payload: { action },
      });
    assert.deepEqual((await act('reject')).json(), { id: postingId, status: 'rejected' });
    // A later cycle (edit back to draft, resubmit, reject again)
    // notifies again with a distinct dedupe key.
    assert.equal((await act('edit')).statusCode, 200);
    assert.equal((await act('submit')).statusCode, 200);
    assert.equal((await act('reject')).statusCode, 200);
    const events = eventsOf(rejected.writes, rejected.writeParams);
    assert.equal(events.length, 2);
    assert.ok(events.every((entry) => entry.params[1] === otherId));
    assert.notEqual(events[0]!.params[6], events[1]!.params[6]);
    assert.match(
      events[1]!.params[6] as string,
      new RegExp(`^recruiter:posting:${postingId}:reject:`),
    );
  } finally {
    await rejected.app.close();
  }

  // Flag off: the decision route refuses before any write, so no
  // notification producer is reachable.
  const off = await harness({
    members,
    posting: { status: 'pending_approval', submittedBy: otherId },
  });
  try {
    const response = await off.app.inject({
      method: 'POST',
      url: `/api/recruiter/postings/${postingId}/action`,
      headers: off.headers,
      payload: { action: 'approve' },
    });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(off.writes, []);
  } finally {
    await off.app.close();
  }
});

test('candidate matching ranks consenting candidates only when the flag is on (13.10)', async () => {
  const { app, writes, queries, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/recruiter/candidates/match',
      headers,
      payload: { employerId, requiredSkills: ['React', 'TypeScript'] },
    });
    assert.equal(response.statusCode, 200);
    const items = response.json().items as Array<Record<string, unknown>>;
    // The caller is never ranked as their own candidate.
    assert.deepEqual(
      items.map((item) => [item.candidateId, item.scorePercent]),
      [[otherId, 100]],
    );
    const matchQuery = queries.find((entry) => entry.sql.includes('FROM candidate_consents c'));
    assert.ok(matchQuery);
    assert.match(matchQuery.sql, /discoverable = true AND c\.withdrawn_at IS NULL/);
    assert.doesNotMatch(matchQuery.sql, /fullName|phone|email|profile_photos/);
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('posting field editing edits draft/rejected/paused back to draft and audits state only (13.07)', async () => {
  const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
  for (const status of ['draft', 'rejected', 'paused']) {
    const { app, writes, writeParams, headers } = await harness({
      recruiterPortalEnabled: true,
      posting: { status, submittedBy: otherId },
    });
    try {
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/recruiter/postings/${postingId}`,
        headers,
        payload: { title: 'Edited role', description: 'Edited description', expiresAt: future },
      });
      assert.equal(response.statusCode, 200, status);
      assert.deepEqual(response.json(), {
        id: postingId,
        employerId,
        title: 'Edited role',
        description: 'Edited description',
        status: 'draft',
        expiresAt: future,
      });
      // The edit clears submitter/approver in the same update, so a
      // rejected or paused posting restarts approval from draft.
      const update = writes.find((sql) => sql.includes('SET title'));
      assert.ok(update);
      assert.match(update, /submitted_by = NULL, approved_by = NULL/);
      const audit = writes
        .map((sql, index) => ({ sql, params: writeParams[index]! }))
        .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
      assert.equal(audit.length, 1);
      assert.equal(audit[0]!.params[3], 'employer.posting.edit');
      assert.deepEqual(JSON.parse(audit[0]!.params[6] as string), {
        employerId,
        from: status,
        to: 'draft',
        fields: ['title', 'description', 'expiresAt'],
      });
      // Audit metadata never carries the posting text.
      assert.doesNotMatch(audit[0]!.params[6] as string, /Edited/);
      // The edited fields are what the scoped list now returns.
      const list = await app.inject({
        method: 'GET',
        url: `/api/recruiter/employers/${employerId}/postings`,
        headers,
      });
      assert.equal(list.json().items[0].title, 'Edited role');
      assert.equal(list.json().items[0].status, 'draft');
      assert.equal(list.json().items[0].expiresAt, future);
      assert.equal(list.json().items[0].submittedBySelf, false);
    } finally {
      await app.close();
    }
  }
  // Partial edit: untouched fields keep their stored values, and a null
  // expiry clears a set one.
  const partial = await harness({
    recruiterPortalEnabled: true,
    posting: { status: 'draft', submittedBy: null },
  });
  try {
    const set = await partial.app.inject({
      method: 'PATCH',
      url: `/api/recruiter/postings/${postingId}`,
      headers: partial.headers,
      payload: { expiresAt: future },
    });
    assert.equal(set.json().title, 'Example role');
    assert.equal(set.json().expiresAt, future);
    const cleared = await partial.app.inject({
      method: 'PATCH',
      url: `/api/recruiter/postings/${postingId}`,
      headers: partial.headers,
      payload: { expiresAt: null },
    });
    assert.equal(cleared.statusCode, 200);
    assert.equal(cleared.json().expiresAt, null);
    assert.equal(cleared.json().description, 'Example description');
  } finally {
    await partial.app.close();
  }
});

test('posting field editing refuses live states, viewers, outsiders and bad input (13.07)', async () => {
  for (const status of ['published', 'pending_approval', 'expired']) {
    const { app, writes, headers } = await harness({
      recruiterPortalEnabled: true,
      posting: { status, submittedBy: otherId },
    });
    try {
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/recruiter/postings/${postingId}`,
        headers,
        payload: { title: 'Edited role' },
      });
      // A live or decided posting is never silently edited.
      assert.equal(response.statusCode, 409, status);
      assert.deepEqual(writes, []);
    } finally {
      await app.close();
    }
  }
  for (const options of [{ teamRole: 'viewer' }, { membership: false }]) {
    const { app, writes, headers } = await harness({
      recruiterPortalEnabled: true,
      posting: { status: 'draft', submittedBy: null },
      ...options,
    });
    try {
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/recruiter/postings/${postingId}`,
        headers,
        payload: { title: 'Edited role' },
      });
      assert.equal(response.statusCode, 403);
      assert.deepEqual(writes, []);
    } finally {
      await app.close();
    }
  }
  const { app, writes, headers } = await harness({
    recruiterPortalEnabled: true,
    posting: { status: 'draft', submittedBy: null },
  });
  try {
    for (const payload of [
      {},
      { title: '   ' },
      { expiresAt: new Date(Date.now() - 86_400_000).toISOString() },
      { expiresAt: 'not-a-date' },
      { title: 'Edited role', status: 'published' },
    ]) {
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/recruiter/postings/${postingId}`,
        headers,
        payload,
      });
      assert.equal(response.statusCode, 400, JSON.stringify(payload));
    }
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('past-expiry postings cannot be approved, paused, resumed or edited back to draft', async () => {
  const past = new Date(Date.now() - 86_400_000).toISOString();
  const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
  // The caller is a second approver (submittedBy is someone else) on a
  // verified employer, so only expiry can refuse these moves.
  for (const [status, action] of [
    ['pending_approval', 'approve'],
    ['pending_approval', 'reject'],
    ['published', 'pause'],
    ['paused', 'resume'],
    ['paused', 'edit'],
    ['draft', 'submit'],
  ] as const) {
    const { app, writes, headers } = await harness({
      recruiterPortalEnabled: true,
      posting: { status, submittedBy: otherId, expiresAt: past },
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/api/recruiter/postings/${postingId}/action`,
        headers,
        payload: { action },
      });
      assert.equal(response.statusCode, 409, `${status} + ${action} past expiry`);
      assert.deepEqual(writes, [], `${status} + ${action} past expiry writes nothing`);
    } finally {
      await app.close();
    }
  }
  // Field editing cannot revive a past-expiry paused posting either, even
  // when the edit itself tries to move the expiry into the future.
  const paused = await harness({
    recruiterPortalEnabled: true,
    posting: { status: 'paused', submittedBy: otherId, expiresAt: past },
  });
  try {
    const response = await paused.app.inject({
      method: 'PATCH',
      url: `/api/recruiter/postings/${postingId}`,
      headers: paused.headers,
      payload: { title: 'Revived role', expiresAt: future },
    });
    assert.equal(response.statusCode, 409);
    assert.deepEqual(paused.writes, []);
  } finally {
    await paused.app.close();
  }
  // Expiring is the one move a past-expiry live-ish posting still allows.
  for (const status of ['pending_approval', 'published', 'paused']) {
    const { app, headers } = await harness({
      recruiterPortalEnabled: true,
      posting: { status, submittedBy: otherId, expiresAt: past },
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: `/api/recruiter/postings/${postingId}/action`,
        headers,
        payload: { action: 'expire' },
      });
      assert.deepEqual(response.json(), { id: postingId, status: 'expired' }, status);
    } finally {
      await app.close();
    }
  }
  // A draft or rejected posting past its expiry may still be edited, so
  // its expiry can be fixed; it then submits and approves normally.
  for (const status of ['draft', 'rejected']) {
    const { app, headers } = await harness({
      recruiterPortalEnabled: true,
      posting: { status, submittedBy: otherId, expiresAt: past },
    });
    try {
      const edited = await app.inject({
        method: 'PATCH',
        url: `/api/recruiter/postings/${postingId}`,
        headers,
        payload: { expiresAt: future },
      });
      assert.equal(edited.statusCode, 200, status);
      assert.equal(edited.json().status, 'draft');
      assert.equal(edited.json().expiresAt, future);
    } finally {
      await app.close();
    }
  }
});

test('posting list and dashboard counts show past-expiry live postings as expired', async () => {
  const past = new Date(Date.now() - 86_400_000).toISOString();
  const future = new Date(Date.now() + 30 * 86_400_000).toISOString();
  for (const [status, expiresAt, expected] of [
    ['pending_approval', past, 'expired'],
    ['published', past, 'expired'],
    ['paused', past, 'expired'],
    ['published', future, 'published'],
    ['published', null, 'published'],
    ['draft', past, 'draft'],
    ['rejected', past, 'rejected'],
  ] as const) {
    const { app, headers } = await harness({
      recruiterPortalEnabled: true,
      posting: { status, submittedBy: otherId, expiresAt },
    });
    try {
      const list = await app.inject({
        method: 'GET',
        url: `/api/recruiter/employers/${employerId}/postings`,
        headers,
      });
      assert.equal(list.statusCode, 200, status);
      assert.equal(list.json().items[0].status, expected, `${status} expiresAt=${expiresAt}`);
      assert.equal(list.json().items[0].expiresAt, expiresAt);
    } finally {
      await app.close();
    }
  }
  const { app, queries, headers } = await harness({
    recruiterPortalEnabled: true,
    dashboardPostings: [
      { status: 'draft', expiresAt: past },
      { status: 'pending_approval', expiresAt: past },
      { status: 'pending_approval', expiresAt: future },
      { status: 'published', expiresAt: past },
      { status: 'published', expiresAt: null },
      { status: 'paused', expiresAt: past },
      { status: 'paused', expiresAt: future },
      { status: 'expired', expiresAt: past },
      { status: 'rejected', expiresAt: past },
    ],
  });
  try {
    const response = await app.inject({ method: 'GET', url: '/api/recruiter/dashboard', headers });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().employers[0].totalPostings, 9);
    assert.deepEqual(response.json().employers[0].postingsByStatus, {
      draft: 1,
      pendingApproval: 1,
      published: 1,
      paused: 1,
      expired: 4,
      rejected: 1,
    });
    // The fake database cannot execute SQL, so the count rule is also
    // pinned on the query text: live-ish buckets exclude past-expiry
    // rows and the expired bucket collects them.
    const dashboardQuery = queries.find((entry) =>
      entry.sql.includes('LEFT JOIN employer_postings'),
    );
    assert.ok(dashboardQuery);
    for (const status of ['pending_approval', 'published', 'paused'])
      assert.match(
        dashboardQuery.sql,
        new RegExp(
          `p\\.status = '${status}'\\s+AND \\(p\\.expires_at IS NULL OR p\\.expires_at > now\\(\\)\\)`,
        ),
        status,
      );
    assert.match(
      dashboardQuery.sql,
      /p\.status IN \('pending_approval', 'published', 'paused'\)\s+AND p\.expires_at <= now\(\)/,
    );
  } finally {
    await app.close();
  }
});

test('employer owner can request verification; illegal states and non-owners cannot (16.06)', async () => {
  const happy = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'owner',
    verificationStatus: 'unverified',
  });
  try {
    const response = await happy.app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/verification-request`,
      headers: happy.headers,
      payload: {},
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { id: employerId, verificationStatus: 'pending' });
    const audit = happy.writes
      .map((sql, index) => ({ sql, params: happy.writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.equal(audit.length, 1);
    assert.equal(audit[0]!.params[3], 'employer.verification.request');
    assert.deepEqual(JSON.parse(audit[0]!.params[6] as string), {
      from: 'unverified',
      to: 'pending',
    });
    assert.ok(happy.writes.some((sql) => sql.includes('UPDATE employers')));
  } finally {
    await happy.app.close();
  }

  const illegal = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'owner',
    verificationStatus: 'verified',
  });
  try {
    const response = await illegal.app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/verification-request`,
      headers: illegal.headers,
      payload: {},
    });
    assert.equal(response.statusCode, 409);
    assert.deepEqual(illegal.writes, []);
  } finally {
    await illegal.app.close();
  }

  // employer:manage is owner-only: a team admin cannot request verification.
  const nonOwner = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'admin',
    verificationStatus: 'unverified',
  });
  try {
    const response = await nonOwner.app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/verification-request`,
      headers: nonOwner.headers,
      payload: {},
    });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(nonOwner.writes, []);
  } finally {
    await nonOwner.app.close();
  }
});

test('admin verification queue and decision notify employer owners and admins (16.06/12.06)', async () => {
  const { app, writes, writeParams, queries, headers } = await harness({
    recruiterPortalEnabled: true,
    role: 'admin',
    verificationStatus: 'pending',
    // The deciding administrator is not a member of this employer
    // (separation of duties); its own admin/recruiter are the recipients.
    members: [
      { userId: otherId, teamRole: 'admin' },
      { userId: thirdId, teamRole: 'recruiter' },
    ],
  });
  try {
    const queue = await app.inject({
      method: 'GET',
      url: '/api/admin/employers?status=pending',
      headers,
    });
    assert.equal(queue.statusCode, 200);
    assert.equal(queue.json().items[0].verificationStatus, 'pending');
    const queueQuery = queries.find((entry) => entry.sql.includes('ORDER BY created_at ASC'));
    assert.deepEqual(queueQuery?.params, ['pending', 50]);

    const decision = await app.inject({
      method: 'POST',
      url: `/api/admin/employers/${employerId}/verification`,
      headers,
      payload: { decision: 'verified' },
    });
    assert.equal(decision.statusCode, 200);
    assert.deepEqual(decision.json(), { id: employerId, verificationStatus: 'verified' });

    const audit = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.equal(audit.length, 1);
    assert.equal(audit[0]!.params[2], 'admin');
    assert.equal(audit[0]!.params[3], 'employer.verification.decision');
    assert.deepEqual(JSON.parse(audit[0]!.params[6] as string), {
      from: 'pending',
      to: 'verified',
    });

    // One recruiter notification per owner/admin recipient, identifiers only.
    const events = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO notification_events'));
    // Members are an admin and a recruiter: only the admin is
    // a recipient, the recruiter member is not notified.
    assert.deepEqual(
      events.map((entry) => entry.params[1]),
      [otherId],
    );
    for (const entry of events) {
      assert.equal(entry.params[2], 'recruiter');
      assert.equal(entry.params[3], 'recruiter_update');
      assert.deepEqual(JSON.parse(entry.params[5] as string), { employerId });
      assert.match(
        entry.params[6] as string,
        new RegExp(`^recruiter:employer:${employerId}:verification:verified:`),
      );
    }
    const deliveries = writes.filter((sql) => sql.includes('INSERT INTO notification_deliveries'));
    assert.equal(deliveries.length, 1);
  } finally {
    await app.close();
  }
});

test('admin decision refuses illegal transitions and non-admins, and honours recruiter preferences', async () => {
  const illegal = await harness({
    recruiterPortalEnabled: true,
    role: 'admin',
    verificationStatus: 'unverified',
  });
  try {
    const response = await illegal.app.inject({
      method: 'POST',
      url: `/api/admin/employers/${employerId}/verification`,
      headers: illegal.headers,
      payload: { decision: 'verified' },
    });
    assert.equal(response.statusCode, 409);
    assert.deepEqual(illegal.writes, []);
  } finally {
    await illegal.app.close();
  }

  const candidate = await harness({
    recruiterPortalEnabled: true,
    role: 'candidate',
    verificationStatus: 'pending',
  });
  try {
    for (const attempt of [
      { method: 'GET' as const, url: '/api/admin/employers' },
      {
        method: 'POST' as const,
        url: `/api/admin/employers/${employerId}/verification`,
        payload: { decision: 'verified' },
      },
    ]) {
      const response = await candidate.app.inject({ ...attempt, headers: candidate.headers });
      assert.equal(response.statusCode, 403, attempt.url);
    }
    assert.deepEqual(candidate.writes, []);
  } finally {
    await candidate.app.close();
  }

  // Verified employers can be suspended; recipients who turned recruiter
  // notifications off on both channels get no event.
  const suspended = await harness({
    recruiterPortalEnabled: true,
    role: 'admin',
    verificationStatus: 'verified',
    recruiterNotificationsOff: true,
    members: [{ userId: otherId, teamRole: 'owner' }],
  });
  try {
    const response = await suspended.app.inject({
      method: 'POST',
      url: `/api/admin/employers/${employerId}/verification`,
      headers: suspended.headers,
      payload: { decision: 'suspended' },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { id: employerId, verificationStatus: 'suspended' });
    assert.equal(
      suspended.writes.some((sql) => sql.includes('INSERT INTO notification_events')),
      false,
    );
    assert.ok(suspended.writes.some((sql) => sql.includes('INSERT INTO audit_logs')));
  } finally {
    await suspended.app.close();
  }
});

test('recruiting analytics aggregates own pipeline stages only when the flag is on (13.14)', async () => {
  const { app, writes, queries, headers } = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'recruiter',
    pipeline: [
      { stage: 'hired', count: 2 },
      { stage: 'interview', count: 1 },
      { stage: 'rejected', count: 1 },
    ],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: `/api/recruiter/analytics?employerId=${employerId}`,
      headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      employerId,
      total: 4,
      byStage: {
        sourced: 0,
        invited: 0,
        screening: 0,
        interview: 1,
        offer: 0,
        hired: 2,
        rejected: 1,
        withdrawn: 0,
      },
      hireRate: 0.5,
    });
    // No candidate identity, contact or photo data anywhere in the payload.
    assert.doesNotMatch(JSON.stringify(response.json()), /candidate|contact|photo|email|phone/i);
    const analyticsQuery = queries.find((entry) =>
      entry.sql.includes('FROM recruiter_invitations'),
    );
    assert.ok(analyticsQuery);
    assert.match(analyticsQuery.sql, /WHERE employer_id = \$1/);
    assert.deepEqual(analyticsQuery.params, [employerId]);
    assert.doesNotMatch(analyticsQuery.sql, /candidate_id|profile_photos|users|email|phone/);
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('recruiting analytics reports an unknown hire rate and refuses viewers and non-members (13.14)', async () => {
  const empty = await harness({ recruiterPortalEnabled: true, teamRole: 'admin', pipeline: [] });
  try {
    const response = await empty.app.inject({
      method: 'GET',
      url: `/api/recruiter/analytics?employerId=${employerId}`,
      headers: empty.headers,
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().total, 0);
    // Unknown stays unknown: an empty pipeline is null, never 0%.
    assert.equal(response.json().hireRate, null);
  } finally {
    await empty.app.close();
  }

  // candidates:search is recruiter and above: a viewer is refused before
  // any pipeline query, and so is a non-member.
  for (const options of [
    { recruiterPortalEnabled: true, teamRole: 'viewer' },
    { recruiterPortalEnabled: true, teamRole: 'admin', membership: false },
  ]) {
    const refused = await harness(options);
    try {
      const response = await refused.app.inject({
        method: 'GET',
        url: `/api/recruiter/analytics?employerId=${employerId}`,
        headers: refused.headers,
      });
      assert.equal(response.statusCode, 403);
      assert.equal(
        refused.queries.some((entry) => entry.sql.includes('FROM recruiter_invitations')),
        false,
      );
      assert.deepEqual(refused.writes, []);
    } finally {
      await refused.app.close();
    }
  }
});

test('candidate confirms a referral outcome forward only, audited in one transaction (14.09)', async () => {
  const { app, writes, writeParams, headers } = await harness({ referralsEnabled: true });
  try {
    const response = await app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${otherId}/outcome`,
      headers,
      payload: { outcome: 'interviewing', confirmed: true },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      id: otherId,
      status: 'introduced',
      outcome: 'interviewing',
    });
    assert.equal(writes.length, 2);
    assert.match(writes[0]!, /UPDATE referral_requests SET outcome/);
    assert.deepEqual(writeParams[0], [otherId, 'interviewing']);
    assert.match(writes[1]!, /INSERT INTO audit_logs/);
    assert.equal(writeParams[1]![3], 'referral.outcome.update');
    assert.equal(writeParams[1]![1], ownerId);
    assert.deepEqual(JSON.parse(writeParams[1]![6] as string), {
      from: 'unknown',
      to: 'interviewing',
    });
  } finally {
    await app.close();
  }
});

test('referral outcome refuses everyone but the candidate owner and illegal moves (14.09)', async () => {
  const cases: Array<{
    options: FakeOptions;
    payload: Record<string, unknown>;
    statusCode: number;
  }> = [
    // The referrer (or anyone else) cannot set or probe the outcome: 404.
    {
      options: { referral: { candidateId: otherId, status: 'introduced', outcome: 'unknown' } },
      payload: { outcome: 'applied', confirmed: true },
      statusCode: 404,
    },
    // No explicit confirmation, or writing `unknown` back: 400, no inference.
    { options: {}, payload: { outcome: 'applied' }, statusCode: 400 },
    { options: {}, payload: { outcome: 'applied', confirmed: false }, statusCode: 400 },
    { options: {}, payload: { outcome: 'unknown', confirmed: true }, statusCode: 400 },
    // Backward, repeated and terminal moves are 409.
    {
      options: { referral: { candidateId: ownerId, status: 'introduced', outcome: 'offer' } },
      payload: { outcome: 'applied', confirmed: true },
      statusCode: 409,
    },
    {
      options: { referral: { candidateId: ownerId, status: 'introduced', outcome: 'applied' } },
      payload: { outcome: 'applied', confirmed: true },
      statusCode: 409,
    },
    {
      options: { referral: { candidateId: ownerId, status: 'completed', outcome: 'hired' } },
      payload: { outcome: 'not_progressed', confirmed: true },
      statusCode: 409,
    },
    // A request that was never accepted cannot record an outcome yet.
    {
      options: { referral: { candidateId: ownerId, status: 'pending', outcome: 'unknown' } },
      payload: { outcome: 'applied', confirmed: true },
      statusCode: 409,
    },
    {
      options: { referral: { candidateId: ownerId, status: 'revoked', outcome: 'unknown' } },
      payload: { outcome: 'applied', confirmed: true },
      statusCode: 409,
    },
  ];
  for (const { options, payload, statusCode } of cases) {
    const refused = await harness({ referralsEnabled: true, ...options });
    try {
      const response = await refused.app.inject({
        method: 'POST',
        url: `/api/referrals/requests/${otherId}/outcome`,
        headers: refused.headers,
        payload,
      });
      assert.equal(response.statusCode, statusCode, JSON.stringify(payload));
      assert.deepEqual(refused.writes, []);
    } finally {
      await refused.app.close();
    }
  }
});

test('verified employer invites a consenting candidate, audited in one transaction (13.11)', async () => {
  const { app, writes, writeParams, queries, headers } = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'recruiter',
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/recruiter/invitations',
      headers,
      payload: { employerId, candidateId: otherId },
    });
    assert.equal(response.statusCode, 201);
    const body = response.json();
    assert.equal(body.employerId, employerId);
    assert.equal(body.candidateId, otherId);
    assert.equal(body.status, 'sent');
    assert.equal(body.pipelineStage, 'invited');
    assert.doesNotMatch(JSON.stringify(body), /contact|photo|email|phone|message/i);
    assert.equal(writes.length, 2);
    assert.match(writes[0]!, /INSERT INTO recruiter_invitations/);
    assert.deepEqual(writeParams[0]!.slice(1), [employerId, otherId]);
    assert.match(writes[1]!, /INSERT INTO audit_logs/);
    assert.equal(writeParams[1]![3], 'recruiter.invitation.create');
    assert.deepEqual(JSON.parse(writeParams[1]![6] as string), {
      employerId,
      candidateId: otherId,
      status: 'sent',
      pipelineStage: 'invited',
    });
    // Consent (plus the suspended-account exclusion) is the only candidate
    // data read: no identity, contact or photo columns are selected.
    const consentQuery = queries.find((entry) =>
      entry.sql.includes('FROM candidate_consents WHERE owner_id'),
    );
    assert.ok(consentQuery);
    assert.match(consentQuery.sql, /suspended_at IS NULL/);
    assert.doesNotMatch(consentQuery.sql, /profile_photos|email|phone/);
    for (const entry of queries.filter((item) => item.sql.includes('recruiter_invitations')))
      assert.doesNotMatch(entry.sql, /profile_photos|email|phone/);
  } finally {
    await app.close();
  }
});

test('invitation creation refuses non-consenting candidates, duplicates and unqualified employers (13.11)', async () => {
  const cases: Array<{ options: FakeOptions; candidateId: string; statusCode: number }> = [
    // Non-consenting, withdrawn and unknown candidates are one plain 404.
    { options: { consent: 'not-discoverable' }, candidateId: otherId, statusCode: 404 },
    { options: { consent: 'withdrawn' }, candidateId: otherId, statusCode: 404 },
    { options: { consent: 'missing' }, candidateId: otherId, statusCode: 404 },
    { options: { existingInvitation: true }, candidateId: otherId, statusCode: 409 },
    { options: {}, candidateId: ownerId, statusCode: 400 },
    { options: { verificationStatus: 'pending' }, candidateId: otherId, statusCode: 403 },
    { options: { teamRole: 'viewer' }, candidateId: otherId, statusCode: 403 },
    { options: { membership: false }, candidateId: otherId, statusCode: 403 },
  ];
  for (const { options, candidateId, statusCode } of cases) {
    const refused = await harness({ recruiterPortalEnabled: true, ...options });
    try {
      const response = await refused.app.inject({
        method: 'POST',
        url: '/api/recruiter/invitations',
        headers: refused.headers,
        payload: { employerId, candidateId },
      });
      assert.equal(response.statusCode, statusCode, JSON.stringify(options));
      assert.deepEqual(refused.writes, []);
    } finally {
      await refused.app.close();
    }
  }
});

test('candidate accepts into screening, then the pipeline advances without skipping (13.11/13.12)', async () => {
  const { app, writes, writeParams, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const accept = await app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/decision`,
      headers,
      payload: { action: 'accept' },
    });
    assert.equal(accept.statusCode, 200);
    assert.deepEqual(accept.json(), {
      id: invitationId,
      status: 'accepted',
      pipelineStage: 'screening',
    });
    // Skipping screening -> offer is illegal and writes nothing.
    const skip = await app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      headers,
      payload: { stage: 'offer' },
    });
    assert.equal(skip.statusCode, 409);
    const interview = await app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      headers,
      payload: { stage: 'interview' },
    });
    assert.equal(interview.statusCode, 200);
    assert.deepEqual(interview.json(), {
      id: invitationId,
      status: 'accepted',
      pipelineStage: 'interview',
    });
    const audit = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.deepEqual(
      audit.map((entry) => entry.params[3]),
      ['recruiter.invitation.decision', 'recruiter.invitation.pipeline'],
    );
    assert.deepEqual(JSON.parse(audit[0]!.params[6] as string), {
      employerId,
      candidateId: ownerId,
      action: 'accept',
      from: 'sent',
      to: 'accepted',
      fromStage: 'invited',
      toStage: 'screening',
    });
    assert.deepEqual(JSON.parse(audit[1]!.params[6] as string), {
      employerId,
      candidateId: ownerId,
      status: 'accepted',
      fromStage: 'screening',
      toStage: 'interview',
    });
    for (const entry of audit)
      assert.doesNotMatch(entry.params[6] as string, /contact|photo|email|phone/i);
  } finally {
    await app.close();
  }
});

test('candidate decline withdraws the pipeline stage; only the candidate can decide (13.11)', async () => {
  const declined = await harness({ recruiterPortalEnabled: true });
  try {
    const response = await declined.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/decision`,
      headers: declined.headers,
      payload: { action: 'decline' },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      id: invitationId,
      status: 'declined',
      pipelineStage: 'withdrawn',
    });
  } finally {
    await declined.app.close();
  }

  // The employer side (or anyone who is not the invited candidate) gets a
  // plain 404 and cannot decide or probe the invitation.
  const other = await harness({
    recruiterPortalEnabled: true,
    invitation: { employerId, candidateId: otherId, status: 'sent', pipelineStage: 'invited' },
  });
  try {
    const response = await other.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/decision`,
      headers: other.headers,
      payload: { action: 'accept' },
    });
    assert.equal(response.statusCode, 404);
    assert.deepEqual(other.writes, []);
  } finally {
    await other.app.close();
  }
});

test('employer withdraws a sent or accepted invitation; illegal invitation moves are 409 (13.11/13.12)', async () => {
  const withdrawn = await harness({
    recruiterPortalEnabled: true,
    invitation: {
      employerId,
      candidateId: otherId,
      status: 'accepted',
      pipelineStage: 'interview',
    },
  });
  try {
    const response = await withdrawn.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/withdraw`,
      headers: withdrawn.headers,
      payload: {},
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      id: invitationId,
      status: 'withdrawn',
      pipelineStage: 'withdrawn',
    });
    const audit = withdrawn.writes
      .map((sql, index) => ({ sql, params: withdrawn.writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.equal(audit.length, 1);
    assert.equal(audit[0]!.params[3], 'recruiter.invitation.withdraw');
    assert.deepEqual(JSON.parse(audit[0]!.params[6] as string), {
      employerId,
      candidateId: otherId,
      from: 'accepted',
      to: 'withdrawn',
      fromStage: 'interview',
      toStage: 'withdrawn',
    });
  } finally {
    await withdrawn.app.close();
  }

  const cases: Array<{
    options: FakeOptions;
    url: string;
    payload: Record<string, unknown>;
    statusCode: number;
  }> = [
    // Deciding an already-accepted invitation.
    {
      options: {
        invitation: {
          employerId,
          candidateId: ownerId,
          status: 'accepted',
          pipelineStage: 'screening',
        },
      },
      url: `/api/recruiter/invitations/${invitationId}/decision`,
      payload: { action: 'decline' },
      statusCode: 409,
    },
    // Withdrawing a declined invitation.
    {
      options: {
        invitation: {
          employerId,
          candidateId: otherId,
          status: 'declined',
          pipelineStage: 'withdrawn',
        },
      },
      url: `/api/recruiter/invitations/${invitationId}/withdraw`,
      payload: {},
      statusCode: 409,
    },
    // Pipeline moves need an accepted invitation.
    {
      options: {
        invitation: { employerId, candidateId: otherId, status: 'sent', pipelineStage: 'invited' },
      },
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      payload: { stage: 'screening' },
      statusCode: 409,
    },
    // Hired is terminal.
    {
      options: {
        invitation: {
          employerId,
          candidateId: otherId,
          status: 'accepted',
          pipelineStage: 'hired',
        },
      },
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      payload: { stage: 'rejected' },
      statusCode: 409,
    },
    // sourced/invited/withdrawn are not settable through the pipeline route.
    {
      options: {
        invitation: {
          employerId,
          candidateId: otherId,
          status: 'accepted',
          pipelineStage: 'screening',
        },
      },
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      payload: { stage: 'withdrawn' },
      statusCode: 400,
    },
    // A viewer cannot move the pipeline or withdraw.
    {
      options: {
        teamRole: 'viewer',
        invitation: {
          employerId,
          candidateId: otherId,
          status: 'accepted',
          pipelineStage: 'screening',
        },
      },
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      payload: { stage: 'interview' },
      statusCode: 403,
    },
    {
      options: {
        teamRole: 'viewer',
        invitation: { employerId, candidateId: otherId, status: 'sent', pipelineStage: 'invited' },
      },
      url: `/api/recruiter/invitations/${invitationId}/withdraw`,
      payload: {},
      statusCode: 403,
    },
    // Unknown invitation.
    {
      options: { invitation: null },
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      payload: { stage: 'interview' },
      statusCode: 404,
    },
  ];
  for (const { options, url, payload, statusCode } of cases) {
    const refused = await harness({ recruiterPortalEnabled: true, ...options });
    try {
      const response = await refused.app.inject({
        method: 'POST',
        url,
        headers: refused.headers,
        payload,
      });
      assert.equal(response.statusCode, statusCode, `${url} ${JSON.stringify(payload)}`);
      assert.deepEqual(refused.writes, []);
    } finally {
      await refused.app.close();
    }
  }
});

test('recruiter scheduling proposes only for accepted invitations and candidate decides', async () => {
  const startsAt = new Date(Date.now() + 86_400_000);
  const endsAt = new Date(startsAt.getTime() + 3_600_000);
  const payload = {
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    timeZone: 'Asia/Kolkata',
    format: 'video',
    details: 'Participant-only meeting details',
  };
  const accepted = {
    employerId,
    candidateId: otherId,
    status: 'accepted',
    pipelineStage: 'screening',
  };
  const proposed = await harness({ recruiterPortalEnabled: true, invitation: accepted });
  try {
    const response = await proposed.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/schedule`,
      headers: proposed.headers,
      payload,
    });
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().status, 'proposed');
    assert.equal(response.json().candidateId, otherId);
    // Audit metadata never carries the participant-only details.
    assert.equal(
      proposed.writeParams.some((params) =>
        params.some(
          (value) =>
            typeof value === 'string' &&
            value.includes('recruiter.schedule.propose') &&
            value.includes('Participant-only'),
        ),
      ),
      false,
    );
    const past = await proposed.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/schedule`,
      headers: proposed.headers,
      payload: {
        ...payload,
        startsAt: new Date(Date.now() - 3_600_000).toISOString(),
        endsAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    });
    assert.equal(past.statusCode, 400);
  } finally {
    await proposed.app.close();
  }

  const tooEarly = await harness({
    recruiterPortalEnabled: true,
    invitation: { ...accepted, pipelineStage: 'invited' },
  });
  try {
    const response = await tooEarly.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/schedule`,
      headers: tooEarly.headers,
      payload,
    });
    assert.equal(response.statusCode, 409);
  } finally {
    await tooEarly.app.close();
  }

  const schedule = {
    invitationId,
    employerId,
    candidateId: ownerId,
    status: 'proposed',
    startsAt: startsAt.toISOString(),
  };
  const candidate = await harness({
    recruiterPortalEnabled: true,
    schedule,
    invitation: { ...accepted, candidateId: ownerId },
  });
  try {
    const response = await candidate.app.inject({
      method: 'POST',
      url: `/api/recruiter/schedules/${scheduleId}/decision`,
      headers: candidate.headers,
      payload: { action: 'accept' },
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { id: scheduleId, status: 'confirmed' });
  } finally {
    await candidate.app.close();
  }

  const employer = await harness({
    recruiterPortalEnabled: true,
    schedule: { ...schedule, candidateId: otherId },
  });
  try {
    const accept = await employer.app.inject({
      method: 'POST',
      url: `/api/recruiter/schedules/${scheduleId}/decision`,
      headers: employer.headers,
      payload: { action: 'accept' },
    });
    assert.equal(accept.statusCode, 403);
    const cancel = await employer.app.inject({
      method: 'POST',
      url: `/api/recruiter/schedules/${scheduleId}/decision`,
      headers: employer.headers,
      payload: { action: 'cancel' },
    });
    assert.equal(cancel.statusCode, 200);
    assert.equal(cancel.json().status, 'cancelled');
  } finally {
    await employer.app.close();
  }

  const outsider = await harness({
    recruiterPortalEnabled: true,
    membership: false,
    schedule: { ...schedule, candidateId: otherId },
  });
  try {
    const response = await outsider.app.inject({
      method: 'POST',
      url: `/api/recruiter/schedules/${scheduleId}/decision`,
      headers: outsider.headers,
      payload: { action: 'cancel' },
    });
    assert.equal(response.statusCode, 404);
  } finally {
    await outsider.app.close();
  }
});

test('referral messaging is participant-only after acceptance and revocation deletes it', async () => {
  const open = await harness({ referralsEnabled: true });
  try {
    const sent = await open.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${otherId}/messages`,
      headers: open.headers,
      payload: { body: 'Thank you for the introduction.' },
    });
    assert.equal(sent.statusCode, 201);
    assert.equal(sent.json().mine, true);
    assert.equal('senderId' in sent.json(), false);
    const paid = await open.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${otherId}/messages`,
      headers: open.headers,
      payload: { body: 'I will pay a referral fee for this.' },
    });
    assert.equal(paid.statusCode, 403);
    const list = await open.app.inject({
      method: 'GET',
      url: `/api/referrals/requests/${otherId}/messages`,
      headers: open.headers,
    });
    assert.equal(list.statusCode, 200);
    assert.deepEqual(list.json(), { items: [] });
    const revoke = await open.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${otherId}/decision`,
      headers: open.headers,
      payload: { action: 'revoke' },
    });
    assert.equal(revoke.statusCode, 200);
    assert.equal(
      open.queries.some((entry) => entry.sql.includes('DELETE FROM referral_messages')),
      true,
    );
  } finally {
    await open.app.close();
  }

  const pending = await harness({
    referralsEnabled: true,
    referral: { candidateId: ownerId, status: 'pending', outcome: 'unknown' },
  });
  try {
    const response = await pending.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${otherId}/messages`,
      headers: pending.headers,
      payload: { body: 'Hello' },
    });
    assert.equal(response.statusCode, 409);
  } finally {
    await pending.app.close();
  }

  const outsider = await harness({
    referralsEnabled: true,
    referral: {
      candidateId: otherId,
      referrerId: '88888888-8888-4888-8888-888888888888',
      status: 'introduced',
      outcome: 'unknown',
    },
  });
  try {
    const response = await outsider.app.inject({
      method: 'GET',
      url: `/api/referrals/requests/${otherId}/messages`,
      headers: outsider.headers,
    });
    assert.equal(response.statusCode, 404);
  } finally {
    await outsider.app.close();
  }
});

test('team permissions management is admin-gated, owner-guarded and audited', async () => {
  const { app, writes, writeParams, headers } = await harness({ recruiterPortalEnabled: true });
  try {
    const list = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/members`,
      headers,
    });
    assert.equal(list.statusCode, 200);
    assert.deepEqual(
      list
        .json()
        .items.map((item: { userId: string; teamRole: string }) => [item.userId, item.teamRole]),
      [
        [ownerId, 'admin'],
        [otherId, 'recruiter'],
      ],
    );
    // Identifiers and roles only: no name, contact or photo data.
    assert.doesNotMatch(JSON.stringify(list.json()), /name|email|phone|photo|contact/i);

    const added = await app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/members`,
      headers,
      payload: { userId: thirdId, teamRole: 'viewer' },
    });
    assert.equal(added.statusCode, 201);
    assert.deepEqual(added.json(), { employerId, userId: thirdId, teamRole: 'viewer' });

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/members`,
      headers,
      payload: { userId: thirdId, teamRole: 'admin' },
    });
    assert.equal(duplicate.statusCode, 409);

    const unknown = await app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/members`,
      headers,
      payload: { userId: unknownId, teamRole: 'viewer' },
    });
    assert.equal(unknown.statusCode, 404);

    // An admin cannot grant the owner role.
    const grantOwner = await app.inject({
      method: 'PATCH',
      url: `/api/recruiter/employers/${employerId}/members/${thirdId}`,
      headers,
      payload: { teamRole: 'owner' },
    });
    assert.equal(grantOwner.statusCode, 403);

    const promoted = await app.inject({
      method: 'PATCH',
      url: `/api/recruiter/employers/${employerId}/members/${thirdId}`,
      headers,
      payload: { teamRole: 'recruiter' },
    });
    assert.equal(promoted.statusCode, 200);
    assert.equal(promoted.json().teamRole, 'recruiter');

    const missing = await app.inject({
      method: 'PATCH',
      url: `/api/recruiter/employers/${employerId}/members/${unknownId}`,
      headers,
      payload: { teamRole: 'viewer' },
    });
    assert.equal(missing.statusCode, 404);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/recruiter/employers/${employerId}/members/${thirdId}`,
      headers,
    });
    assert.equal(removed.statusCode, 200);
    assert.deepEqual(removed.json(), { employerId, userId: thirdId, removed: true });

    const auditWrites = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.deepEqual(
      auditWrites.map((entry) => entry.params[3]),
      ['employer.member.add', 'employer.member.role', 'employer.member.remove'],
    );
    for (const entry of auditWrites) {
      assert.equal(entry.params[1], ownerId);
      assert.doesNotMatch(entry.params[6] as string, /name|email|phone|photo|contact/i);
    }
    assert.deepEqual(JSON.parse(auditWrites[1]!.params[6] as string), {
      userId: thirdId,
      from: 'viewer',
      to: 'recruiter',
    });
  } finally {
    await app.close();
  }

  // A viewer cannot manage the team, and a non-member cannot either.
  for (const options of [
    { members: [{ userId: ownerId, teamRole: 'viewer' }] },
    { membership: false },
  ]) {
    const gated = await harness({ recruiterPortalEnabled: true, ...options });
    try {
      const response = await gated.app.inject({
        method: 'GET',
        url: `/api/recruiter/employers/${employerId}/members`,
        headers: gated.headers,
      });
      assert.equal(response.statusCode, 403);
      assert.deepEqual(gated.writes, []);
    } finally {
      await gated.app.close();
    }
  }
});

test('only an owner changes owner membership and the last owner stays', async () => {
  const admin = await harness({
    recruiterPortalEnabled: true,
    members: [
      { userId: ownerId, teamRole: 'admin' },
      { userId: otherId, teamRole: 'owner' },
    ],
  });
  try {
    const demote = await admin.app.inject({
      method: 'PATCH',
      url: `/api/recruiter/employers/${employerId}/members/${otherId}`,
      headers: admin.headers,
      payload: { teamRole: 'admin' },
    });
    assert.equal(demote.statusCode, 403);
    const remove = await admin.app.inject({
      method: 'DELETE',
      url: `/api/recruiter/employers/${employerId}/members/${otherId}`,
      headers: admin.headers,
    });
    assert.equal(remove.statusCode, 403);
    assert.deepEqual(admin.writes, []);
  } finally {
    await admin.app.close();
  }

  const lastOwner = await harness({
    recruiterPortalEnabled: true,
    members: [{ userId: ownerId, teamRole: 'owner' }],
  });
  try {
    const demote = await lastOwner.app.inject({
      method: 'PATCH',
      url: `/api/recruiter/employers/${employerId}/members/${ownerId}`,
      headers: lastOwner.headers,
      payload: { teamRole: 'admin' },
    });
    assert.equal(demote.statusCode, 409);
    const remove = await lastOwner.app.inject({
      method: 'DELETE',
      url: `/api/recruiter/employers/${employerId}/members/${ownerId}`,
      headers: lastOwner.headers,
    });
    assert.equal(remove.statusCode, 409);
    assert.deepEqual(lastOwner.writes, []);
  } finally {
    await lastOwner.app.close();
  }

  const twoOwners = await harness({
    recruiterPortalEnabled: true,
    members: [
      { userId: ownerId, teamRole: 'owner' },
      { userId: otherId, teamRole: 'owner' },
    ],
  });
  try {
    const demote = await twoOwners.app.inject({
      method: 'PATCH',
      url: `/api/recruiter/employers/${employerId}/members/${otherId}`,
      headers: twoOwners.headers,
      payload: { teamRole: 'admin' },
    });
    assert.equal(demote.statusCode, 200);
    const grant = await twoOwners.app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/members`,
      headers: twoOwners.headers,
      payload: { userId: thirdId, teamRole: 'owner' },
    });
    assert.equal(grant.statusCode, 201);
  } finally {
    await twoOwners.app.close();
  }

  const full = await harness({
    recruiterPortalEnabled: true,
    members: [
      { userId: ownerId, teamRole: 'admin' },
      ...Array.from({ length: 99 }, (_, index) => ({
        userId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
        teamRole: 'viewer',
      })),
    ],
  });
  try {
    const response = await full.app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/members`,
      headers: full.headers,
      payload: { userId: thirdId, teamRole: 'viewer' },
    });
    assert.equal(response.statusCode, 409);
  } finally {
    await full.app.close();
  }
});

test('referral availability is owner-only and gated on verification and capacity', async () => {
  const { app, writes, writeParams, headers } = await harness({ referralsEnabled: true });
  try {
    const profile = await app.inject({ method: 'GET', url: '/api/referrals/profile', headers });
    assert.equal(profile.statusCode, 200);
    assert.equal(profile.json().profile.ownerId, ownerId);
    assert.equal(profile.json().profile.available, false);
    assert.equal(profile.json().profile.openRequests, 1);
    assert.equal(profile.json().profile.canSignal, true);

    const on = await app.inject({
      method: 'PUT',
      url: '/api/referrals/profile/availability',
      headers,
      payload: { available: true },
    });
    assert.equal(on.statusCode, 200);
    assert.equal(on.json().profile.available, true);
    const auditWrites = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.deepEqual(
      auditWrites.map((entry) => entry.params[3]),
      ['referral.availability.update'],
    );
    assert.deepEqual(JSON.parse(auditWrites[0]!.params[6] as string), { available: true });
  } finally {
    await app.close();
  }

  const missing = await harness({ referralsEnabled: true, referrerProfile: null });
  try {
    const profile = await missing.app.inject({
      method: 'GET',
      url: '/api/referrals/profile',
      headers: missing.headers,
    });
    assert.equal(profile.statusCode, 200);
    assert.deepEqual(profile.json(), { profile: null });
    const update = await missing.app.inject({
      method: 'PUT',
      url: '/api/referrals/profile/availability',
      headers: missing.headers,
      payload: { available: false },
    });
    assert.equal(update.statusCode, 404);
  } finally {
    await missing.app.close();
  }

  // Unverified or at capacity: turning on is 409, turning off always works.
  for (const referrerProfile of [
    {
      verificationStatus: 'pending',
      associationVerified: true,
      available: false,
      openRequests: '0',
    },
    {
      verificationStatus: 'verified',
      associationVerified: false,
      available: false,
      openRequests: '0',
    },
    {
      verificationStatus: 'verified',
      associationVerified: true,
      available: true,
      openRequests: '5',
    },
  ]) {
    const gated = await harness({ referralsEnabled: true, referrerProfile });
    try {
      const profile = await gated.app.inject({
        method: 'GET',
        url: '/api/referrals/profile',
        headers: gated.headers,
      });
      assert.equal(profile.json().profile.canSignal, false);
      const on = await gated.app.inject({
        method: 'PUT',
        url: '/api/referrals/profile/availability',
        headers: gated.headers,
        payload: { available: true },
      });
      assert.equal(on.statusCode, 409);
      const off = await gated.app.inject({
        method: 'PUT',
        url: '/api/referrals/profile/availability',
        headers: gated.headers,
        payload: { available: false },
      });
      assert.equal(off.statusCode, 200);
      assert.equal(off.json().profile.available, false);
    } finally {
      await gated.app.close();
    }
  }
});

test('referrer claim stores only the work email domain and starts pending', async () => {
  const { app, writes, writeParams, headers } = await harness({
    referralsEnabled: true,
    referrerProfile: null,
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/referrals/profile',
      headers,
      payload: {
        companyName: 'Example Employer',
        companyDomain: 'www.Example.com',
        workEmail: 'person@example.com',
      },
    });
    assert.equal(response.statusCode, 201);
    const profile = response.json().profile;
    assert.equal(profile.verificationStatus, 'pending');
    assert.equal(profile.associationVerified, false);
    assert.equal(profile.available, false);
    assert.equal(profile.workEmailDomain, 'example.com');
    assert.equal(JSON.stringify(writeParams).includes('person@example.com'), false);
    const audit = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.deepEqual(
      audit.map((entry) => entry.params[3]),
      ['referral.verification.request'],
    );
    assert.deepEqual(JSON.parse(audit[0]!.params[6] as string), { from: 'none', to: 'pending' });
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/referrals/profile',
      headers,
      payload: {
        companyName: 'Example',
        companyDomain: 'https://example.com/path',
        workEmail: 'person@example.com',
      },
    });
    assert.equal(invalid.statusCode, 400);
  } finally {
    await app.close();
  }

  const verified = await harness({ referralsEnabled: true });
  try {
    const response = await verified.app.inject({
      method: 'POST',
      url: '/api/referrals/profile',
      headers: verified.headers,
      payload: {
        companyName: 'Other',
        companyDomain: 'other.example',
        workEmail: 'person@other.example',
      },
    });
    assert.equal(response.statusCode, 409);
  } finally {
    await verified.app.close();
  }
});

test('admin referrer decision verifies association only on domain match', async () => {
  const pending = {
    verificationStatus: 'pending',
    associationVerified: false,
    available: false,
    openRequests: '0',
  };
  const matched = await harness({
    referralsEnabled: true,
    role: 'admin',
    referrerProfile: pending,
  });
  try {
    const queue = await matched.app.inject({
      method: 'GET',
      url: '/api/admin/referrers?status=pending',
      headers: matched.headers,
    });
    assert.equal(queue.statusCode, 200);
    assert.equal(queue.json().referrers[0].workEmailDomain, 'example.com');
    const decision = await matched.app.inject({
      method: 'POST',
      url: `/api/admin/referrers/${otherId}/verification`,
      headers: matched.headers,
      payload: { decision: 'verified' },
    });
    assert.equal(decision.statusCode, 200);
    assert.deepEqual(decision.json(), {
      ownerId: otherId,
      verificationStatus: 'verified',
      associationVerified: true,
    });
    const audit = matched.writes
      .map((sql, index) => ({ sql, params: matched.writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.deepEqual(
      audit.map((entry) => entry.params[3]),
      ['referral.verification.decision'],
    );
  } finally {
    await matched.app.close();
  }

  const mismatched = await harness({
    referralsEnabled: true,
    role: 'admin',
    referrerProfile: { ...pending, workEmailDomain: 'other.example' },
  });
  try {
    const decision = await mismatched.app.inject({
      method: 'POST',
      url: `/api/admin/referrers/${otherId}/verification`,
      headers: mismatched.headers,
      payload: { decision: 'verified' },
    });
    assert.equal(decision.json().associationVerified, false);
    const illegal = await mismatched.app.inject({
      method: 'POST',
      url: `/api/admin/referrers/${otherId}/verification`,
      headers: mismatched.headers,
      payload: { decision: 'rejected' },
    });
    assert.equal(illegal.statusCode, 409);
  } finally {
    await mismatched.app.close();
  }

  const candidate = await harness({ referralsEnabled: true, referrerProfile: pending });
  try {
    const queue = await candidate.app.inject({
      method: 'GET',
      url: '/api/admin/referrers',
      headers: candidate.headers,
    });
    assert.equal(queue.statusCode, 403);
  } finally {
    await candidate.app.close();
  }
});

test('separation of duties: an admin cannot verify their own employer or referrer profile', async () => {
  // Default members include the caller: deciding this employer's
  // verification would be self-verification, whatever the team role.
  const employer = await harness({
    recruiterPortalEnabled: true,
    role: 'admin',
    verificationStatus: 'pending',
  });
  try {
    const response = await employer.app.inject({
      method: 'POST',
      url: `/api/admin/employers/${employerId}/verification`,
      headers: employer.headers,
      payload: { decision: 'verified' },
    });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(employer.writes, []);
  } finally {
    await employer.app.close();
  }

  const referrer = await harness({
    referralsEnabled: true,
    role: 'admin',
    referrerProfile: {
      verificationStatus: 'pending',
      associationVerified: false,
      available: false,
      openRequests: '0',
    },
  });
  try {
    const response = await referrer.app.inject({
      method: 'POST',
      url: `/api/admin/referrers/${ownerId}/verification`,
      headers: referrer.headers,
      payload: { decision: 'verified' },
    });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(referrer.writes, []);
  } finally {
    await referrer.app.close();
  }
});

test('referral request list is participant-scoped with no other-party identity (14.04)', async () => {
  const item = {
    id: invitationId,
    role: 'candidate',
    status: 'pending',
    outcome: 'unknown',
    message: 'Please consider my application.',
    companyName: 'Example Employer',
    candidateConsented: true,
    referrerConsented: false,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  const { app, queries, headers } = await harness({
    referralsEnabled: true,
    referralList: [item],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/referrals/requests',
      headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { items: [item] });
    const list = queries.find((entry) =>
      entry.sql.includes('LEFT JOIN referrer_profiles p ON p.owner_id = r.referrer_id'),
    );
    assert.ok(list);
    assert.deepEqual(list.params, [ownerId]);
    assert.match(list.sql, /r\.candidate_id = \$1 OR r\.referrer_id = \$1/);
    assert.match(list.sql, /LIMIT 100/);
    // No candidate/referrer account id, name, photo or contact column is read.
    assert.doesNotMatch(list.sql, /candidate_id AS|referrer_id AS|email|photo|full_name/);
  } finally {
    await app.close();
  }
});

test('candidate sends a referral request only to a verified available referrer (14.04)', async () => {
  const available = await harness({
    referralsEnabled: true,
    referrerProfile: {
      verificationStatus: 'verified',
      associationVerified: true,
      available: true,
      openRequests: '1',
    },
  });
  try {
    const created = await available.app.inject({
      method: 'POST',
      url: '/api/referrals/requests',
      headers: available.headers,
      payload: { referrerId: otherId, message: 'Please consider my application.' },
    });
    assert.equal(created.statusCode, 201);
    assert.equal(created.json().status, 'pending');
    const self = await available.app.inject({
      method: 'POST',
      url: '/api/referrals/requests',
      headers: available.headers,
      payload: { referrerId: ownerId },
    });
    assert.equal(self.statusCode, 400);
  } finally {
    await available.app.close();
  }

  const unavailable = await harness({ referralsEnabled: true });
  try {
    const refused = await unavailable.app.inject({
      method: 'POST',
      url: '/api/referrals/requests',
      headers: unavailable.headers,
      payload: { referrerId: otherId, message: 'Please consider my application.' },
    });
    assert.equal(refused.statusCode, 403);
    assert.equal(
      unavailable.writes.some((sql) => sql.includes('INSERT INTO referral_requests')),
      false,
    );
  } finally {
    await unavailable.app.close();
  }
});

test('only the referrer accepts or declines; the candidate withdraws (14.07)', async () => {
  const asReferrer = await harness({
    referralsEnabled: true,
    referral: {
      candidateId: otherId,
      referrerId: ownerId,
      status: 'pending',
      outcome: 'unknown',
    },
  });
  try {
    const accepted = await asReferrer.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: asReferrer.headers,
      payload: { action: 'accept' },
    });
    assert.equal(accepted.statusCode, 200);
    assert.deepEqual(accepted.json(), { id: invitationId, status: 'accepted' });
    const declined = await asReferrer.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: asReferrer.headers,
      payload: { action: 'decline' },
    });
    assert.equal(declined.statusCode, 200);
    assert.deepEqual(declined.json(), { id: invitationId, status: 'declined' });
  } finally {
    await asReferrer.app.close();
  }

  const asCandidate = await harness({
    referralsEnabled: true,
    referral: {
      candidateId: ownerId,
      referrerId: otherId,
      status: 'pending',
      outcome: 'unknown',
    },
  });
  try {
    const selfAccept = await asCandidate.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: asCandidate.headers,
      payload: { action: 'accept' },
    });
    assert.equal(selfAccept.statusCode, 403);
    const withdrawn = await asCandidate.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: asCandidate.headers,
      payload: { action: 'withdraw' },
    });
    assert.equal(withdrawn.statusCode, 200);
    assert.deepEqual(withdrawn.json(), { id: invitationId, status: 'withdrawn' });
  } finally {
    await asCandidate.app.close();
  }

  const outsider = await harness({
    referralsEnabled: true,
    referral: {
      candidateId: otherId,
      referrerId: thirdId,
      status: 'pending',
      outcome: 'unknown',
    },
  });
  try {
    const refused = await outsider.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: outsider.headers,
      payload: { action: 'accept' },
    });
    assert.equal(refused.statusCode, 404);
  } finally {
    await outsider.app.close();
  }
});

test('applicant review shows consent-gated skills and no identity when the flag is on (13.08)', async () => {
  const { app, writes, queries, headers } = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'recruiter',
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/applicants`,
      headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      employerId,
      items: [
        {
          id: invitationId,
          candidateId: otherId,
          status: 'accepted',
          pipelineStage: 'screening',
          createdAt: '2026-12-20T10:00:00.000Z',
          updatedAt: '2026-12-20T11:00:00.000Z',
          consentState: 'discoverable',
          skills: ['React', 'TypeScript'],
        },
        {
          id: scheduleId,
          candidateId: thirdId,
          status: 'accepted',
          pipelineStage: 'interview',
          createdAt: '2026-12-20T10:00:00.000Z',
          updatedAt: '2026-12-20T10:30:00.000Z',
          consentState: 'withdrawn',
          // Withdrawn consent hides skills even though the profile has them.
          skills: [],
        },
        {
          id: postingId,
          candidateId: unknownId,
          status: 'sent',
          pipelineStage: 'invited',
          createdAt: '2026-12-20T10:00:00.000Z',
          updatedAt: '2026-12-20T10:00:00.000Z',
          // No consent row is not_recorded, never inferred from the invitation.
          consentState: 'not_recorded',
          skills: [],
        },
      ],
    });
    // No name, photo or contact data anywhere in the payload or the query.
    assert.doesNotMatch(JSON.stringify(response.json()), /name|photo|contact|email|phone/i);
    const applicantsQuery = queries.find((entry) =>
      entry.sql.includes('LEFT JOIN candidate_consents'),
    );
    assert.ok(applicantsQuery);
    assert.match(applicantsQuery.sql, /WHERE i\.employer_id = \$1/);
    assert.match(applicantsQuery.sql, /ORDER BY i\.updated_at DESC/);
    assert.match(applicantsQuery.sql, /LIMIT 100/);
    assert.deepEqual(applicantsQuery.params, [employerId]);
    assert.doesNotMatch(
      applicantsQuery.sql,
      /profile_photos|display_name|full_name|email|phone|contact/,
    );
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('applicant review refuses viewers and non-members before any pipeline query (13.08)', async () => {
  for (const options of [
    { recruiterPortalEnabled: true, teamRole: 'viewer' },
    { recruiterPortalEnabled: true, teamRole: 'admin', membership: false },
  ]) {
    const refused = await harness(options);
    try {
      const response = await refused.app.inject({
        method: 'GET',
        url: `/api/recruiter/employers/${employerId}/applicants`,
        headers: refused.headers,
      });
      assert.equal(response.statusCode, 403);
      assert.equal(
        refused.queries.some((entry) => entry.sql.includes('LEFT JOIN candidate_consents')),
        false,
      );
      assert.deepEqual(refused.writes, []);
    } finally {
      await refused.app.close();
    }
  }
});

test('company profile is member-readable and admin-editable, audited by field names only (13.03)', async () => {
  // Any member, viewer included, can read the profile.
  const viewer = await harness({ recruiterPortalEnabled: true, teamRole: 'viewer' });
  try {
    const response = await viewer.app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/profile`,
      headers: viewer.headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      id: employerId,
      name: 'Example Employer',
      domain: 'example.com',
      description: 'Example company profile.',
      industry: 'Software',
      headquarters: 'Hyderabad',
      website: 'https://example.com',
      verificationStatus: 'verified',
      createdAt: '2026-12-20T10:00:00.000Z',
      updatedAt: '2026-12-20T10:00:00.000Z',
      teamRole: 'viewer',
    });
    assert.deepEqual(viewer.writes, []);
  } finally {
    await viewer.app.close();
  }

  // An admin (team:manage) edits; untouched fields keep stored values and
  // a null clears a field. The audit entry names fields only.
  const { app, writes, writeParams, headers } = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'admin',
  });
  try {
    const response = await app.inject({
      method: 'PATCH',
      url: `/api/recruiter/employers/${employerId}/profile`,
      headers,
      payload: { description: 'Updated company profile.', website: null },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().description, 'Updated company profile.');
    assert.equal(response.json().industry, 'Software');
    assert.equal(response.json().website, null);
    assert.equal(response.json().teamRole, 'admin');
    const audit = writes
      .map((sql, index) => ({ sql, params: writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.equal(audit.length, 1);
    assert.equal(audit[0]!.params[3], 'employer.profile.update');
    assert.deepEqual(JSON.parse(audit[0]!.params[6] as string), {
      fields: ['description', 'website'],
    });
    // Audit metadata never carries the profile text.
    assert.doesNotMatch(audit[0]!.params[6] as string, /Updated|example\.com/);
    // The edited profile is what a member now reads.
    const read = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/profile`,
      headers,
    });
    assert.equal(read.json().description, 'Updated company profile.');
    assert.equal(read.json().website, null);
  } finally {
    await app.close();
  }
});

test('company profile edit refuses non-admins, non-members and invalid websites (13.03)', async () => {
  for (const options of [
    { teamRole: 'viewer' },
    { teamRole: 'recruiter' },
    { teamRole: 'admin', membership: false },
  ]) {
    const refused = await harness({ recruiterPortalEnabled: true, ...options });
    try {
      const response = await refused.app.inject({
        method: 'PATCH',
        url: `/api/recruiter/employers/${employerId}/profile`,
        headers: refused.headers,
        payload: { description: 'Updated company profile.' },
      });
      assert.equal(response.statusCode, 403);
      assert.deepEqual(refused.writes, []);
    } finally {
      await refused.app.close();
    }
  }
  // A non-member cannot read the profile either.
  const outsider = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'admin',
    membership: false,
  });
  try {
    const response = await outsider.app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/profile`,
      headers: outsider.headers,
    });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(outsider.writes, []);
  } finally {
    await outsider.app.close();
  }
  const { app, writes, headers } = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'owner',
  });
  try {
    for (const payload of [
      {},
      { website: 'http://example.com' },
      { website: 'javascript:alert(1)' },
      { website: 'not a url' },
      { description: 'x'.repeat(2001) },
      { industry: 'x'.repeat(121) },
      { headquarters: 'x'.repeat(201) },
      { description: 'Updated company profile.', name: 'Renamed' },
    ]) {
      const response = await app.inject({
        method: 'PATCH',
        url: `/api/recruiter/employers/${employerId}/profile`,
        headers,
        payload,
      });
      assert.equal(response.statusCode, 400, JSON.stringify(payload).slice(0, 80));
    }
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('recruiter messaging is participant-only on an accepted invitation (13.11)', async () => {
  const accepted = {
    employerId,
    candidateId: otherId,
    status: 'accepted',
    pipelineStage: 'screening',
  };
  const employerSide = await harness({
    recruiterPortalEnabled: true,
    invitation: accepted,
    recruiterMessages: [
      {
        id: scheduleId,
        invitationId,
        senderId: otherId,
        body: 'Thank you for the invitation.',
        createdAt: '2026-12-20T10:00:00.000Z',
      },
    ],
  });
  try {
    const sent = await employerSide.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/messages`,
      headers: employerSide.headers,
      payload: { body: 'We would like to schedule a call.' },
    });
    assert.equal(sent.statusCode, 201);
    assert.equal(sent.json().invitationId, invitationId);
    assert.equal(sent.json().mine, true);
    assert.equal('senderId' in sent.json(), false);
    assert.doesNotMatch(JSON.stringify(sent.json()), /sender|email|phone|photo/i);
    // The insert and its audit entry commit in one transaction, and the
    // body never enters audit metadata.
    assert.equal(employerSide.writes.length, 2);
    assert.match(employerSide.writes[0]!, /INSERT INTO recruiter_messages/);
    assert.match(employerSide.writes[1]!, /INSERT INTO audit_logs/);
    assert.equal(employerSide.writeParams[1]![3], 'recruiter.message.create');
    assert.deepEqual(JSON.parse(employerSide.writeParams[1]![6] as string), {
      employerId,
      candidateId: otherId,
      sender: 'employer',
    });
    const list = await employerSide.app.inject({
      method: 'GET',
      url: `/api/recruiter/invitations/${invitationId}/messages`,
      headers: employerSide.headers,
    });
    assert.equal(list.statusCode, 200);
    assert.deepEqual(
      list.json().items.map((item: { mine: boolean; body: string }) => [item.mine, item.body]),
      [
        [false, 'Thank you for the invitation.'],
        [true, 'We would like to schedule a call.'],
      ],
    );
    assert.doesNotMatch(JSON.stringify(list.json()), /senderId|email|phone|photo/i);
    // Strict body: empty, oversized and extra-field payloads are 400.
    for (const payload of [
      { body: '  ' },
      { body: 'x'.repeat(2001) },
      { body: 'Hi', to: otherId },
    ]) {
      const invalid = await employerSide.app.inject({
        method: 'POST',
        url: `/api/recruiter/invitations/${invitationId}/messages`,
        headers: employerSide.headers,
        payload,
      });
      assert.equal(invalid.statusCode, 400);
    }
  } finally {
    await employerSide.app.close();
  }

  // The invited candidate can write without any employer membership.
  const candidateSide = await harness({
    recruiterPortalEnabled: true,
    membership: false,
    invitation: { ...accepted, candidateId: ownerId },
  });
  try {
    const sent = await candidateSide.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/messages`,
      headers: candidateSide.headers,
      payload: { body: 'Happy to talk.' },
    });
    assert.equal(sent.statusCode, 201);
    assert.deepEqual(JSON.parse(candidateSide.writeParams[1]![6] as string), {
      employerId,
      candidateId: ownerId,
      sender: 'candidate',
    });
  } finally {
    await candidateSide.app.close();
  }

  // Non-participants and viewer members get a plain 404 on both routes.
  for (const options of [{ membership: false }, { teamRole: 'viewer' }]) {
    const outsider = await harness({
      recruiterPortalEnabled: true,
      invitation: accepted,
      ...options,
    });
    try {
      const write = await outsider.app.inject({
        method: 'POST',
        url: `/api/recruiter/invitations/${invitationId}/messages`,
        headers: outsider.headers,
        payload: { body: 'Hello' },
      });
      assert.equal(write.statusCode, 404);
      const read = await outsider.app.inject({
        method: 'GET',
        url: `/api/recruiter/invitations/${invitationId}/messages`,
        headers: outsider.headers,
      });
      assert.equal(read.statusCode, 404);
      assert.deepEqual(outsider.writes, []);
    } finally {
      await outsider.app.close();
    }
  }

  // A pending (sent) invitation cannot be messaged: write 409, read 404.
  const pending = await harness({
    recruiterPortalEnabled: true,
    invitation: { employerId, candidateId: ownerId, status: 'sent', pipelineStage: 'invited' },
  });
  try {
    const write = await pending.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/messages`,
      headers: pending.headers,
      payload: { body: 'Hello' },
    });
    assert.equal(write.statusCode, 409);
    const read = await pending.app.inject({
      method: 'GET',
      url: `/api/recruiter/invitations/${invitationId}/messages`,
      headers: pending.headers,
    });
    assert.equal(read.statusCode, 404);
  } finally {
    await pending.app.close();
  }

  // A full thread (200 messages) refuses further writes with 409.
  const full = await harness({
    recruiterPortalEnabled: true,
    invitation: accepted,
    recruiterMessageCount: 200,
  });
  try {
    const write = await full.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/messages`,
      headers: full.headers,
      payload: { body: 'One more' },
    });
    assert.equal(write.statusCode, 409);
    assert.deepEqual(full.writes, []);
  } finally {
    await full.app.close();
  }
});

test('candidate invitations list is own-only with claimed employer state (13.11)', async () => {
  const own = {
    id: invitationId,
    employerId,
    employerName: 'Example Employer',
    employerDomain: 'example.com',
    employerVerificationStatus: 'pending',
    status: 'sent',
    pipelineStage: 'invited',
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
  };
  const { app, writes, queries, headers } = await harness({
    recruiterPortalEnabled: true,
    candidateInvitations: [
      {
        ...own,
        candidateId: ownerId,
        // Identity fields must never reach the response, even if a row
        // somehow carried them.
        candidateName: 'Example Person',
        recruiterId: otherId,
        recruiterEmail: 'person@example.com',
        photo: 'photo-url',
      },
      {
        ...own,
        id: scheduleId,
        candidateId: otherId,
        employerName: 'Other Employer',
      },
    ],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/recruiter/invitations',
      headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { items: [own] });
    assert.deepEqual(writes, []);
    const listQuery = queries.find((entry) => entry.sql.includes('WHERE i.candidate_id = $1'));
    assert.ok(listQuery, 'own-only invitation query issued');
    assert.deepEqual(listQuery.params, [ownerId]);
    assert.match(listQuery.sql, /ORDER BY i\.created_at DESC, i\.id DESC/);
    assert.match(listQuery.sql, /LIMIT 100/);
    // No candidate or recruiter identity, contact or photo column is
    // selected at all.
    assert.doesNotMatch(
      listQuery.sql,
      /candidate_id AS|sender|email|phone|photo|full_name|display_name/i,
    );
  } finally {
    await app.close();
  }

  // Flag off: 403 before any database query for the new route.
  const refused = await harness({});
  try {
    const response = await refused.app.inject({
      method: 'GET',
      url: '/api/recruiter/invitations',
      headers: refused.headers,
    });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(refused.writes, []);
    assert.equal(
      refused.queries.some((entry) => entry.sql.includes('recruiter_invitations')),
      false,
    );
  } finally {
    await refused.app.close();
  }
});

test('employer audit history is admin-only, employer-scoped and identifier-free (13.16)', async () => {
  const entry = {
    id: invitationId,
    actorRole: 'candidate',
    action: 'recruiter.invitation.pipeline',
    targetType: 'recruiter_invitation',
    targetId: scheduleId,
    metadata: {
      employerId,
      candidateId: otherId,
      userId: thirdId,
      fromStage: 'screening',
      toStage: 'interview',
    },
    createdAt: '2026-12-20T12:00:00.000Z',
    sequence: '42',
  };
  const { app, writes, queries, headers } = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'admin',
    employerAudit: [entry],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/audit`,
      headers,
    });
    assert.equal(response.statusCode, 200);
    // State is allowlisted: candidate/member identifiers in metadata and
    // any actor identifier never reach the response.
    assert.deepEqual(response.json(), {
      employerId,
      nextCursor: null,
      items: [
        {
          id: invitationId,
          actorRole: 'candidate',
          action: 'recruiter.invitation.pipeline',
          targetType: 'recruiter_invitation',
          targetId: scheduleId,
          state: { fromStage: 'screening', toStage: 'interview' },
          createdAt: '2026-12-20T12:00:00.000Z',
        },
      ],
    });
    assert.deepEqual(writes, []);
    const auditQuery = queries.find((item) => item.sql.includes('FROM audit_logs'));
    assert.ok(auditQuery, 'audit query issued');
    assert.deepEqual(auditQuery.params, [employerId, null, 101]);
    const paged = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/audit?before=42`,
      headers,
    });
    assert.equal(paged.statusCode, 200);
    const pagedQuery = queries.filter((item) => item.sql.includes('FROM audit_logs')).at(-1);
    assert.deepEqual(pagedQuery?.params, [employerId, '42', 101]);
    assert.match(pagedQuery?.sql ?? '', /sequence < \$2::bigint/);
    const badCursor = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/audit?before=abc`,
      headers,
    });
    assert.equal(badCursor.statusCode, 400);
    assert.match(auditQuery.sql, /metadata->>'employerId' = \$1/);
    assert.match(auditQuery.sql, /action <> 'recruiter\.consent\.update'/);
    assert.match(auditQuery.sql, /ORDER BY sequence DESC LIMIT \$3/);
    assert.doesNotMatch(auditQuery.sql, /actor_id|request_id/);
    // CSV export carries the same allowlisted rows and no identifiers.
    const exported = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/audit/export`,
      headers,
    });
    assert.equal(exported.statusCode, 200);
    assert.match(exported.headers['content-type'] as string, /text\/csv/);
    assert.match(
      exported.headers['content-disposition'] as string,
      /careerscope-employer-audit\.csv/,
    );
    assert.match(exported.body, /created_at,actor_role,action,target_type,target_id,state/);
    assert.match(exported.body, /recruiter\.invitation\.pipeline/);
    assert.match(exported.body, /fromStage: screening; toStage: interview/);
    assert.equal(exported.body.includes(otherId), false);
    assert.equal(exported.body.includes(thirdId), false);
    const exportQuery = queries.filter((item) => item.sql.includes('FROM audit_logs')).at(-1);
    assert.deepEqual(exportQuery?.params, [employerId, null, 1000]);
  } finally {
    await app.close();
  }

  // Recruiter-and-below and non-members cannot read audit history, and
  // the audit query is never issued for them.
  for (const options of [
    { teamRole: 'recruiter' },
    { teamRole: 'viewer' },
    { membership: false },
  ]) {
    const refused = await harness({
      recruiterPortalEnabled: true,
      employerAudit: [entry],
      ...options,
    });
    try {
      const response = await refused.app.inject({
        method: 'GET',
        url: `/api/recruiter/employers/${employerId}/audit`,
        headers: refused.headers,
      });
      assert.equal(response.statusCode, 403);
      const refusedExport = await refused.app.inject({
        method: 'GET',
        url: `/api/recruiter/employers/${employerId}/audit/export`,
        headers: refused.headers,
      });
      assert.equal(refusedExport.statusCode, 403);
      assert.equal(
        refused.queries.some((item) => item.sql.includes('FROM audit_logs')),
        false,
      );
    } finally {
      await refused.app.close();
    }
  }
});

test('team member invitations: invite, duplicate, owner guard, accept and decline (13.15)', async () => {
  const future = new Date(Date.now() + 86_400_000).toISOString();
  const { app, headers, writes } = await harness({ recruiterPortalEnabled: true });
  try {
    const invite = await app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/member-invitations`,
      headers,
      payload: { userId: thirdId, teamRole: 'recruiter' },
    });
    assert.equal(invite.statusCode, 201);
    assert.equal(invite.json().status, 'pending');
    assert.ok(writes.some((sql) => sql.includes('INSERT INTO employer_member_invitations')));
    // No membership is created by inviting alone.
    assert.equal(
      writes.some((sql) => sql.includes('INSERT INTO employer_members')),
      false,
    );
    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/member-invitations`,
      headers,
      payload: { userId: thirdId, teamRole: 'viewer' },
    });
    assert.equal(duplicate.statusCode, 409);
    // An admin cannot invite into the owner role.
    const ownerInvite = await app.inject({
      method: 'POST',
      url: `/api/recruiter/employers/${employerId}/member-invitations`,
      headers,
      payload: { userId: unknownId, teamRole: 'owner' },
    });
    assert.equal(ownerInvite.statusCode, 403);
    const list = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/member-invitations`,
      headers,
    });
    assert.equal(list.statusCode, 200);
    assert.equal(list.json().items.length, 1);
    assert.equal(list.json().items[0].userId, thirdId);
  } finally {
    await app.close();
  }

  // The invited account accepts: membership is created with the stated role.
  const accepting = await harness({
    recruiterPortalEnabled: true,
    members: [{ userId: otherId, teamRole: 'owner' }],
    teamInvitations: [
      {
        id: invitationId,
        employerId,
        userId: ownerId,
        teamRole: 'admin',
        status: 'pending',
        expiresAt: future,
      },
    ],
  });
  try {
    const mine = await accepting.app.inject({
      method: 'GET',
      url: '/api/recruiter/member-invitations',
      headers: accepting.headers,
    });
    assert.equal(mine.statusCode, 200);
    assert.equal(mine.json().items[0].employerName, 'Example Employer');
    const accept = await accepting.app.inject({
      method: 'POST',
      url: `/api/recruiter/member-invitations/${invitationId}/respond`,
      headers: accepting.headers,
      payload: { decision: 'accept' },
    });
    assert.equal(accept.statusCode, 200);
    assert.equal(accept.json().status, 'accepted');
    assert.ok(accepting.writes.some((sql) => sql.includes('INSERT INTO employer_members')));
    const again = await accepting.app.inject({
      method: 'POST',
      url: `/api/recruiter/member-invitations/${invitationId}/respond`,
      headers: accepting.headers,
      payload: { decision: 'decline' },
    });
    assert.equal(again.statusCode, 409);
  } finally {
    await accepting.app.close();
  }

  // Declining is terminal and creates no membership; an expired invite is 409.
  for (const [expiresAt, decision, expected] of [
    [future, 'decline', 200],
    [new Date(Date.now() - 1000).toISOString(), 'accept', 409],
  ] as const) {
    const declining = await harness({
      recruiterPortalEnabled: true,
      members: [{ userId: otherId, teamRole: 'owner' }],
      teamInvitations: [
        {
          id: invitationId,
          employerId,
          userId: ownerId,
          teamRole: 'viewer',
          status: 'pending',
          expiresAt,
        },
      ],
    });
    try {
      const response = await declining.app.inject({
        method: 'POST',
        url: `/api/recruiter/member-invitations/${invitationId}/respond`,
        headers: declining.headers,
        payload: { decision },
      });
      assert.equal(response.statusCode, expected);
      assert.equal(
        declining.writes.some((sql) => sql.includes('INSERT INTO employer_members')),
        false,
      );
    } finally {
      await declining.app.close();
    }
  }

  // Someone else's invitation is a plain 404, never confirmed.
  const outsider = await harness({
    recruiterPortalEnabled: true,
    teamInvitations: [
      {
        id: invitationId,
        employerId,
        userId: thirdId,
        teamRole: 'viewer',
        status: 'pending',
        expiresAt: future,
      },
    ],
  });
  try {
    const response = await outsider.app.inject({
      method: 'POST',
      url: `/api/recruiter/member-invitations/${invitationId}/respond`,
      headers: outsider.headers,
      payload: { decision: 'accept' },
    });
    assert.equal(response.statusCode, 404);
  } finally {
    await outsider.app.close();
  }
});

test('consenting-referrer directory lists company only, never self (14.04)', async () => {
  const { app, headers, queries } = await harness({
    referralsEnabled: true,
    referralDirectory: [
      { reference: otherId, companyName: 'Example Corp', companyDomain: 'example.com' },
      { reference: ownerId, companyName: 'Own Corp', companyDomain: 'own.example.com' },
    ],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/api/referrals/directory?q=example',
      headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().items, [
      { reference: otherId, companyName: 'Example Corp', companyDomain: 'example.com' },
    ]);
    const directoryQuery = queries.find((item) => item.sql.includes('AS reference'));
    assert.ok(directoryQuery);
    assert.match(directoryQuery.sql, /p\.available = true/);
    assert.match(directoryQuery.sql, /verification_status = 'verified'/);
    assert.doesNotMatch(directoryQuery.sql, /photo|email|full_name/i);
  } finally {
    await app.close();
  }
});

test('candidate list needs a verified employer search member and never lists self', async () => {
  for (const options of [
    { membership: false },
    { teamRole: 'viewer' },
    { verificationStatus: 'suspended' },
  ]) {
    const blocked = await harness({ recruiterPortalEnabled: true, ...options });
    try {
      const response = await blocked.app.inject({
        method: 'GET',
        url: '/api/recruiter/candidates',
        headers: blocked.headers,
      });
      assert.equal(response.statusCode, 403, JSON.stringify(options));
      assert.equal(
        blocked.queries.some((entry) => entry.sql.includes('FROM candidate_consents c')),
        false,
      );
    } finally {
      await blocked.app.close();
    }
  }
  const allowed = await harness({ recruiterPortalEnabled: true, teamRole: 'recruiter' });
  try {
    const response = await allowed.app.inject({
      method: 'GET',
      url: '/api/recruiter/candidates',
      headers: allowed.headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { items: [{ candidateId: otherId }] });
    assert.doesNotMatch(JSON.stringify(response.json()), /photo|email|phone|contact/i);
  } finally {
    await allowed.app.close();
  }
});

test('resume republishing needs four-eyes and a verified employer', async () => {
  for (const options of [
    { posting: { status: 'paused', submittedBy: ownerId } },
    { posting: { status: 'paused', submittedBy: null } },
    { posting: { status: 'paused', submittedBy: otherId }, verificationStatus: 'suspended' },
    { posting: { status: 'paused', submittedBy: otherId }, teamRole: 'recruiter' },
  ]) {
    const blocked = await harness({ recruiterPortalEnabled: true, ...options });
    try {
      const response = await blocked.app.inject({
        method: 'POST',
        url: `/api/recruiter/postings/${postingId}/action`,
        headers: blocked.headers,
        payload: { action: 'resume' },
      });
      assert.equal(response.statusCode, 403, JSON.stringify(options));
      assert.deepEqual(blocked.writes, []);
    } finally {
      await blocked.app.close();
    }
  }
});

test('withdrawn candidate consent blocks employer pipeline and messaging', async () => {
  const invitation = {
    employerId,
    candidateId: otherId,
    status: 'accepted',
    pipelineStage: 'screening',
  };
  const { app, writes, headers } = await harness({
    recruiterPortalEnabled: true,
    invitation,
    consent: 'withdrawn',
  });
  try {
    const pipeline = await app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      headers,
      payload: { stage: 'interview' },
    });
    assert.equal(pipeline.statusCode, 409);
    const message = await app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/messages`,
      headers,
      payload: { body: 'Hello again.' },
    });
    assert.equal(message.statusCode, 409);
    assert.deepEqual(writes, []);
  } finally {
    await app.close();
  }
});

test('referral create is audited, duplicate-open refused, paid wording pre-database', async () => {
  const profile = {
    verificationStatus: 'verified',
    associationVerified: true,
    available: true,
    openRequests: '1',
  };
  const created = await harness({ referralsEnabled: true, referrerProfile: profile });
  try {
    const response = await created.app.inject({
      method: 'POST',
      url: '/api/referrals/requests',
      headers: created.headers,
      payload: { referrerId: otherId, message: 'Please consider my application.' },
    });
    assert.equal(response.statusCode, 201);
    const audit = created.writes
      .map((sql, index) => ({ sql, params: created.writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.deepEqual(
      audit.map((entry) => entry.params[3]),
      ['referral.request.create'],
    );
    assert.doesNotMatch(audit[0]!.params[6] as string, /consider|message|email|phone/i);
    const referralQueriesBefore = created.queries.filter((entry) =>
      /referral_requests|referrer_profiles/.test(entry.sql),
    ).length;
    const paid = await created.app.inject({
      method: 'POST',
      url: '/api/referrals/requests',
      headers: created.headers,
      payload: { referrerId: otherId, message: 'pay me 500' },
    });
    assert.equal(paid.statusCode, 403);
    assert.equal(
      created.queries.filter((entry) => /referral_requests|referrer_profiles/.test(entry.sql))
        .length,
      referralQueriesBefore,
    );
  } finally {
    await created.app.close();
  }
  const duplicate = await harness({
    referralsEnabled: true,
    referrerProfile: profile,
    referralDuplicate: true,
  });
  try {
    const response = await duplicate.app.inject({
      method: 'POST',
      url: '/api/referrals/requests',
      headers: duplicate.headers,
      payload: { referrerId: otherId },
    });
    assert.equal(response.statusCode, 409);
    assert.equal(
      duplicate.writes.some((sql) => sql.includes('INSERT INTO referral_requests')),
      false,
    );
  } finally {
    await duplicate.app.close();
  }
});

test('referral decision is audited; terminal states erase; introduce needs recorded consent', async () => {
  const revoke = await harness({ referralsEnabled: true });
  try {
    const response = await revoke.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: revoke.headers,
      payload: { action: 'revoke' },
    });
    assert.equal(response.statusCode, 200);
    assert.equal(
      revoke.writes.some((sql) => sql.includes('DELETE FROM referral_messages')),
      true,
    );
    const erase = revoke.writes.find((sql) => sql.includes('UPDATE referral_requests'));
    assert.match(erase!, /message = ''/);
    assert.match(erase!, /candidate_consented = false/);
    assert.match(erase!, /outcome = 'unknown'/);
    const audit = revoke.writes
      .map((sql, index) => ({ sql, params: revoke.writeParams[index]! }))
      .filter((entry) => entry.sql.includes('INSERT INTO audit_logs'));
    assert.deepEqual(
      audit.map((entry) => entry.params[3]),
      ['referral.request.decision'],
    );
    assert.deepEqual(JSON.parse(audit[0]!.params[6] as string), {
      action: 'revoke',
      from: 'introduced',
      to: 'revoked',
    });
  } finally {
    await revoke.app.close();
  }
  const noConsent = await harness({
    referralsEnabled: true,
    referral: {
      candidateId: ownerId,
      referrerId: otherId,
      status: 'accepted',
      outcome: 'unknown',
      candidateConsented: true,
      referrerConsented: false,
    },
  });
  try {
    const response = await noConsent.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: noConsent.headers,
      payload: { action: 'introduce' },
    });
    assert.equal(response.statusCode, 403);
    assert.deepEqual(noConsent.writes, []);
  } finally {
    await noConsent.app.close();
  }
});

test('suspended employer/referrer standing stops contact, safe exits stay open', async () => {
  // Employer suspended after the invitation was accepted: pipeline moves
  // and messages are refused, withdrawing the invitation still works.
  const suspendedEmployer = await harness({
    recruiterPortalEnabled: true,
    verificationStatus: 'suspended',
    invitation: {
      employerId,
      candidateId: otherId,
      status: 'accepted',
      pipelineStage: 'screening',
    },
  });
  try {
    const pipeline = await suspendedEmployer.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/pipeline`,
      headers: suspendedEmployer.headers,
      payload: { stage: 'interview' },
    });
    assert.equal(pipeline.statusCode, 409);
    const message = await suspendedEmployer.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/messages`,
      headers: suspendedEmployer.headers,
      payload: { body: 'Hello again' },
    });
    assert.equal(message.statusCode, 409);
    assert.equal(
      suspendedEmployer.writes.some(
        (sql) => sql.includes('INSERT INTO recruiter_messages') || sql.includes('pipeline_stage'),
      ),
      false,
    );
    const withdraw = await suspendedEmployer.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/withdraw`,
      headers: suspendedEmployer.headers,
      payload: {},
    });
    assert.equal(withdraw.statusCode, 200);
  } finally {
    await suspendedEmployer.app.close();
  }

  // Candidate cannot accept (or confirm a schedule) into a suspended
  // employer, but declining stays open.
  const candidateSide = await harness({
    recruiterPortalEnabled: true,
    verificationStatus: 'suspended',
    invitation: { employerId, candidateId: ownerId, status: 'sent', pipelineStage: 'invited' },
  });
  try {
    const accept = await candidateSide.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/decision`,
      headers: candidateSide.headers,
      payload: { action: 'accept' },
    });
    assert.equal(accept.statusCode, 409);
    const decline = await candidateSide.app.inject({
      method: 'POST',
      url: `/api/recruiter/invitations/${invitationId}/decision`,
      headers: candidateSide.headers,
      payload: { action: 'decline' },
    });
    assert.equal(decline.statusCode, 200);
  } finally {
    await candidateSide.app.close();
  }

  // Referrer suspended after the request: accept/introduce/message are
  // refused, revoking (which erases the thread) still works.
  const suspendedReferrer = await harness({
    referralsEnabled: true,
    referrerProfile: {
      verificationStatus: 'suspended',
      associationVerified: false,
      available: false,
      openRequests: '1',
    },
    referral: {
      candidateId: otherId,
      referrerId: ownerId,
      status: 'pending',
      outcome: 'unknown',
      candidateConsented: true,
      referrerConsented: false,
    },
  });
  try {
    const accept = await suspendedReferrer.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: suspendedReferrer.headers,
      payload: { action: 'accept' },
    });
    assert.equal(accept.statusCode, 409);
    assert.equal(
      suspendedReferrer.writes.some((sql) => sql.includes('UPDATE referral_requests SET status')),
      false,
    );
    const revoke = await suspendedReferrer.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: suspendedReferrer.headers,
      payload: { action: 'revoke' },
    });
    assert.equal(revoke.statusCode, 200);
  } finally {
    await suspendedReferrer.app.close();
  }

  const suspendedThread = await harness({
    referralsEnabled: true,
    referrerProfile: {
      verificationStatus: 'suspended',
      associationVerified: false,
      available: false,
      openRequests: '1',
    },
    referral: {
      candidateId: ownerId,
      referrerId: otherId,
      status: 'accepted',
      outcome: 'unknown',
      candidateConsented: true,
      referrerConsented: true,
    },
  });
  try {
    const message = await suspendedThread.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/messages`,
      headers: suspendedThread.headers,
      payload: { body: 'Any update?' },
    });
    assert.equal(message.statusCode, 409);
    assert.equal(
      suspendedThread.writes.some((sql) => sql.includes('INSERT INTO referral_messages')),
      false,
    );
  } finally {
    await suspendedThread.app.close();
  }
});

test('schedule accept rechecks the invitation; applicant skills stop on suspension', async () => {
  const startsAt = new Date(Date.now() + 86_400_000);
  const schedule = {
    invitationId,
    employerId,
    candidateId: ownerId,
    status: 'proposed',
    startsAt: startsAt.toISOString(),
  };
  // The employer withdrew the invitation after proposing: confirming is
  // refused and writes nothing, while declining stays an open safe exit.
  const withdrawn = await harness({
    recruiterPortalEnabled: true,
    schedule,
    invitation: {
      employerId,
      candidateId: ownerId,
      status: 'withdrawn',
      pipelineStage: 'withdrawn',
    },
  });
  try {
    const accept = await withdrawn.app.inject({
      method: 'POST',
      url: `/api/recruiter/schedules/${scheduleId}/decision`,
      headers: withdrawn.headers,
      payload: { action: 'accept' },
    });
    assert.equal(accept.statusCode, 409);
    assert.deepEqual(withdrawn.writes, []);
    const decline = await withdrawn.app.inject({
      method: 'POST',
      url: `/api/recruiter/schedules/${scheduleId}/decision`,
      headers: withdrawn.headers,
      payload: { action: 'decline' },
    });
    assert.equal(decline.statusCode, 200);
    assert.equal(decline.json().status, 'declined');
  } finally {
    await withdrawn.app.close();
  }
  // A suspended employer keeps its pipeline rows but loses candidate
  // skills: discoverability consent was given to verified employers.
  const suspended = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'recruiter',
    verificationStatus: 'suspended',
  });
  try {
    const response = await suspended.app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/applicants`,
      headers: suspended.headers,
    });
    assert.equal(response.statusCode, 200);
    assert.ok(
      response.json().items.every((item: { skills: string[] }) => item.skills.length === 0),
    );
  } finally {
    await suspended.app.close();
  }
});

test('recruiting analytics refuses unknown stored pipeline stages', async () => {
  const { app, headers } = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'admin',
    pipeline: [
      { stage: 'hired', count: 1 },
      { stage: 'bogus-stage', count: 2 },
    ],
  });
  try {
    const response = await app.inject({
      method: 'GET',
      url: `/api/recruiter/analytics?employerId=${employerId}`,
      headers,
    });
    // Unknown rows are never silently dropped from totals presented as exact.
    assert.equal(response.statusCode, 409);
  } finally {
    await app.close();
  }
});

test('suspended candidate stops referral contact and applicant skills', async () => {
  const referralSide = await harness({
    referralsEnabled: true,
    candidateSuspended: true,
    referral: {
      candidateId: otherId,
      referrerId: ownerId,
      status: 'pending',
      outcome: 'unknown',
      candidateConsented: true,
      referrerConsented: false,
    },
  });
  try {
    const accept = await referralSide.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: referralSide.headers,
      payload: { action: 'accept' },
    });
    assert.equal(accept.statusCode, 409);
    assert.equal(
      referralSide.writes.some((sql) => sql.includes('UPDATE referral_requests SET status')),
      false,
    );
    // Declining stays an open safe exit.
    const decline = await referralSide.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/decision`,
      headers: referralSide.headers,
      payload: { action: 'decline' },
    });
    assert.equal(decline.statusCode, 200);
  } finally {
    await referralSide.app.close();
  }

  const thread = await harness({
    referralsEnabled: true,
    candidateSuspended: true,
    referral: {
      candidateId: otherId,
      referrerId: ownerId,
      status: 'accepted',
      outcome: 'unknown',
      candidateConsented: true,
      referrerConsented: true,
    },
  });
  try {
    const message = await thread.app.inject({
      method: 'POST',
      url: `/api/referrals/requests/${invitationId}/messages`,
      headers: thread.headers,
      payload: { body: 'Hello again' },
    });
    assert.equal(message.statusCode, 409);
    assert.equal(
      thread.writes.some((sql) => sql.includes('INSERT INTO referral_messages')),
      false,
    );
  } finally {
    await thread.app.close();
  }

  const applicants = await harness({
    recruiterPortalEnabled: true,
    teamRole: 'recruiter',
    verificationStatus: 'verified',
    applicants: [
      {
        id: invitationId,
        candidateId: otherId,
        status: 'accepted',
        pipelineStage: 'screening',
        createdAt: '2026-12-20T10:00:00.000Z',
        updatedAt: '2026-12-20T11:00:00.000Z',
        discoverable: true,
        withdrawnAt: null,
        candidateSuspended: true,
        skills: ['React'],
      },
    ],
  });
  try {
    const response = await applicants.app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/applicants`,
      headers: applicants.headers,
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().items[0].skills, []);
    const query = applicants.queries.find((entry) =>
      entry.sql.includes('LEFT JOIN candidate_consents'),
    );
    assert.match(query?.sql ?? '', /suspended_at/);
  } finally {
    await applicants.app.close();
  }
});

test('referral open-request cap counts introduced requests everywhere', async () => {
  const { app, headers, queries } = await harness({ referralsEnabled: true });
  try {
    await app.inject({ method: 'GET', url: '/api/referrals/directory', headers });
    await app.inject({ method: 'GET', url: '/api/referrals/profile', headers });
    const counts = queries.filter((entry) => entry.sql.includes('count(*) FROM referral_requests'));
    assert.ok(counts.length >= 2);
    for (const entry of counts) assert.match(entry.sql, /'pending', 'accepted', 'introduced'/);
  } finally {
    await app.close();
  }
});

test('employer audit cursor beyond bigint is a 400, not a database error', async () => {
  const { app, headers } = await harness({ recruiterPortalEnabled: true, teamRole: 'admin' });
  try {
    const response = await app.inject({
      method: 'GET',
      url: `/api/recruiter/employers/${employerId}/audit?before=${'9'.repeat(30)}`,
      headers,
    });
    assert.equal(response.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('team invitation respond locks the employer before the invitation', async () => {
  const { app, headers, queries } = await harness({
    recruiterPortalEnabled: true,
    members: [{ userId: otherId, teamRole: 'owner' }],
    teamInvitations: [
      {
        id: invitationId,
        employerId,
        userId: ownerId,
        teamRole: 'recruiter',
        status: 'pending',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
    ],
  });
  try {
    const response = await app.inject({
      method: 'POST',
      url: `/api/recruiter/member-invitations/${invitationId}/respond`,
      headers,
      payload: { decision: 'accept' },
    });
    assert.equal(response.statusCode, 200, response.body);
    const employerLock = queries.findIndex((entry) =>
      entry.sql.includes('SELECT id FROM employers WHERE id = $1 FOR UPDATE'),
    );
    const invitationLock = queries.findIndex(
      (entry) =>
        entry.sql.includes('FROM employer_member_invitations') &&
        entry.sql.includes('WHERE id = $1 FOR UPDATE'),
    );
    assert.ok(employerLock >= 0 && invitationLock >= 0);
    assert.ok(employerLock < invitationLock, 'employer lock precedes invitation lock');
  } finally {
    await app.close();
  }
});

test('a failed decision notification enqueue rolls the decision back instead of losing the notification (12.06)', async () => {
  // Posting decision: the notification event is written in the same
  // transaction as the decision, so an enqueue failure surfaces as an
  // error and rolls back — the decision is never committed with its
  // notification silently lost (previously: 200, committed, log-only).
  const postingDecision = await harness({
    recruiterPortalEnabled: true,
    failNotificationEnqueue: true,
    members: [
      { userId: ownerId, teamRole: 'admin' },
      { userId: otherId, teamRole: 'owner' },
    ],
    posting: { status: 'pending_approval', submittedBy: otherId },
  });
  try {
    const response = await postingDecision.app.inject({
      method: 'POST',
      url: `/api/recruiter/postings/${postingId}/action`,
      headers: postingDecision.headers,
      payload: { action: 'approve' },
    });
    assert.equal(response.statusCode, 500);
    const sql = postingDecision.queries.map((entry) => entry.sql);
    assert.ok(sql.some((entry) => entry.includes('INSERT INTO notification_events')));
    assert.ok(!sql.some((entry) => entry.trim() === 'COMMIT'));
    assert.ok(sql.some((entry) => entry.trim() === 'ROLLBACK'));
  } finally {
    await postingDecision.app.close();
  }

  // Employer verification decision: same atomicity.
  const verificationDecision = await harness({
    recruiterPortalEnabled: true,
    failNotificationEnqueue: true,
    role: 'admin',
    verificationStatus: 'pending',
    members: [{ userId: otherId, teamRole: 'admin' }],
  });
  try {
    const response = await verificationDecision.app.inject({
      method: 'POST',
      url: `/api/admin/employers/${employerId}/verification`,
      headers: verificationDecision.headers,
      payload: { decision: 'verified' },
    });
    assert.equal(response.statusCode, 500);
    const sql = verificationDecision.queries.map((entry) => entry.sql);
    assert.ok(sql.some((entry) => entry.includes('INSERT INTO notification_events')));
    assert.ok(!sql.some((entry) => entry.trim() === 'COMMIT'));
    assert.ok(sql.some((entry) => entry.trim() === 'ROLLBACK'));
  } finally {
    await verificationDecision.app.close();
  }
});
