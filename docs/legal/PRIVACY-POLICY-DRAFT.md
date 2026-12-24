# CareerScope Privacy Notice

**Status: DRAFT — NOT APPROVED, NOT EFFECTIVE, AND NOT FOR PUBLICATION.**
Internal review completed 2026-12-18 (see
`docs/readiness/INTERNAL-REVIEW-RECORD.md`). This is not legal advice and
Muse is not licensed counsel. Registration remains disabled and no
acceptance is collected under this draft until the owner approves the final
text, placeholders are completed, and it is published at a public HTTPS URL.

Version: [VERSION] · Effective date: [EFFECTIVE DATE]

## 1. Who is responsible

CareerScope is operated by [PROPRIETOR LEGAL NAME], a sole proprietor based
in India, acting as Data Fiduciary under the Digital Personal Data
Protection Act, 2023 ("DPDP Act"). Contact and grievance contact:
admin@careerscope.tech; postal address: [POSTAL ADDRESS]. This notice is
available in English. [OWNER DECISION REQUIRED BEFORE PUBLICATION:
whether Telugu and Hindi versions of this notice are published with the
operative version. The interface consent labels are translated, but this
notice itself currently exists in English only, and the operative version
must not claim otherwise.]

## 2. What we process and why

We process only what the workspace needs, for the purposes stated. The
categories below were checked against the application code and database
schema on 2026-12-18; anything the service does not collect is stated as
such rather than left ambiguous.

