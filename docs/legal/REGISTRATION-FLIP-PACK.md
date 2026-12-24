# Registration flip pack

Registration is **closed**. This pack is the exact, complete list of owner
inputs and steps that turn it on. The code is flip-ready: with every input
below present, opening registration is an environment change only, and
removing any input fails startup closed
(`packages/core/src/registration-flip.test.ts`). Nothing here approves the
legal text; approval is the owner's decision, recorded in each document's
approval record. Licensed counsel is optional and is never claimed unless
it actually happens.

## 1. Owner inputs — legal identity (fill every placeholder)

In `TERMS-OF-SERVICE-DRAFT.md`:

- [ ] `[VERSION]` and `[EFFECTIVE DATE]`
- [ ] `[PROPRIETOR LEGAL NAME]` — exact legal name of the operator
- [ ] `[POSTAL ADDRESS]`
- [ ] `[GRIEVANCE NAME/ROLE]` (contact email stays admin@careerscope.tech)
- [ ] `[CITY]` — jurisdiction city for disputes
- [ ] Approval record: final version identifier, content hash, approver,
      approval date, effective date, published URL, languages

In `PRIVACY-POLICY-DRAFT.md`:

- [ ] `[VERSION]` and `[EFFECTIVE DATE]`
- [ ] `[PROPRIETOR LEGAL NAME]` and `[POSTAL ADDRESS]`
- [ ] Approval record: final version identifier, content hash, approver,
      approval date, effective date, published URL, processor list
      published, languages
- [ ] Resend retention/tracking settings confirmed in the CareerScope
      Resend account (separate login; do not use another project's account)
- [ ] Erasure process/timeline, backup retention and log retention verified
      against the deployed service

Decisions the drafts already encode and the owner confirms by approving:
eligibility/age screen (result only retained), no automatic applications,
account suspension/termination, candidate-content licence, acceptable use,
disclaimers, liability, indemnity, consumer rights, retention by data
class, deletion/export/consent-withdrawal behaviour and timelines, legal
basis, processor/subprocessor list, cookie inventory, breach/incident
notice, and the optional marketing opt-in wording and version.

## 2. Publish

- [ ] Publish the approved Terms at a public HTTPS URL
      (planned: `https://careerscope.tech/legal/terms`)
- [ ] Publish the approved Privacy Notice at a public HTTPS URL
      (planned: `https://careerscope.tech/legal/privacy`)
- [ ] Confirm both URLs serve the approved text publicly, with the version
      identifier visible, before any flag changes

## 3. Configure (host secrets, never in the repository)

Set on the API service only; workers never receive the OTP secrets:

```text
REGISTRATION_ENABLED=true
EMAIL_OTP_ENABLED=true
EMAIL_OTP_HMAC_SECRET=<at least 32 random bytes, 64 hex or 43 base64 chars>
RESEND_API_KEY=<CareerScope Resend sending key>
RESEND_FROM_EMAIL=CareerScope <noreply@careerscope.tech>
LEGAL_TERMS_VERSION=<approved terms version>
LEGAL_TERMS_URL=https://careerscope.tech/legal/terms
LEGAL_PRIVACY_VERSION=<approved privacy version>
LEGAL_PRIVACY_URL=https://careerscope.tech/legal/privacy
LEGAL_MARKETING_VERSION=<approved marketing version>
APP_ORIGIN=https://careerscope.tech
```

Startup refuses, with the setting named, if: email OTP is off, any legal
version/URL is missing, a legal URL is not HTTPS, the HMAC secret is weak,
the Resend key is missing, or the sender is not the approved address.
Recruiter portal and referrals additionally refuse to start while
registration is closed; enabling them is a separate later decision.

## 4. Verify after the flip (before announcing)

- [ ] Session endpoint reports registration enabled with the approved legal
      versions and URLs
- [ ] Sign-up form shows the age screen, Terms acceptance, Privacy
      acknowledgement and optional marketing opt-in (unchecked by default)
- [ ] A test sign-up receives the Resend code, verifies, creates the
      account, and lands on the dashboard; acceptance records carry the
      approved versions
- [ ] Sign-in for the same account works; a wrong/expired code is refused
      without revealing whether the account exists
- [ ] Duplicate sign-up for an existing email does not create a second
      account or reveal account existence
- [ ] Rate limits, resend cooldown and code expiry behave as configured
- [ ] Privacy-request and account-deletion paths work for the test account

## 5. Roll back

Set `REGISTRATION_ENABLED=false` and restart the API. Sign-up closes
immediately (no code sent, nothing persisted); existing accounts keep
signing in. Legal documents stay published for existing users.

## What stays closed regardless

No automatic job applications. Profile photos stay owner-only. Recruiter
portal and referrals stay flagged off until separately approved. Provider
sources stay disabled until each permitted-use profile is approved (B-06).
