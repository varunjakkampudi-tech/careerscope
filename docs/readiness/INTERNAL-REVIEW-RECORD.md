# Internal review record — legal, Telugu/Hindi, screen reader (2026-12-18)

Owner instruction 2026-12-18 21:20 IST: Muse acts as internal reviewer
(counsel-style legal review, Telugu/Hindi native-level review, screen-reader
review) to the highest practical standard.

**Honesty boundary**: Muse is not licensed counsel and not a human native
speaker or screen-reader user. This record evidences a completed internal
review only. It does **not** promote items whose gate is formal external
sign-off (2.05 owner-approved published text; 2.06/2.10/2.12/4.11
human native sign-off; 4.06 human AT session). ChatGPT cross-check was not
available to this subagent (no browser access); closest available route was
Muse-only review, recorded here.

**Approval gate (clarified 2026-12-19, supersedes earlier counsel-gate
wording):** licensed-counsel approval is not legally required to publish
these drafts as sole proprietor and is **not** a blocker. The gate is the
owner's informed self-approval of the final text + placeholders filled +
publication at public HTTPS URLs; registration stays disabled until then.
A licensed-counsel check remains an optional, recommended improvement
before public registration at scale or taking payments. No document may
claim counsel approval that has not happened.

## Legal review (Terms + Privacy, sole proprietor, India)

Reviewed against: Information Technology Act 2000, DPDP Act 2023 (consent,
notice, rights, children, breach notification, grievance, cross-border),
Consumer Protection Act 2019 + E-Commerce Rules 2020 (grievance timelines,
no unfair terms), and actual product behaviour (OTP auth, encrypted
resumes, no auto-applications, no recruiter sharing, free service,
registration disabled).

Outcome: both drafts rewritten publish-ready in `docs/legal/` — operative
clauses now drafted (eligibility 18+, content licence limited to operating
the service, acceptable use, free-service/fees, liability cap with
non-waivable-rights carve-out, indemnity, grievance 48h/30d, India law,
DPDP rights/retention as actually implemented (see correction below),
breach notice,
cookies, cross-border). Remaining placeholders only the owner can fill:
proprietor legal name, postal address, grievance name/role, jurisdiction
city, version/effective date. Contact: admin@careerscope.tech.

Risks flagged for owner approval: (1) processor list must be published
with the operative version; (2) liability cap at fees paid (₹0 free) must
be owner-approved; (3) DPDP rules/commencement must be re-checked at
publication; (4) backup/log/processor copy rotation is unverified (no
production server yet), so no backup-deletion period is promised.
Approval pack for owner self-approval is delivered via the goal files;
drafts stay NOT APPROVED until then.

**Correction (2026-12-19 reconciliation):** an earlier version of this
record and of the approval pack stated a 30/90/180-day deletion
commitment (primary/backups/security logs) and said deletion/export was
not built and must be honoured manually. Both were wrong against the
implemented service and have been removed everywhere. Actual implemented
behaviour (Batch 9): no instant self-service deletion; the user opens an
access/rectification/erasure request in Settings (30-day due date,
overdue flag) and an administrator completes it — access unlocks a JSON
export (never passwords, TOTP secrets, token digests, photo bytes or
resume contents), rectification applies bounded profile fields, erasure
removes stored resume objects first, then deletes account/workspace rows,
retaining the completed request and audit entry with the account link
removed. The only 30-day figures that stand are the rights-request due
date and the grievance-resolution aim; there is no 90/180-day promise.

## Telugu/Hindi review (full catalogue, 306 keys × te/hi)

Every string reviewed for meaning vs English, natural word order,
respectful register, technical terms, legal accept-vs-acknowledge
distinction, generic recovery responses (no account-existence leak),
72-hour/six-digit/five-minute facts, and no verification claims in resume
diagnostics. 18 corrections applied in `apps/web/src/lib/locale.ts`,
including: legal review verb (సమీక్షించండి), recovery availability wording,
signed-in state, single-user workspace, full source-permission sentence
(was truncated vs English), page-of separator, duplicate (నకలు, not నకిలీ
"fake"), education/experience "claims" restored, Hindi पुष्टि forms,
source-health acceptance grammar, connection-retry meaning, session-expiry
tautology, age-screening term. Parity/distinctness regression tests rerun.

## Screen-reader review (tooling available here)

Checked: landmarks/skip link, labels, live regions, focus, axe suite in
CI, keyboard paths. Fix applied: `<html lang>` now syncs with the
interface locale (WCAG 3.1.1 language of page) in `setInterfaceLocale` and
the authenticated shell, so Telugu/Hindi is pronounced correctly instead
of as English. Remaining: no human NVDA/JAWS/VoiceOver/TalkBack session
evidence — 4.06/17.18 stay partial until that session happens
(REVIEWER-AT-OPTIONS free-first route).

## Promotion decision

No item promotes on internal review alone. Gaps for 2.05, 2.06, 2.10,
2.12, 4.06, 4.11, 17.14, 17.15, 17.18 updated to record internal review
complete + exact formal gate remaining.