- **Sign-in, account security and recovery** (basis: your consent / contract): account email address, email-verification time, account role, password hash (only for accounts that have a password), authenticator (TOTP) secret stored encrypted and its last-used counter, recovery email address and its confirmation time, and a pending new email address during an email change (stored as plain text until the change completes, is replaced or cancelled, or the expired request is swept — see §5)
- **Email verification** (basis: your consent / contract): one-time-code records: an HMAC-derived identifier of the email address, a digest of the code (never the code itself), attempt count, expiry, purpose (sign-in, sign-up, recovery or email change) and, for sign-up, the terms/privacy/marketing versions presented and the age-screen result
- **Keeping you signed in, showing and revoking your devices, new-device alerts** (basis: your consent / contract): session records: digests of access and refresh tokens (never the raw tokens), creation, expiry, last-refreshed and revocation times, and a coarse device label derived from your browser's user-agent string (for example "Chrome on Android" — the full user-agent string is not stored)
- **Proving what was presented and agreed, honouring withdrawal** (basis: legal obligation / your consent for marketing): terms acceptance, privacy-notice acknowledgement and marketing-consent records: document, version, accepted/withdrawn and time, kept as an append-only ledger
- **18+ eligibility** (basis: legal/contractual requirement): age-screening result (the date of birth you enter is used for the check and is not retained)
- **Matching, workspace and application preparation** (basis: your consent): profile you enter: full name, contact email and phone, location, career stage, education, work-experience and project summaries, graduation year, LinkedIn/GitHub/portfolio links, target roles, skills, preferred locations, remote preference, minimum salary and currency, employment types, excluded keywords and companies, current and expected compensation, notice period and availability, preferred contact method, relocation willingness, years of experience, a reduced-motion accessibility preference, scheduled-discovery on/off, and candidate-declared verification claims (type, issuer, reference and date — stored as claimed and unverified; we do not check them against issuers); and an optional candidate attestation that your profile details are your own and accurate, with an optional short statement you write and the review state of that claim (pending, claim reviewed, rejected, suspended or withdrawn) — this is a claim review only, your identity is not verified, we do not ask for or store identity documents for it, no badge is shown, and withdrawing the claim clears the statement and confirmations
- **Your workspace** (basis: your consent): profile picture you upload, normalised and stored in the database, readable only by your own account
- **Resume review and matching** (basis: your consent): resume files (encrypted at rest with AES-256-GCM in private storage) and their metadata (size, file type, target role, version), parsed fields, extracted text (encrypted at rest when the production cipher is configured), your corrections to parsed fields, your corrections to parsed skills, quality-check results, and resume builder documents you save (structured versions you choose to keep, with title, template and version number)
- **Permitted job discovery, matching and trust signals** (basis: your consent / legitimate use under dpdp where applicable): search requests and a snapshot of the matching-relevant profile (location and preferences) taken when a search starts, per-source outcomes, job records collected for you, your feedback reason on a posting, records of when a posting was first and last seen in your searches, saved searches you create (name, search words, alert schedule and when an alert last ran), and offer details you capture for comparison (label, currency and the annual pay components you enter; breakdowns are calculated from those figures and offers are never shared with recruiters)
- **Candidate-managed tracking** (basis: your consent): saved jobs and application tracking, including custom application stage names you create: posting snapshot, status, notes, tags, application evidence you record, employer acknowledgement details you enter (date, source, reference), withdrawal reason and note you record, status suggestions you approve or reject from application email text you paste (only the suggested status, confidence, matched phrases, a hash and the length of the pasted text are kept — the pasted text itself is not stored, and no mailbox is read), application-email checks you run by pasting email text (classified in memory only; neither the text nor the result is kept, and no mailbox is read), a history of status/note/tag changes, your own skill study plan entries you create (skill name, your reported status, optional target date and note; no courses or learning material are added for you), and networking contacts you record yourself (name, optional company, role, how you know them, optional email and profile link, last-contacted and follow-up dates and your note — details of other people, so only enter what you are entitled to record; CareerScope does not discover, message or verify these people and never shares your contacts)
- **Interview preparation and in-app reminders** (basis: your consent): interview rounds you plan: title, date/time and time zone, format, status, contacts you enter (names and details of other people — only enter what you are entitled to record), checklist items, notes, reminder time, links to your resume versions, and structured feedback you record yourself after a round (outcome, outcome reason, strengths, improvements, and any follow-up action and date — recorded by you, never supplied by an employer); optional voice practice in mock interviews uses your browser's own speech features — CareerScope does not receive, upload or store audio or transcripts, dictated text only fills the answer box on your device for you to edit, and your browser's speech service and its privacy terms apply to recognition
- **Notifications inside CareerScope** (basis: your consent): in-app notifications (including employer-account updates for employer owners and admins, when the recruiter features are separately enabled), notification delivery records, and your notification preference (per-kind in-app/email choices, language, time zone, quiet hours, digest timing and job-match threshold)
- **Account recovery under operator identity check** (basis: your consent / contract): support cases opened by an operator when you cannot access your mailbox: the reason recorded, who opened the case, and open/close/expiry times. There is no public support or waitlist form in the service; support and grievances are handled by email (see §10)
- **Recruiter and referral features (not available until separately enabled after legal approval)** (basis: your consent): employer name and domain and employer team membership and employer team invitations for employer accounts, employer job postings, employer verification status and the audit record of verification requests and decisions (no identity documents are collected for verification), your recruiter discoverability consent (written only by you; profile photos are never shown to recruiters), recruiter invitations, messages between you and the employer team on an accepted invitation, and interview schedules proposed to you (including the meeting details shared with you), referrer company association, and referral requests and outcomes, and messages between the two participants. These features are disabled by default and collect nothing while disabled; revoking a referral erases its shared details and deletes its message thread.
- **Safety, moderation and your privacy rights** (basis: legitimate interests / legal obligation): moderation reports you submit and any appeal, records of subjects hidden by a moderation decision, internal fraud-investigation records tied to a moderation case (summary, evidence notes and decision outcome recorded by moderators; not shown to the reporter or the subject, and kept with staff references removed if a staff account is erased), privacy requests you submit (access, erasure or rectification) with their status and due date, and an AI usage ledger records (feature, model, outcome, token counts and cost only; no prompt, response or account identifier) content guides written by administrators (the guide text, its editorial state, and which administrator wrote or last edited it; published guides are public reading and drafts are administrator-only), a daily ai spend counter for your account (the UTC day, settled cost and attempt count only, so one account cannot use the whole shared AI budget; no prompt or response text, and the counter is deleted with your account), a shared AI budget counter (one service-wide total of settled and reserved AI cost and attempt count only, with no account identifier, prompt or response text, so the overall AI budget cap holds across restarts), and an append-only audit log of privileged actions by moderators and administrators (actor, action, target and time; secrets are redacted and free-text notes are not copied into the log).
- **Abuse prevention, reliability** (basis: legitimate use / legal obligation): security and operational records: rate-limit counters keyed by hashed IP address and hashed email address (the raw addresses are not the counter keys), and request logs containing a random request id, method, route template (never the full URL or query string), status, duration and whether the request was authenticated. Error logs record the error name/code, not its message. Request bodies, codes, passwords and tokens are not logged
- **Marketing email only if you opt in** (basis: separate, withdrawable consent): optional product-update preference

