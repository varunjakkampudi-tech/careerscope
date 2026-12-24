import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const web = join(root, 'apps/web/src');
const read = (path: string) => readFileSync(path, 'utf8');
const document = read(join(root, 'docs/architecture/DESIGN-SYSTEM.md'));

const walk = (directory: string): string[] =>
  readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
const files = walk(web);
const stylesheets = files.filter((file) => file.endsWith('.css'));
const sources = files.filter((file) => /[.](css|tsx?)$/.test(file));

/** Every custom property declared in any stylesheet. */
const defined = new Set(
  stylesheets.flatMap((file) =>
    [...read(file).matchAll(/^\s*(--[a-z0-9-]+)\s*:/gm)].map((match) => match[1]!),
  ),
);

/**
 * Read by CSS but not declared in a stylesheet, each with the reason it is accepted:
 * `--font-sans` (Inter) and `--font-display` (Plus Jakarta Sans) are
 * declared by next/font in app/layout.tsx.
 */
const declaredElsewhere = new Set(['--font-sans', '--font-display']);
/** Tokens read only with a fallback because nothing declares them. Currently none. */
const fallbackOnly = new Set<string>();
/** Named in the document only to record a defect that was fixed. */
const historical = new Set(['--dash-primary', '--text']);

test('the font tokens come from next/font in the root layout', () => {
  const layout = read(join(web, 'app/layout.tsx'));
  assert.match(layout, /variable: '--font-sans'/);
  assert.match(layout, /Plus_Jakarta_Sans/);
  assert.match(layout, /variable: '--font-display'/);
});

test('every token named in DESIGN-SYSTEM.md exists in a stylesheet', () => {
  const named = [...document.matchAll(/`(--[a-z0-9-]+)`/g)].map((match) => match[1]!);
  assert.ok(named.length > 40, 'the document should name its tokens');
  const missing = named.filter(
    (token) =>
      !defined.has(token) &&
      !declaredElsewhere.has(token) &&
      !historical.has(token) &&
      !fallbackOnly.has(token),
  );
  assert.deepEqual([...new Set(missing)], []);
});

test('every lead status has background and foreground tokens in light and dark themes', () => {
  const css = read(join(web, 'components/dashboard-shell.module.css'));
  // Batch 150: the token blocks are shared with the pending/error
  // state shell (`.shell, .stateShell {` and the combined dark
  // selector), so slice between those blocks instead of splitting on
  // a lone `.shell {`.
  const darkStart = css.indexOf(".shell[data-theme='dark']");
  const light = css.slice(0, darkStart);
  const dark = css.slice(darkStart, css.indexOf('\n}\n', darkStart));
  const statuses = [
    'saved',
    'applied',
    'interviewing',
    'offer',
    'rejected',
    'archived',
    'withdrawn',
  ];
  for (const status of statuses) {
    assert.ok(document.includes('`' + status + '`'), `${status} is not documented`);
    for (const part of ['bg', 'fg']) {
      const token = `--dash-status-${status}-${part}:`;
      assert.ok(light.includes(token), `light theme lacks ${token}`);
      assert.ok(dark.includes(token), `dark theme lacks ${token}`);
    }
  }
});

test('CSS and inline styles read only tokens that something defines', () => {
  const undefinedTokens = sources.flatMap((file) =>
    [...read(file).matchAll(/var[(](--[a-z0-9-]+)([,)]|[$])/g)]
      .map((match) => match[1]!)
      .filter(
        (token) =>
          // A templated name such as --dash-status-${status}-bg is covered by the status test.
          !token.endsWith('-') &&
          !defined.has(token) &&
          !declaredElsewhere.has(token) &&
          !fallbackOnly.has(token),
      )
      .map((token) => `${file.slice(root.length)}: ${token}`),
  );
  assert.deepEqual(undefinedTokens, []);
  // A fallback-only token must stay fallback-only: reading it bare would resolve to nothing.
  for (const file of sources)
    for (const token of fallbackOnly)
      assert.doesNotMatch(read(file), new RegExp('var[(]' + token + '[)]'), `${file}: ${token}`);
});

