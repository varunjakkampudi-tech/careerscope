# Counsel brief — CareerScope registration legal approval (item 2.05, blocker B-03)

Status: READY TO SEND TO COUNSEL. Registration stays disabled until every
approval-checklist item below is complete. Prepared 2026-12-18. This brief is
not legal advice and does not approve anything.

## Product facts a reviewer needs

> Gate clarification (2026-12-19): this brief supports the owner's informed
> self-approval, which is the B-03 gate. Licensed-counsel review is
> optional/recommended before public registration at scale or payments —
> not a blocker, and never claimed unless it actually happens.

- Candidate-controlled job discovery and application tracking. Private
  single-owner workspace per account. No automatic job applications; nothing
  sent or shared on the candidate's behalf. Recruiter access restricted/not
  offered. Profile photos owner-only.
- Auth: email OTP (Resend). Registration gate in code requires ALL of:
  `REGISTRATION_ENABLED=true`, versioned HTTPS legal URLs, email OTP enabled,
  no test-access mode; otherwise 404, no code sent, nothing persisted
  (`apps/api/src/unauthorized-access.test.ts`).
- Data: account email, profile/resume claims, encrypted resume files
  (AES-256-GCM at rest), parsed resume text (encrypted), saved jobs,
  application tracking, sessions, audit/security logs. Age screening result
  only; date of birth not retained.
- Drafts to review: `docs/legal/TERMS-OF-SERVICE-DRAFT.md`,
  `docs/legal/PRIVACY-POLICY-DRAFT.md` (both marked NOT APPROVED, NOT
  EFFECTIVE, NOT FOR PUBLICATION). Supporting: `docs/PRIVACY.md`,
  `docs/AUTHENTICATION.md`, `docs/BLOCKERS.md`.

## Inputs only the owner can supply

1. Legal entity: sole proprietor operating CareerScope (decided
   2026-12-18), public contact admin@careerscope.tech. Still needed from
   the owner: proprietor's exact legal name and postal address for the
   operative text, privacy/grievance officer designation, jurisdiction,
   governing law, dispute forum.
2. Operative Terms: eligibility/age, account suspension/termination, support
   and recovery commitments, candidate-content licence/responsibilities,
   acceptable use, disclaimers, liability cap, indemnity, consumer rights.
3. Privacy: retention schedule by data class (records, encrypted files,
   parsed results, caches, queues, logs, backups, processors),
   deletion/export/consent-withdrawal behaviour + timelines, legal basis
   (incl. India DPDP Act applicability), cross-border processing,
   processor/subprocessor list (hosting, Resend, any AI provider if enabled),
   cookie inventory, breach/incident notice procedure.
4. Marketing opt-in language + version, if offered (optional, withdrawable).
5. Languages of operative text (en; te/hi if the owner decides — native review
   pack covers UI copy separately).

## Approval checklist (all required before enabling)

- [ ] Owner self-approved final Terms text + version identifier + content hash
- [ ] Owner self-approved final Privacy Notice text + version + content hash
- [ ] Approver name, approval date, effective date recorded
- [ ] Published at public HTTPS URLs (plan below), reachable without login
- [ ] Env set on host: `LEGAL_TERMS_URL`, `LEGAL_PRIVACY_URL`, versions,
      `APP_ORIGIN` public HTTPS, `EMAIL_OTP_ENABLED=true`
- [ ] Owner release decision recorded; only then `REGISTRATION_ENABLED=true`
- [ ] Smoke test: register new account, acceptance recorded with versions;
      incomplete-config 404 behaviour re-verified
- [ ] Traceability 2.05 promoted with owner self-approval + publication evidence; counts updated

## Public URL plan

- `https://careerscope.tech/legal/terms` and
  `https://careerscope.tech/legal/privacy` (versioned path or version shown
  on page; immutable per version — publish new version at new URL or keep
  archived copies). Hosting exists: the isolated VM deployment was
  live-verified 2026-12-22 on an earlier revision (apex HTTPS 200,
  `/api/health` ok, www redirects to apex, registration closed). The URLs
  cannot go live as approved legal text until the owner self-approves the
  final text (B-03); deploying the exact candidate with live proofs is the
  separate B-05 gate.
- Acceptance UI already links these URLs with version labels
  (`legal-acceptance.tsx`, locale keys `termsOfServiceWithVersion`,
  `privacyNoticeWithVersion`).

## What engineering does the same day approval lands

Set env values, deploy, smoke test above, promote 2.05. No code change
expected — gate is configuration-only by design.