We do not sell personal data. We do not share your profile, profile picture
or resume with employers or recruiters, and profile visibility is
private-only in the service; anything you send to an employer yourself
(for example by following an application link) is your own disclosure.
There is no advertising, no third-party analytics or tracking script, and
no waitlist or invite system in the service.

Email is delivered through Resend. For a verification code, Resend
receives the recipient address, the code and the message text; for
security notices (for example a new-device sign-in alert, recovery-address
changes, or an email-change notice) it receives the recipient address and
a notice that can include the coarse device label and the time of the
event. The HTML version of these emails can reference the CareerScope
logo hosted on our web origin, so opening the email may cause your mail
client to request that image from our server, which exposes your IP
address and mail-client details to the hosting infrastructure as with any
web request. [BEFORE PUBLICATION: confirm Resend's retention and
open/click-tracking settings for the production account and state them
here; they are account settings, not code, and have not been validated.
Verified from code 2026-12-19: the send payload carries no tracking,
tag or custom-header fields, so any open/click tracking would come only
from account/domain settings, which remain unverified.]

Job discovery, when a source has an approved permission profile, requests
public job-board listings from that source (currently the launch
candidates are the Greenhouse, Lever, Ashby and Workable board APIs). The
request does not contain your profile, resume, email address or search
keywords; the source sees our server's IP address and a CareerScope
user-agent string. No source is currently approved, so discovery is
closed until one is. A periodic check may request the application URL of
a job you saved to see whether it still responds; that request likewise
carries no account data. Hosting, database and storage processors act on
our instructions; the current processor list is available on request at
admin@careerscope.tech and will be published with the operative version.
AI features are off unless expressly enabled. The resume bullet wording
suggestion works with built-in rules while AI is off and sends nothing to
any provider; if AI is expressly enabled for a deployment, only the one
bullet the candidate submits for a suggestion is sent to the AI provider
(OpenRouter) under zero-data-retention, no-data-collection routing, the
bullet is not stored by the service, and AI wording that adds facts absent
from the bullet is rejected. Any further AI feature will state what is
sent to which provider before use.

## 3. Consent and your rights

Where processing is based on consent, you may withdraw it as easily as you
gave it (in settings or via admin@careerscope.tech); withdrawal stops
future processing for that purpose and may limit features that need the
data. Under the DPDP Act you may: access a summary of your personal data
and processing; correct, complete, update or erase it; nominate another
person to exercise your rights if you die or are incapacitated; and
grieve to us and then to the Data Protection Board of India. We respond to
rights requests within 30 days after verifying identity. Marketing consent
is separate, unchecked by default, optional and withdrawable; sign-in
messages are not marketing.

