# Security Policy

CareerScope handles private candidate data — resumes, profile details and
application history — so security reports are taken seriously.

## Reporting a vulnerability

**Do not open a public GitHub issue for a security vulnerability.**

Report it privately through GitHub's private vulnerability reporting:

1. Go to the repository's **Security** tab.
2. Choose **Report a vulnerability**.
3. Describe the issue, the affected component, and steps to reproduce.

If private vulnerability reporting is unavailable to you, open a minimal
public issue that says only that you have a security report to share —
without any technical details — and a maintainer will arrange a private
channel.

Please include, where you can:

- the affected page, endpoint or component;
- steps to reproduce, with test data only — never real candidate data;
- the impact you believe it has;
- any suggested fix.

Do not access, modify or exfiltrate other people's data while testing, and
do not run denial-of-service or social-engineering tests against the
project or its users.

## What to expect

- Reports are acknowledged as promptly as practical; there is no formal
  response-time guarantee and no bug-bounty programme.
- We will work with you to understand and fix the issue, and credit
  reporters who wish to be credited once a fix is released.
- Please give us a reasonable opportunity to fix the issue before any
  public disclosure.

## Supported versions

Only the latest code on `develop` (and `main`, once synced for deployment)
is supported. Older commits do not receive security fixes.

## Security documentation

The implemented controls and validation boundaries — sessions, ownership
scoping, CSRF and origin checks, encrypted private resume storage, rate
limits, CSP and network topology — are documented in
[docs/SECURITY.md](docs/SECURITY.md). This file covers only how to report
problems; it intentionally does not duplicate that document.
