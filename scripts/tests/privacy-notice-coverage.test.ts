import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * The privacy notice draft must match what the service actually collects.
 * Every database table, browser-storage key, cookie and external processor
 * in code needs a disclosure phrase in docs/legal/PRIVACY-POLICY-DRAFT.md;
 * adding a table or a tracker without updating the notice fails here
 * instead of drifting silently. The draft is not approved legal text —
 * this test guards factual coverage, not legal sufficiency.
 */

const root = fileURLToPath(new URL('../..', import.meta.url));
const read = (path: string) => readFileSync(`${root}/${path}`, 'utf8');
const notice = read('docs/legal/PRIVACY-POLICY-DRAFT.md').toLowerCase();
const schema = read('packages/core/src/schema.ts');

/** Table name -> a phrase the notice must contain to disclose that data. */
const tableDisclosures: Record<string, string> = {
  users: 'account email address',
  account_acceptances: 'append-only ledger',
  sessions: 'coarse device label',
  session_refresh_tokens: 'digests of access and refresh tokens',
  email_otp_challenges: 'one-time-code records',
  email_change_requests: 'pending new email address',
  candidate_profiles: 'profile you enter',
  profile_photos: 'profile picture you upload',
  search_runs: 'search requests and a snapshot',
  outbox_events: 'search requests and a snapshot',
  command_executions: 'search requests and a snapshot',
  run_events: 'progress events',
  search_jobs: 'job records collected for you',
  job_feedback: 'your feedback reason on a posting',
  saved_leads: 'saved jobs and application tracking',
  application_stages: 'custom application stage names you create',
  employer_application_acknowledgements: 'employer acknowledgement details',
  lead_history: 'history of status/note/tag changes',
  interview_rounds: 'interview rounds you plan',
  resume_uploads: 'resume files (encrypted at rest',
  resume_version_groups: 'target role, version',
  interview_round_documents: 'links to your resume versions',
  notification_preferences: 'your notification preference',
  resume_results: 'parsed fields, extracted text',
  resume_field_corrections: 'your corrections to parsed fields',
  resume_skill_corrections: 'your corrections to parsed skills',
  job_sightings: 'first and last seen in your searches',
  notification_events: 'in-app notifications',
  notification_deliveries: 'in-app notifications',
  notification_dead_letters: 'in-app notifications',
  support_cases: 'support cases opened by an operator',
  audit_logs: 'append-only audit log of privileged actions',
  moderation_cases: 'moderation reports you submit',
  privacy_requests: 'privacy requests you submit',
  employers: 'employer name and domain',
  employer_members: 'employer team membership',
  employer_member_invitations: 'employer team invitations',
  employer_postings: 'employer job postings',
  candidate_consents: 'recruiter discoverability consent',
  recruiter_invitations: 'recruiter invitations',
  referrer_profiles: 'referrer company association',
  referral_requests: 'referral requests and outcomes',
  resume_builder_documents: 'resume builder documents you save',
  saved_searches: 'saved searches you create',
  offers: 'offer details you capture for comparison',
  moderated_subjects: 'subjects hidden by a moderation decision',
  fraud_investigations: 'internal fraud-investigation records',
  fraud_investigation_evidence: 'evidence notes and decision outcome recorded by moderators',
  lead_status_proposals: 'status suggestions you approve or reject',
  skill_study_plans: 'your own skill study plan entries you create',
  network_contacts: 'networking contacts you record yourself',
  recruiter_interview_schedules: 'interview schedules proposed to you',
  referral_messages: 'messages between the two participants',
  recruiter_messages: 'messages between you and the employer team',
  ai_usage_ledger: 'ai usage ledger records',
  candidate_verifications: 'optional candidate attestation that your profile details are your own',
  content_entries: 'content guides written by administrators',
  ai_user_usage: 'daily ai spend counter for your account',
  ai_budget_counter: 'shared ai budget counter',
};

