# Assistive-technology check pack — resume preview (item 4.06)

Status: READY FOR HUMAN TESTER with real screen reader. Automated axe/
keyboard/responsive checks already pass in CI (exact-head #1126); they do not
substitute for native AT. Prepared 2026-12-18.

## Setup

- Devices: (a) Windows + NVDA + Chrome/Edge, or (b) macOS/iOS + VoiceOver +
  Safari. One combination minimum; both preferred.
- Account: signed-in test account with one PDF resume and one DOCX resume
  uploaded (synthetic content only).
- Record: tester name, AT + version, OS/browser, date, pass/fail per step.

## Script — PDF preview

1. Navigate to Resume by keyboard only. Expected: skip link, logical focus
   order, visible focus, headings announced.
2. Open PDF preview. Expected: toggle announced with expanded state
   (`aria-expanded`), preview region labelled.
3. Page forward/back (PageDown/PageUp and buttons). Expected: page change
   announced or discoverable, focus not lost, no keyboard trap.
4. Close preview. Expected: focus returns to toggle, collapsed announced.

## Script — DOCX extracted-text preview

1. Open "Preview DOCX text". Expected: honestly labelled text-only (no
   layout/fonts/tables/images claim), disclaimer read by AT.
2. Read extracted text by heading/line navigation. Expected: coherent order,
   no duplicated/garbled announcements.
3. Page through long text; close. Expected: as PDF steps 3–4.

## Script — corrections + diagnostics (adjacent 4.08/4.11 surfaces)

1. Open corrections; each field label + checkbox announced with field name.
2. Quality diagnostics: heading, detected/not-detected states announced as
   text (not colour alone).
3. Error state: submit invalid correction. Expected: error announced
   (live region/alert), focus moves predictably.

## Sign-off

- Tester: __________ AT/version: __________ Date: ______
- Result: PASS / FAIL (list defects with step numbers)
- Evidence filed at: __________ → promote 4.06 in traceability after fixes
  (if any) + exact-head CI green.
