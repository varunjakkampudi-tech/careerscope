# Verification claims and profile visibility — owner decision note (items 3.14/3.15)

Status: **DECIDED 2026-12-18** under the owner's decision delegation
(owner instructed Muse to decide everything with best decisions).
Muse accepted the recommendations below: claims-only (3.14) and
private-only (3.15); both items are verified with CI #1126 evidence. Nothing here enables
public registration (still disabled, B-03), recruiter access, or auto-apply.

## What is implemented now

- **3.14 Verification claims, not verification.** A candidate can add, edit and
  delete up to 20 claims (type, issuer, reference or HTTPS link, date) on
  their own profile. The server always stores status `claimed-unverified`;
  clients cannot supply a status, stored values are forced back to
  `claimed-unverified` on read, and the UI labels every claim
  "Claimed — not verified". No identity check, KYC, issuer lookup or document
  review happens, and claims are owner-only with no public/recruiter read path.
- **3.15 Private-only visibility.** The explicit setting defaults to and only
  accepts `private`, enforced server-side (public/recruiter values are
  rejected with 400). The editor shows recruiter/public options disabled with
  honest copy. No profile data or photo is exposed to anyone but the owner.
- Storage reuses the profile JSONB document (bounded, owner-scoped); no
  migration was needed. Dedicated endpoints are the sole writers after
  profile creation, and profile form saves preserve the stored values.

## Options for real verification (3.14)

1. **Claims only (current).** Zero cost, zero new personal-data risk, honest
   labelling. Downside: no trust signal for employers; the word
   "verification" must never be used for these claims in marketing or UI.
2. **Lightweight checks.** Verify control of linked profiles (for example a
   code placed on a public profile) or email-domain affiliation. Moderate
   build, no document handling, but each check type needs its own evidence,
   expiry/recheck and revocation policy before any tick is shown. Prior
   branch work (`codex/stage03-item-314-verification`) sketched lifecycle
   primitives for this and was deliberately not merged as-is.
3. **Document/KYC verification via a provider.** Strongest signal, but adds
   cost per check, sensitive-document handling, retention/deletion duties,
   vendor review, fraud/appeal operations and legal review. Not compatible
   with launching before the B-03 legal gate and a consent model exist.

**Recommendation:** stay with option 1 until recruiter visibility is actually
approved; then add option 2 check types one at a time with written evidence
policies. Treat option 3 as a separate, counsel-reviewed project.

## Options for visibility (3.15)

1. **Private only (current).** Matches the restricted-recruiter constraint and
   B-03. No consent model needed.
2. **Recruiter-visible field allowlist.** Candidate opts in per field; needs a
   recruiter surface, consent/withdrawal semantics, audit logging and legal
   text first. Prior branch work (`codex/stage03-item-315-visibility`)
   explored an allowlist but allowed opting in before those gates, so it was
   not reused.
3. **Public profile.** Highest exposure and abuse surface; not recommended
   for this product stage.

**Recommendation:** keep option 1. Revisit option 2 only together with the
recruiter portal stage and B-03 approval.

## Decision recorded (2026-12-18)

- Claims-only (option 1) accepted for 3.14; no KYC, no verified badge.
- Private-only (option 1) accepted for 3.15; wider visibility deferred to
  the recruiter stage with B-03 and a consent model.
- Both items promoted to `verified` in the roadmap traceability with
  exact-head CI #1126 (`803b476`) evidence.