test('every database table is disclosed in the privacy notice draft', () => {
  const tables = [...schema.matchAll(/pgTable\(\s*'([a-z_]+)'/g)].map((match) => match[1]!);
  assert.ok(tables.length >= 25, `expected the full schema, found ${tables.length} tables`);
  for (const table of tables) {
    const phrase = tableDisclosures[table];
    assert.ok(phrase, `${table} has no disclosure mapping; update the notice and this test`);
    assert.ok(notice.includes(phrase), `notice must disclose ${table} ("${phrase}")`);
  }
  for (const table of Object.keys(tableDisclosures)) {
    assert.ok(tables.includes(table), `${table} is mapped but no longer in the schema`);
  }
});

test('profile form fields are disclosed, including claims and accessibility', () => {
  const fields: Record<string, string> = {
    fullName: 'full name',
    phone: 'contact email and phone',
    location: 'location',
    education: 'education, work-experience and project summaries',
    linkedin: 'linkedin/github/portfolio links',
    minSalary: 'minimum salary and currency',
    excludeCompanies: 'excluded keywords and companies',
    currentCtc: 'current and expected compensation',
    noticePeriodDays: 'notice period and availability',
    preferredContactMethod: 'preferred contact method',
    yearsOfExperience: 'years of experience',
    reducedMotion: 'reduced-motion accessibility preference',
    verificationClaims: 'candidate-declared verification claims',
    scheduledDiscoveryEnabled: 'scheduled-discovery on/off',
  };
  const profileSources = `${read('packages/shared/src/schemas.ts')}\n${read('packages/core/src/profile.ts')}`;
  for (const [field, phrase] of Object.entries(fields)) {
    assert.ok(profileSources.includes(field), `${field} should exist in the profile schema`);
    assert.ok(notice.includes(phrase), `notice must disclose ${field} ("${phrase}")`);
  }
});

test('browser storage and cookies match the notice', () => {
  const webSources: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(`${root}/${dir}`, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes('.test.'))
        webSources.push(read(path));
    }
  };
  walk('apps/web/src');
  const web = webSources.join('\n');
  const storageKeys = [
    ...new Set(
      [...web.matchAll(/localStorage\.(?:get|set)Item\('([^']+)'/g)].map((match) => match[1]!),
    ),
  ].sort();
  assert.deepEqual(
    storageKeys,
    ['careerscope:dashboard-theme'],
    'a new local-storage key needs a notice update (the language key is a named constant)',
  );
  assert.match(web, /localeStorageKey = 'careerscope:interface-language'/);
  assert.ok(notice.includes('interface-language choice and your light/dark theme choice'));
  assert.equal(web.includes('sessionStorage'), false);
  assert.equal(web.includes('indexedDB'), false);
  assert.equal(web.includes('document.cookie'), false);

  const api = read('apps/api/src/app.ts');
  assert.equal([...api.matchAll(/reply\.setCookie\(/g)].length, 2, 'exactly two cookies are set');
  assert.ok(notice.includes('two necessary cookies'));
  assert.ok(notice.includes('httponly and samesite=strict'));
});

test('no analytics or tracking code exists, and the notice says so', () => {
  const sources = [
    'apps/web/src/app/layout.tsx',
    'apps/web/src/app/providers.tsx',
    'apps/api/src/app.ts',
    'apps/api/src/main.ts',
  ]
    .map(read)
    .join('\n')
    .toLowerCase();
  for (const tracker of [
    'gtag',
    'posthog',
    'plausible',
    'mixpanel',
    'hotjar',
    'sentry',
    'segment',
  ]) {
    assert.equal(sources.includes(tracker), false, `${tracker} must not be wired in silently`);
  }
  assert.ok(notice.includes('no third-party analytics or tracking script'));
  assert.ok(notice.includes('no waitlist or invite system'));
  assert.ok(notice.includes('no public support or waitlist form'));
});

test('external processors named in code are named in the notice', () => {
  assert.ok(read('packages/core/src/email-otp-delivery.ts').includes('api.resend.com'));
  assert.ok(notice.includes('email is delivered through resend'));
  assert.ok(
    notice.includes('retention and\nopen/click-tracking settings') ||
      notice.includes('open/click-tracking'),
  );
  for (const source of ['greenhouse', 'lever', 'ashby', 'workable']) {
    assert.ok(notice.includes(source), `notice must name the ${source} launch candidate`);
  }
  assert.ok(notice.includes('does not contain your profile, resume, email address or search'));
  // Discovery is closed today: no source has an approved permission profile.
  assert.match(
    read('packages/shared/src/job-source-policy.ts'),
    /APPROVED_JOB_SOURCE_PROFILES[^=]*=\s*\n?\s*jobSourcePermissionProfileSchema\.array\(\)\.parse\(\[\]\)/,
  );
  assert.ok(notice.includes('no source is currently approved, so discovery is'));
});

test('logs, rate limits and retention claims match the implementation', () => {
  assert.ok(notice.includes('route template (never the full url or query string)'));
  assert.ok(notice.includes('hashed ip address and hashed email address'));
  assert.ok(notice.includes('request bodies, codes, passwords and tokens are not logged'));
  assert.ok(notice.includes('one-time codes expire after five minutes'));
  assert.ok(notice.includes('30 days by default'));
  assert.ok(notice.includes('weekly retention sweep'));
  // Gaps must be stated as gaps, not promised away.
  assert.ok(notice.includes('no self-service account-deletion'));
  assert.ok(notice.includes('no\napplication backup') || notice.includes('no application backup'));
  assert.ok(notice.includes('rotate\nby size') || notice.includes('rotate by size'));
  assert.equal(notice.includes('encrypted backups within 90 days,'), false);
  assert.equal(notice.includes('security logs within 180 days'), false);
  // 2026-12-19 reconciliation: no invented deletion schedule; the only
  // 30-day rights figure is the implemented request due date.
  assert.ok(notice.includes('no promised 30/90/180-day deletion schedule'));
  assert.ok(notice.includes('30-day due date'));
});