There is no self-service account-deletion control in the service. You may
open an access, rectification or erasure request in Settings (or by email to
admin@careerscope.tech). After identity verification, an administrator
completes it: a completed access request lets you download a JSON export of
your stored data (never passwords, authenticator secrets, token digests,
profile-photo bytes or resume file contents); rectification applies the
corrected profile fields; erasure first removes stored resume objects, then
deletes the account and its workspace rows. The completed request and the
audit entry proving it was honoured are retained with the link to your
account removed. Requests carry a 30-day due date in the service and are
flagged overdue after it. Erasure deletes the live account and workspace
data as described; it does not promise deletion from backups or
third-party processors, whose copies (if any) follow their own verified
rotation — see §5. There is no promised 30/90/180-day deletion schedule:
earlier drafts stated one, it was never implemented, and it has been
removed.

## 4. Children

CareerScope is for users 18 and above. We do not knowingly process a
child's personal data; if we learn an account belongs to a child, we will
delete it.

## 5. Retention and deletion

Account and workspace data is kept while your account is active, except
for the routine expiries the service actually enforces:

- One-time codes expire after five minutes and are deleted when used,
  exhausted, replaced or invalidated.
- Sessions expire (access after 15 minutes, the refresh family after 30
  days) and expired session records are swept on sign-in and by the
  retention job.
- A pending email-change request expires after five minutes; the proposed
  address it holds in plain text is removed when the change completes, is
  replaced or cancelled, or by the weekly retention sweep after expiry,
  whichever comes first. An abandoned address can therefore remain until
  the next weekly sweep after its five-minute expiry.
- Search runs, their job records and progress events are deleted by the
  retention job once they are older than the configured retention window
  (30 days by default), provided the job is scheduled and runs. Saved
  jobs you kept are not deleted by that job.
- A support case stops being usable after 24 hours; the case record itself
  (reason, operator, times) is retained as an account-security record.
- Acceptance and marketing-consent ledger entries are append-only and are
  retained as proof of what was agreed and withdrawn.
- Job records from permitted sources are retained only as their
  permission allows.

[BEFORE PUBLICATION — verify against the deployed service: (1) backup
existence and retention — no production server exists yet and there is no
application backup, so no backup-deletion period may be promised until backups
exist and their rotation is verified; (2) log retention — container logs
rotate by size (10 MB × 5 files per service in the production compose
file), not by a fixed number of days, so any day-based log-retention
statement must be measured against the real deployment first. The
account-erasure/export process itself is implemented (see §3); what
remains unverified is only backup/log/processor copy rotation.]

## 6. Security and breaches

Controls include server-side sessions with hashed tokens, owner-scoped
authorization, CSRF/origin checks, encrypted private resume storage,
rate limiting, and log redaction. No system is perfectly secure. If a
personal-data breach occurs, we will notify affected users and the Data
Protection Board of India as required by the DPDP Act and applicable rules,
and take remedial steps.

## 7. Cookies and browser storage

We use two necessary cookies, both HttpOnly and SameSite=Strict (Secure on
HTTPS): a short-lived access cookie sent to `/api` paths, and a rotating
refresh cookie sent only to the session-refresh path. They keep you signed
in and are not used for tracking. The browser's local storage holds only
your interface-language choice and your light/dark theme choice; no
account data is stored there. We do not use advertising or analytics
cookies, and no third-party script runs in the service. Any analytics
added later will be disclosed here before use.

## 8. Cross-border processing

Processors (for example email delivery) may process data outside India.
Transfers comply with DPDP Act requirements and any government
restrictions in force; we contractually require equivalent protection.

## 9. Changes

Material changes will be notified in the service or by email before they
take effect, with a new version identifier. Earlier accepted versions
remain available on request.

## 10. Grievance

Contact admin@careerscope.tech. We acknowledge grievances within 48 hours
and aim to resolve them within 30 days. If unresolved, you may complain to
the Data Protection Board of India.

## Approval record (complete before publication)

- Final version identifier and content hash: [ ]
- Approved by (owner): [ ] Date: [ ] Effective date: [ ]
- Published URL: [https://careerscope.tech/legal/privacy]
- Processor list published: [ ] Languages: [ ]
- Resend retention/tracking settings confirmed: [ ]
- Erasure process/timeline, backup retention and log retention verified
  against the deployed service: [ ]
