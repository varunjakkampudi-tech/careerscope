# Reviewer and assistive-technology options — decision pack

Status: OPTIONS READY, NO REVIEWER ENGAGED, NO SPENDING APPROVED.
Prepared 2026-12-18 under delegated decisions; spending still needs owner
approval. Packs: [NATIVE-REVIEW-PACK](NATIVE-REVIEW-PACK.md) (items 2.06,
2.10, 2.12, 4.11; also 17.14/17.15) and [AT-CHECK-PACK](AT-CHECK-PACK.md)
(item 4.06; also 17.18).

## Native Telugu/Hindi review

| Option                                                                | Cost                         | Speed     | Evidence quality            | Notes                                                                                                      |
| --------------------------------------------------------------------- | ---------------------------- | --------- | --------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Known native speakers (family/community/professional network)         | ₹0                           | Days      | Signed pack, named reviewer | Preferred first route; reviewer must be native in the language reviewed, one person only if native in both |
| Freelance native reviewers (e.g. Fiverr/Upwork language proofreading) | Small fixed fee per language | 2–5 days  | Signed pack + invoice       | Choose reviewers advertising native te/hi proofreading; send only the pack strings, no user data           |
| Professional localization agency                                      | Highest                      | 1–2 weeks | Formal sign-off             | Only if counsel requires certified translation of operative legal text                                     |

Recommendation: network route first with a 7-day deadline, freelance
fallback. Corrections land in `apps/web/src/lib/locale.ts`, regression
assertions update, CI reruns, then items promote. AI review never
substitutes.

## Assistive-technology check

| Option                                                                             | Cost                | Coverage                                                                           |
| ---------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------- |
| Self-check with free AT: NVDA (Windows), VoiceOver (macOS/iOS), TalkBack (Android) | ₹0                  | Keyboard + screen-reader pass over sign-in, resume preview, core flows per AT pack |
| Community/beta tester who uses AT daily                                            | ₹0–small honorarium | Real-usage evidence, named tester                                                  |
| Paid accessibility audit (WCAG 2.2 AA)                                             | Quoted fee          | Formal report; also evidences 17.17/17.18                                          |

Recommendation: free AT self-check first (axe/keyboard/visual already green
in CI), then one daily-AT-user session before claiming 4.06/17.18. Paid
audit only if those cannot produce sign-off or counsel/enterprise buyers
require a formal report.

## What promotes what

- Signed native pack (te + hi) → 2.06, 2.10, 2.12, 4.11 promote; 17.14/17.15
  still need hard-coded-string cleanup.
- AT pack sign-off with named tester, AT + version, flows covered → 4.06
  promotes; 17.18 needs the wider surface covered.