test('every component and stylesheet the document names exists and exports the named component', () => {
  const rows = [...document.matchAll(/^[|] (.+?) +[|] `((?:components|styles)[/][^`]+)` +[|]/gm)];
  assert.ok(rows.length >= 7, 'the shared components table should list its files');
  for (const [, label, path] of rows) {
    const file = join(web, path!);
    assert.ok(existsSync(file), `${path} does not exist`);
    const names = [...label!.matchAll(/`([A-Za-z]+)`/g)].map((match) => match[1]!);
    for (const name of names.filter((candidate) => /^[A-Z]/.test(candidate)))
      assert.match(
        read(file),
        new RegExp('function ' + name + '[^A-Za-z]'),
        `${path} lacks ${name}`,
      );
  }
  for (const path of [
    'components/authenticated-shell.tsx',
    'components/hero-illustration.tsx',
    'components/dashboard-shell.module.css',
    'styles/reset.css',
    'app/globals.css',
  ])
    assert.ok(document.includes(path), `${path} is not mentioned`);
});

test('every stylesheet that composes the shared panel points at a file that exports it', () => {
  const surface = read(join(web, 'styles/surface.module.css'));
  assert.match(surface, /^[.]panel [{]/m);
  const composers = stylesheets.filter((file) =>
    /composes: panel from '[./]*styles[/]surface[.]module[.]css'/.test(read(file)),
  );
  assert.ok(composers.length >= 5, 'the document says five panels share the surface');
});

test('no bare role=alert/status sites outside ui-states (17.12, Batches 37, 74, 75 and 86)', () => {
  // Batch 37 migrated 36 one-line notices to the shared NoticeState in
  // ui-states.tsx (markup unchanged); Batch 74 gave NoticeState a
  // children form and migrated 32 more multiline/children notices
  // (47 to 15, markup/copy/live-region unchanged). Batch 75 gave
  // NoticeState ariaLive/ariaAtomic/lang passthrough and migrated the
  // four notices that declared those attributes, plus two what-failed +
  // detail errors to ErrorState inline (15 to 9, copy unchanged). Batch
  // 86 gave NoticeState an `as` element choice plus ariaLabel/style
  // passthrough and migrated the last nine sites (route-level cards,
  // live regions containing retry/refresh controls, inline span badges)
  // with identical markup, so the baseline is now zero and stays there.
  const bare = files
    .filter((file) => file.endsWith('.tsx') && !file.endsWith('components/ui-states.tsx'))
    .flatMap((file) =>
      [...read(file).matchAll(/role="(?:alert|status)"/g)].map(() => file.slice(root.length)),
    );
  assert.equal(
    bare.length,
    0,
    `bare role sites returned (${bare.join(', ')}): use NoticeState/LoadingState/ErrorState`,
  );
  const uiStates = read(join(web, 'components/ui-states.tsx'));
  assert.match(uiStates, /function NoticeState/);
  // The passthrough that made the Batch 75 migrations markup-identical:
  // removing one would silently change how those notices announce.
  for (const attribute of [
    'aria-live={props.ariaLive}',
    'aria-atomic={props.ariaAtomic}',
    'aria-label={props.ariaLabel}',
    'lang={props.lang}',
    'style={props.style}',
    "const Element = props.as ?? 'p'",
  ])
    assert.ok(uiStates.includes(attribute), `NoticeState no longer passes through ${attribute}`);
});

test('reduced motion is honoured globally for the OS preference and the in-app setting (17.11)', () => {
  // Batch 75: the in-app setting already collapsed every animation and
  // transition through :root[data-reduced-motion='true'], but the
  // operating-system preference only stopped the animations individual
  // stylesheets remembered to name, so plain transitions (navigation and
  // job-card hovers, button/input border colours) kept running. Both
  // guards must carry the same declarations, and every stylesheet that
  // declares motion is covered by them because they are universal.
  const globals = read(join(web, 'app/globals.css'));
  const declarations = [
    'scroll-behavior: auto !important;',
    'animation-delay: 0ms !important;',
    'animation-duration: 0.01ms !important;',
    'animation-iteration-count: 1 !important;',
    'transition-delay: 0ms !important;',
    'transition-duration: 0.01ms !important;',
  ];
  const inApp = globals.match(/:root\[data-reduced-motion='true'\] \*,[\s\S]*?\n\}/)?.[0] ?? '';
  const osPreference =
    globals.match(/@media \(prefers-reduced-motion: reduce\) \{\s+\*,[\s\S]*?\n {2}\}\n\}/)?.[0] ??
    '';
  assert.ok(inApp, 'the in-app reduced-motion guard is missing from globals.css');
  assert.ok(osPreference, 'the OS reduced-motion guard is missing from globals.css');
  for (const declaration of declarations) {
    assert.ok(inApp.includes(declaration), `in-app guard lacks ${declaration}`);
    assert.ok(osPreference.includes(declaration), `OS guard lacks ${declaration}`);
  }
  // The guard is only meaningful while motion exists to guard: entrance
  // animations stay opt-in under no-preference, never unconditional-only.
  assert.match(globals, /@media \(prefers-reduced-motion: no-preference\)/);
  const motionFiles = stylesheets.filter((file) =>
    /(?:^|\s)(?:transition|animation)(?:-name)?:/.test(read(file)),
  );
  assert.ok(motionFiles.length >= 5, 'expected the known motion stylesheets to still exist');
});

test('status colours are tokens with dark values, no literal icon colour (17.02)', () => {
  const globals = read(join(web, 'app/globals.css'));
  for (const token of [
    '--warning-text',
    '--flag-text',
    '--excluded-text',
    '--excluded-surface',
    '--failed-text',
  ]) {
    const definitions = [...globals.matchAll(new RegExp(`${token}:`, 'g'))].length;
    assert.equal(definitions, 2, `${token} needs a light and a dark value`);
    assert.ok(globals.includes(`var(${token})`), `${token} is defined but never used`);
  }
  const dashboard = read(join(web, 'app/(app)/dashboard/page.tsx'));
  assert.doesNotMatch(dashboard, /color="#[0-9a-f]{6}"/i);
  assert.match(dashboard, /fp\.statIcon/);
});

test('one shared button system composed by saved-leads and interview organizer (17.02)', () => {
  const button = read(join(web, 'styles/button.module.css'));
  for (const rule of ['.btn {', '.btnPrimary {', '.btnSecondary {', 'min-height: 44px'])
    assert.ok(button.includes(rule), `shared button system missing ${rule}`);
  for (const file of [
    'components/saved-leads.module.css',
    'components/interview-organizer.module.css',
  ]) {
    const css = read(join(web, file));
    assert.match(css, /composes: btn(?:Primary|Secondary)? from '..\/styles\/button\.module\.css'/);
  }
});

test('one shared status pill system composed by badge and status rules (17.02)', () => {
  const pill = read(join(web, 'styles/pill.module.css'));
  for (const rule of ['.pill {', '.pillStatus {', 'var(--dash-space-1)', 'var(--dash-space-2)'])
    assert.ok(pill.includes(rule), `shared pill system missing ${rule}`);
  for (const file of [
    'components/insights-admin.module.css',
    'components/interview-schedules.module.css',
    'components/invitations-panel.module.css',
    'components/recruiter-dashboard.module.css',
    'components/referrals-panel.module.css',
    'components/saved-leads.module.css',
    'components/interview-organizer.module.css',
  ]) {
    const css = read(join(web, file));
    assert.match(css, /composes: pill(?:Status)? from '..\/styles\/pill\.module\.css'/);
    assert.doesNotMatch(css, /\.badge \{[^}]*border-radius: 999px/);
  }
});

test('one breakpoint regime: mobile below 768px, tablet 768-1024px (Fresh Path v2)', () => {
  // Batch 165: the shell has always treated 768px as tablet (icon rail,
  // bottom tab bar below 768px) and 1024px as the last tablet width, but
  // four panels switched to their mobile card at exactly 768px, the legacy
  // globals surfaces switched at 760px (leaving 761-767px in the mobile
  // shell with desktop content), and the public header / resume builder
  // left the tablet regime at 1023px. One regime everywhere now.
  const offenders = stylesheets.flatMap((file) =>
    [...read(file).matchAll(/@media[^{]*max-width:\s*(?:760|768|1023)px/g)].map(
      (match) => `${file.slice(root.length)}: ${match[0]}`,
    ),
  );
  assert.deepEqual(offenders, []);
  const shell = read(join(web, 'components/dashboard-shell.module.css'));
  assert.match(shell, /@media \(max-width: 767px\)/);
  assert.match(shell, /@media \(min-width: 768px\) and \(max-width: 1024px\)/);
});

test('entrance motion is transform-only and opt-in under no-preference (rule 6)', () => {
  // Batch 165: the interview drawer entrance was unconditional (only the
  // global reduced-motion collapse stopped it); it now follows the same
  // no-preference opt-in as the route-state and command-palette entrances.
  // No keyframe anywhere animates opacity: a fade drops text below WCAG
  // AA contrast mid-flight.
  for (const file of stylesheets) {
    const css = read(file);
    for (const keyframes of css.matchAll(/@keyframes[^{]+\{([\s\S]*?)\n\s*\}\n/g))
      assert.doesNotMatch(
        keyframes[1]!,
        /opacity\s*:/,
        `${file.slice(root.length)} animates opacity in a keyframe`,
      );
  }
  const drawer = read(join(web, 'components/interview-drawer.module.css'));
  assert.match(drawer, /@media \(prefers-reduced-motion: no-preference\) \{\s+\.drawer \{/);
  assert.doesNotMatch(drawer, /box-shadow: var\(--shadow-card\);\s+animation:/);
});

test('cards use the 16px card radius and controls the 12px control radius at every width', () => {
  // Batch 165: insights/invitations/recruiter/referrals cards were 16px on
  // desktop and only reached the selected 20px on mobile, their fields and
  // the shared button system used an 8px radius instead of the documented
  // 12px control radius, and the command palette / account menu / journey
  // card sat at 16px. Inner cards (job cards, thread bubbles, source
  // choices) keep their one-step-down radius by design.
  for (const file of [
    'components/insights-admin.module.css',
    'components/invitations-panel.module.css',
    'components/recruiter-dashboard.module.css',
    'components/referrals-panel.module.css',
  ]) {
    const css = read(join(web, file));
    assert.match(css, /\.card \{[^}]*border-radius: var\(--dash-card-radius\)/, file);
    assert.doesNotMatch(css, /border-radius: (?:8|16)px/, file);
  }
  assert.match(
    read(join(web, 'styles/button.module.css')),
    /\.btn \{[^}]*border-radius: var\(--control-radius\)/,
  );
  assert.match(
    read(join(web, 'components/command-palette.module.css')),
    /\.palette \{[^}]*border-radius: var\(--card-radius\)/,
  );
  // Fresh Path v2 token values themselves: 16px cards, 12px controls.
  const globals = read(join(web, 'app/globals.css'));
  assert.match(globals, /--card-radius: 16px/);
  assert.match(globals, /--control-radius: 12px/);
  assert.match(globals, /--canvas: #fffcf7/);
  assert.match(globals, /--accent-solid: #0b6b5b/);
  const shell = read(join(web, 'components/dashboard-shell.module.css'));
  assert.match(shell, /--dash-card-radius: 16px/);
  assert.match(shell, /--dash-canvas: #fffcf7/);
});

test('disabled controls use explicit AA colours, never opacity dimming', () => {
  // The shared button system already states this (axe CI #1151), but eight
  // panel/public stylesheets still dimmed disabled buttons with
  // opacity: 0.55, dropping their text below AA contrast. The only
  // remaining opacity in the web CSS is the dark-theme hero illustration
  // (artwork, not text).
  for (const file of stylesheets) {
    const css = read(file);
    for (const rule of css.matchAll(/:disabled[^{]*\{([^}]*)\}/g))
      assert.doesNotMatch(
        rule[1]!,
        /opacity\s*:/,
        `${file.slice(root.length)} dims a disabled control with opacity`,
      );
  }
});

test('one small-phone boundary and control radius on panel controls', () => {
  // The resume surfaces switched at 599px while every other small-phone
  // rule uses 600px, leaving exactly 600px in two regimes at once. Panel
  // buttons/selects sat at a literal 10px (8px on the analytics open
  // link) instead of the documented 12px --control-radius.
  for (const file of stylesheets)
    assert.doesNotMatch(
      read(file),
      /@media[^{]*max-width:\s*599px/,
      `${file.slice(root.length)} uses the stray 599px boundary`,
    );
  for (const file of [
    'components/insights-admin.module.css',
    'components/interview-schedules.module.css',
    'components/invitations-panel.module.css',
    'components/recruiter-dashboard.module.css',
    'components/referrals-panel.module.css',
    'components/network-contacts.module.css',
    'components/job-search-view.module.css',
    'components/saved-searches-panel.module.css',
    'components/application-analytics.module.css',
    'components/public-page.module.css',
  ])
    assert.doesNotMatch(
      read(join(web, file)),
      /border-radius: (?:8|10)px/,
      `${file} still has a literal control radius`,
    );
});

test('route modules do not drift from the Fresh Path token values', () => {
  // Fresh Path v2 (approved 2026-12-23): warm white canvas, deep teal
  // primary, amber accent. Route modules re-point tokens locally, so a
  // hand-copied value can silently drift from globals.css / the shell
  // (hover teals, mint borders and whole dark palettes had). Any local
  // redefinition of a canonical token must carry the canonical light or
  // dark value; --dash-accent stays the solid deep teal in both themes.
  const canonical: Record<string, string[]> = {
    '--canvas': ['#fffcf7', '#0c1714'],
    '--surface': ['#ffffff', '#13211c'],
    '--surface-subtle': ['#e6f4ef', '#1a2e26'],
    '--ink': ['#101828', '#f4f7f5'],
    '--muted': ['#475467', '#bccdc5'],
    '--border': ['#e7e2d9', '#2a4036'],
    '--accent': ['#0b6b5b', '#63d6ba'],
    '--accent-hover': ['#08594c', '#8ae6cf'],
    '--accent-solid': ['#0b6b5b'],
    '--accent-solid-hover': ['#08594c'],
    '--accent-tint': ['#e6f4ef', '#17362c'],
    '--accent-tint-border': ['#bfe0d4', '#2f5a4b'],
    '--teal': ['#0b6b5b', '#63d6ba'],
    '--teal-hover': ['#08594c', '#8ae6cf'],
    '--amber': ['#f2a93b'],
    '--mint': ['#e6f4ef', '#17362c'],
    '--hairline': ['#e7e2d9', '#2a4036'],
    '--control-border': ['#857a68', '#7d9489'],
    '--good': ['#0b6b5b', '#63d6ba'],
    '--focus': ['#0b6b5b', '#63d6ba'],
    '--on-solid': ['#ffffff'],
    '--dash-canvas': ['#fffcf7', '#0c1714'],
    '--dash-surface': ['#ffffff', '#13211c'],
    '--dash-surface-subtle': ['#e6f4ef', '#1a2e26'],
    '--dash-ink': ['#101828', '#f4f7f5'],
    '--dash-muted': ['#475467', '#bccdc5'],
    '--dash-border': ['#e7e2d9', '#2a4036'],
    '--dash-accent': ['#0b6b5b'],
    '--dash-accent-hover': ['#08594c', '#8ae6cf'],
    '--dash-accent-tint': ['#e6f4ef', '#17362c'],
    '--dash-accent-tint-border': ['#bfe0d4', '#2f5a4b'],
    '--dash-link': ['#0b6b5b', '#63d6ba'],
    '--dash-control-border': ['#857a68', '#7d9489'],
    '--dash-focus': ['#0b6b5b', '#63d6ba'],
    '--dash-amber': ['#f2a93b'],
    '--dash-on-accent': ['#ffffff'],
    '--dash-sidebar': ['#ffffff', '#0f1e18'],
    '--dash-sidebar-ink': ['#101828', '#f4f7f5'],
    '--dash-sidebar-muted': ['#475467', '#bccdc5'],
    '--dash-sidebar-active': ['#e6f4ef', '#17362c'],
  };
  const normalize = (value: string) =>
    value.toLowerCase() === '#fff' ? '#ffffff' : value.toLowerCase();
  const drift: string[] = [];
  for (const file of stylesheets)
    for (const match of read(file).matchAll(/^\s*(--[\w-]+):\s*(#[0-9a-fA-F]{3,8});/gm)) {
      const allowed = canonical[match[1]!];
      if (allowed && !allowed.includes(normalize(match[2]!)))
        drift.push(`${file.slice(root.length)} ${match[1]}: ${match[2]}`);
    }
  assert.deepEqual(drift, []);
});
