/**
 * Visual regression for the public sign-in screen and every public
 * route in light and dark themes, every signed-in route's empty or
 * restricted state in both themes, and every route that can hold owner
 * data in its populated state in both themes, with synthetic owner data,
 * at mobile, tablet (768px) and desktop widths, plus every
 * route/state/theme/width combination in Telugu and Hindi, the
 * open overlay states (account menu, notifications, command palette
 * and the mobile More sheet) over the populated dashboard, and the
 * auth-notice and route-failure states (expired session, rate-limited
 * sign-in, not-found, workspace unavailable on both sides of the
 * session boundary), the published-guide states (the resources index
 * card, the populated guide, its loading note and its missing-slug
 * state) and the route error boundary recovery card, the modal dialog
 * states (the blocking
 * legal-acceptance dialog over the dashboard and the interview drawer
 * over an application detail), the loading skeleton states (the public
 * route loader and the in-shell workspace skeleton, each held open by
 * delaying the target route's script chunk during a real navigation),
 * and the 320px narrow regime for the core settled screens (sign-in
 * and the populated dashboard, saved, applications and jobs routes).
 * The
 * baselines are PNG files in
 * scripts/tests/visual-baselines,
 * each also stored as a base64 text twin (`<name>.png.b64`) so the exact
 * pixels can travel through text-only snapshot pushes; when the PNG itself
 * is absent the twin is decoded and compared instead. They must be generated
 * on the same Linux image CI uses, because font
 * rasterisation differs between operating systems. The dashboard capture mocks
 * the network boundary with an authenticated session and empty owner data and
 * freezes the clock, so the greeting and relative times never move the pixels.
 *
 * Usage:
 *   CAREERSCOPE_VISUAL_BASE=http://127.0.0.1:5280 node --import tsx scripts/tests/visual-regression.ts
 *   Add VISUAL_UPDATE=1 to write the baselines instead of comparing.
 *   Add VISUAL_FILTER=<substring> to run only screens whose name contains
 *   it (for example `-tablet` or `-te-`), so adding one regime never
 *   regenerates — and churns — every existing baseline.
 *   Add VISUAL_SHARD=<index>/<count> (Batch 152) to run one interleaved
 *   slice of the selected screens, so a full compare can run as several
 *   parallel processes on a small machine; the shards together cover
 *   every selected screen exactly once.
 *   Add VISUAL_COVERAGE_ONLY=1 to run only the coverage guard (screen
 *   list vs baseline twins vs app routes, see visual-coverage.ts) and
 *   exit before any capture; the guard also runs before every capture.
 *
 * Stitch v2 regime (design implementation):
 *   VISUAL_REGIME=stitch captures every app route and forceable state
 *   at desktop 1440x900, tablet 768x1024 and mobile 390x844 (see
 *   visual-stitch-matrix.ts), compares each capture with its
 *   self-regression baseline in visual-baselines-stitch/ when one
 *   exists, and compares landing/dashboard with the downloaded Stitch
 *   v2 design screenshots in visual-design-reference/ (dummy-data
 *   regions masked with recorded reasons; the masked share and the
 *   height delta are reported beside the diff). VISUAL_SCOPE=core
 *   limits the regime to landing, dashboard and sign-in at the three
 *   widths. Missing self baselines are reported, never passed;
 *   VISUAL_REQUIRE_BASELINES=1 makes them fail. The design diff is
 *   report-only until VISUAL_DESIGN_MAX_DIFF_PCT sets a gate.
 *
 * Reporting and thresholds (both regimes):
 *   Every run writes a CI-friendly JSON report and Markdown summary
 *   (diff % per route and viewport) to test-results/ unless
 *   VISUAL_REPORT_JSON / VISUAL_REPORT_MD point elsewhere ('none'
 *   disables). The gate defaults are unchanged — channel tolerance 8,
 *   max changed ratio 0.05% — and can be overridden explicitly with
 *   VISUAL_CHANNEL_TOLERANCE and VISUAL_MAX_DIFF_PCT (or
 *   VISUAL_MAX_CHANGED_RATIO); effective values land in the report.
 *   A run collects every screen's result instead of stopping at the
 *   first regression, then exits non-zero if any gate failed.
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { appRoutePatterns, assertVisualCoverage } from './visual-coverage.js';
import {
  buildVisualReport,
  diffPercent,
  parseDesignMaxDiffPercent,
  parseVisualThresholds,
  validateMasks,
  visualReportFailed,
  visualReportMarkdown,
  type VisualDesignResult,
  type VisualMask,
  type VisualScreenResult,
} from './visual-report.js';
import {
  designComparedSlugs,
  designReferenceByName,
  designReferences,
  stitchRoutes,
  stitchStates,
  stitchViewports,
} from './visual-stitch-matrix.js';

const baseUrl = process.env.CAREERSCOPE_VISUAL_BASE ?? 'http://127.0.0.1:5280';
const updating = process.env.VISUAL_UPDATE === '1';
const nameFilter = process.env.VISUAL_FILTER ?? '';
const shardMatch = /^(\d+)\/(\d+)$/.exec(process.env.VISUAL_SHARD ?? '');
const shardIndex = shardMatch ? Number(shardMatch[1]) : 0;
const shardCount = shardMatch ? Number(shardMatch[2]) : 1;
const baselineDir = fileURLToPath(new URL('./visual-baselines/', import.meta.url));
const stitchBaselineDir = fileURLToPath(new URL('./visual-baselines-stitch/', import.meta.url));
const designReferenceDir = fileURLToPath(new URL('./visual-design-reference/', import.meta.url));
const regime = process.env.VISUAL_REGIME === 'stitch' ? 'stitch' : 'standard';
const scope = process.env.VISUAL_SCOPE === 'core' ? 'core' : 'full';
const requireBaselines = process.env.VISUAL_REQUIRE_BASELINES === '1';
// Gate defaults are the historical values (channel tolerance 8, max
// changed ratio 0.05%); environment overrides are explicit and are
// recorded in the report. See visual-report.ts.
const thresholds = parseVisualThresholds(process.env);
const channelTolerance = thresholds.channelTolerance;
const maxChangedRatio = thresholds.maxChangedRatio;
const designMaxDiffPercent = parseDesignMaxDiffPercent(process.env);

const baseScreens = [
  {
    name: 'sign-in-mobile',
    width: 390,
    height: 844,
    path: '/sign-in',
    signedIn: false,
    theme: 'light',
  },
  {
    name: 'sign-in-desktop',
    width: 1280,
    height: 800,
    path: '/sign-in',
    signedIn: false,
    theme: 'light',
  },
  {
    name: 'dashboard-mobile',
    width: 390,
    height: 844,
    path: '/dashboard',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'dashboard-desktop',
    width: 1280,
    height: 800,
    path: '/dashboard',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'dashboard-dark-mobile',
    width: 390,
    height: 844,
    path: '/dashboard',
    signedIn: true,
    theme: 'dark',
  },
  {
    name: 'dashboard-dark-desktop',
    width: 1280,
    height: 800,
    path: '/dashboard',
    signedIn: true,
    theme: 'dark',
  },
  {
    name: 'saved-mobile',
    width: 390,
    height: 844,
    path: '/saved',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'saved-desktop',
    width: 1280,
    height: 800,
    path: '/saved',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'jobs-mobile',
    width: 390,
    height: 844,
    path: '/jobs',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'jobs-desktop',
    width: 1280,
    height: 800,
    path: '/jobs',
    signedIn: true,
    theme: 'light',
  },
  // Batch 141 (17.19): the dark variants Batch 122 left open, plus the
  // applications empty state — all mocked empty owner data, frozen clock.
  {
    name: 'saved-dark-mobile',
    width: 390,
    height: 844,
    path: '/saved',
    signedIn: true,
    theme: 'dark',
  },
  {
    name: 'saved-dark-desktop',
    width: 1280,
    height: 800,
    path: '/saved',
    signedIn: true,
    theme: 'dark',
  },
  {
    name: 'jobs-dark-mobile',
    width: 390,
    height: 844,
    path: '/jobs',
    signedIn: true,
    theme: 'dark',
  },
  {
    name: 'jobs-dark-desktop',
    width: 1280,
    height: 800,
    path: '/jobs',
    signedIn: true,
    theme: 'dark',
  },
  {
    name: 'applications-mobile',
    width: 390,
    height: 844,
    path: '/applications',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'applications-desktop',
    width: 1280,
    height: 800,
    path: '/applications',
    signedIn: true,
    theme: 'light',
  },
  // Batch 142 (17.19): every remaining signed-in route's empty or
  // restricted state at both widths, so all sixteen signed-in routes
  // carry baselines. Populated states still have none; 17.19 stays
  // partial.
  {
    name: 'resume-mobile',
    width: 390,
    height: 844,
    path: '/resume',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'resume-desktop',
    width: 1280,
    height: 800,
    path: '/resume',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'skills-mobile',
    width: 390,
    height: 844,
    path: '/skills',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'skills-desktop',
    width: 1280,
    height: 800,
    path: '/skills',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'insights-mobile',
    width: 390,
    height: 844,
    path: '/insights',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'insights-desktop',
    width: 1280,
    height: 800,
    path: '/insights',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'ai-assistant-mobile',
    width: 390,
    height: 844,
    path: '/ai-assistant',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'ai-assistant-desktop',
    width: 1280,
    height: 800,
    path: '/ai-assistant',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'career-resources-mobile',
    width: 390,
    height: 844,
    path: '/career-resources',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'career-resources-desktop',
    width: 1280,
    height: 800,
    path: '/career-resources',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'settings-mobile',
    width: 390,
    height: 844,
    path: '/settings',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'settings-desktop',
    width: 1280,
    height: 800,
    path: '/settings',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'preparation-mobile',
    width: 390,
    height: 844,
    path: '/preparation',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'preparation-desktop',
    width: 1280,
    height: 800,
    path: '/preparation',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'matching-mobile',
    width: 390,
    height: 844,
    path: '/matching',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'matching-desktop',
    width: 1280,
    height: 800,
    path: '/matching',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'invitations-mobile',
    width: 390,
    height: 844,
    path: '/invitations',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'invitations-desktop',
    width: 1280,
    height: 800,
    path: '/invitations',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'referrals-mobile',
    width: 390,
    height: 844,
    path: '/referrals',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'referrals-desktop',
    width: 1280,
    height: 800,
    path: '/referrals',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'recruiter-mobile',
    width: 390,
    height: 844,
    path: '/recruiter',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'recruiter-desktop',
    width: 1280,
    height: 800,
    path: '/recruiter',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'admin-mobile',
    width: 390,
    height: 844,
    path: '/admin',
    signedIn: true,
    theme: 'light',
  },
  {
    name: 'admin-desktop',
    width: 1280,
    height: 800,
    path: '/admin',
    signedIn: true,
    theme: 'light',
  },
  // Batch 143 (17.19): dark variants for every signed-in route that only
  // had a light empty/restricted baseline, so all sixteen signed-in
  // routes carry both themes at both widths. The flagged-off routes keep
  // answering 403; their dark baselines are the same honest unavailable
  // cards, never invented invitations, referrals or employers.
  ...(
    [
      ['applications', '/applications'],
      ['resume', '/resume'],
      ['skills', '/skills'],
      ['insights', '/insights'],
      ['ai-assistant', '/ai-assistant'],
      ['career-resources', '/career-resources'],
      ['settings', '/settings'],
      ['preparation', '/preparation'],
      ['matching', '/matching'],
      ['invitations', '/invitations'],
      ['referrals', '/referrals'],
      ['recruiter', '/recruiter'],
      ['admin', '/admin'],
    ] as const
  ).flatMap(([route, path]) => [
    {
      name: `${route}-dark-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn: true,
      theme: 'dark',
    } as const,
    {
      name: `${route}-dark-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn: true,
      theme: 'dark',
    } as const,
  ]),
  // Batch 143 (17.19): populated core routes. The fixture owner below is
  // synthetic and labelled as such (Sample Candidate, example.test
  // links, candidate-entered manual leads); counts, pipeline stages,
  // analytics and insights all describe the same five leads, so no
  // screen invents a number another screen contradicts.
  {
    name: 'dashboard-populated-mobile',
    width: 390,
    height: 844,
    path: '/dashboard',
    signedIn: true,
    theme: 'light',
    populated: true,
    expectText: 'Example Technologies',
  },
  {
    name: 'dashboard-populated-desktop',
    width: 1280,
    height: 800,
    path: '/dashboard',
    signedIn: true,
    theme: 'light',
    populated: true,
    expectText: 'Example Technologies',
  },
  {
    name: 'saved-populated-mobile',
    width: 390,
    height: 844,
    path: '/saved',
    signedIn: true,
    theme: 'light',
    populated: true,
    expectText: 'Frontend Engineer',
  },
  {
    name: 'saved-populated-desktop',
    width: 1280,
    height: 800,
    path: '/saved',
    signedIn: true,
    theme: 'light',
    populated: true,
    expectText: 'Frontend Engineer',
  },
  {
    name: 'applications-populated-mobile',
    width: 390,
    height: 844,
    path: '/applications',
    signedIn: true,
    theme: 'light',
    populated: true,
    expectText: 'React Developer',
  },
  {
    name: 'applications-populated-desktop',
    width: 1280,
    height: 800,
    path: '/applications',
    signedIn: true,
    theme: 'light',
    populated: true,
    expectText: 'React Developer',
  },
  {
    name: 'insights-populated-mobile',
    width: 390,
    height: 844,
    path: '/insights',
    signedIn: true,
    theme: 'light',
    populated: true,
    expectText: 'TypeScript',
  },
  {
    name: 'insights-populated-desktop',
    width: 1280,
    height: 800,
    path: '/insights',
    signedIn: true,
    theme: 'light',
    populated: true,
    expectText: 'TypeScript',
  },
  // Batch 144 (17.19): populated states for the remaining routes that
  // can hold owner data (jobs results and saved searches, the profile
  // and resume-builder documents, skill gaps and study plan, account
  // settings, preparation report), plus the populated dark variant of
  // every populated route. The static catalogue/status routes
  // (ai-assistant, career-resources, matching) and the flagged-off or
  // candidate-restricted routes (invitations, referrals, recruiter,
  // admin) have no distinct populated state to baseline; their light
  // and dark empty/restricted baselines above are the honest screens.
  // Exact-head CI and owner acceptance remain open, so 17.19 stays
  // partial.
  ...(
    [
      ['jobs', '/jobs', 'Example Technologies'],
      ['resume', '/resume', 'Sample Frontend Engineer resume'],
      ['skills', '/skills', 'TypeScript'],
      ['settings', '/settings', 'Sample browser'],
      ['preparation', '/preparation', 'Profile evidence to review'],
    ] as const
  ).flatMap(([route, path, expectText]) => [
    {
      name: `${route}-populated-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn: true,
      theme: 'light',
      populated: true,
      expectText,
    } as const,
    {
      name: `${route}-populated-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn: true,
      theme: 'light',
      populated: true,
      expectText,
    } as const,
  ]),
  ...(
    [
      ['dashboard', '/dashboard', 'Example Technologies'],
      ['saved', '/saved', 'Frontend Engineer'],
      ['applications', '/applications', 'React Developer'],
      ['insights', '/insights', 'TypeScript'],
      ['jobs', '/jobs', 'Example Technologies'],
      ['resume', '/resume', 'Sample Frontend Engineer resume'],
      ['skills', '/skills', 'TypeScript'],
      ['settings', '/settings', 'Sample browser'],
      ['preparation', '/preparation', 'Profile evidence to review'],
    ] as const
  ).flatMap(([route, path, expectText]) => [
    {
      name: `${route}-populated-dark-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn: true,
      theme: 'dark',
      populated: true,
      expectText,
    } as const,
    {
      name: `${route}-populated-dark-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn: true,
      theme: 'dark',
      populated: true,
      expectText,
    } as const,
  ]),
  // Batch 145 (17.19): the public surface joins the baselines. Sign-in
  // gains its dark variant and every public route (the ten sitemap
  // routes) is baselined in both themes at both widths, full-page, with
  // the stored theme seeded exactly as a returning visitor's browser
  // would carry it. Registration stays closed on every screen; the
  // closed note is part of each baseline. Exact-head CI and owner
  // acceptance remain open, so 17.19 stays partial.
  {
    name: 'sign-in-dark-mobile',
    width: 390,
    height: 844,
    path: '/sign-in',
    signedIn: false,
    theme: 'dark',
  },
  {
    name: 'sign-in-dark-desktop',
    width: 1280,
    height: 800,
    path: '/sign-in',
    signedIn: false,
    theme: 'dark',
  },
  ...(
    [
      ['public-home', '/', 'Your next job, planned step by step.'],
      ['public-features', '/features', 'Matching you can inspect'],
      ['public-how-it-works', '/how-it-works', 'Create your private profile'],
      ['public-about', '/about', 'candidate stays in control'],
      ['public-contact', '/contact', 'Write to us'],
      ['public-grievance', '/grievance', 'Grievance process'],
      ['public-resources', '/resources', 'How CareerScope matching works'],
      [
        'public-resources-how-matching-works',
        '/resources/how-matching-works',
        'How CareerScope matching works',
      ],
      [
        'public-resources-tailoring-a-resume-honestly',
        '/resources/tailoring-a-resume-honestly',
        'Tailoring a resume without inventing facts',
      ],
      [
        'public-resources-interview-preparation',
        '/resources/interview-preparation',
        'Preparing for an interview, step by step',
      ],
      [
        'public-resources-spotting-suspicious-job-listings',
        '/resources/spotting-suspicious-job-listings',
        'Spotting a suspicious job listing',
      ],
    ] as const
  ).flatMap(([route, path, expectText]) => [
    {
      name: `${route}-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn: false,
      theme: 'light',
      expectText,
    } as const,
    {
      name: `${route}-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn: false,
      theme: 'light',
      expectText,
    } as const,
    {
      name: `${route}-dark-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn: false,
      theme: 'dark',
      expectText,
    } as const,
    {
      name: `${route}-dark-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn: false,
      theme: 'dark',
      expectText,
    } as const,
  ]),
  // Batch 150 (17.19): the auth-notice and route-failure states join the
  // baselines. Every screen above is a settled success state, so the
  // screens an owner actually meets when something goes wrong — an
  // expired session, a rate-limited sign-in, an unknown route, and the
  // workspace-unavailable card on both sides of the session boundary —
  // had no pixel coverage at any width, theme or language. The tablet
  // and Telugu/Hindi derivations below cover these screens too. A
  // capture must prove its own failure text rendered in its own
  // language; the not-found and workspace-unavailable screens carry no
  // registration-closed note (they offer no sign-up either), so they
  // are exempt from that one assertion and from no other. Exact-head
  // CI and owner acceptance remain open, so 17.19 stays partial.
  ...(
    [
      [
        'sign-in-expired',
        '/sign-in?expired=1',
        false,
        'expired',
        'Your session has expired. Any unsaved changes were not saved.',
      ],
      [
        'sign-in-rate-limited',
        '/sign-in?notice=rate_limited',
        false,
        'rateLimited',
        'Too many sign-in attempts. Try again shortly.',
      ],
      ['not-found', '/no-such-page', false, 'notFound', 'Page not found'],
      ['workspace-unavailable', '/sign-in', false, 'workspaceUnavailable', 'Workspace unavailable'],
      [
        'dashboard-workspace-unavailable',
        '/dashboard',
        true,
        'workspaceUnavailable',
        'Workspace unavailable',
      ],
    ] as const
  ).flatMap(([route, path, signedIn, failureState, expectText]) => [
    {
      name: `${route}-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn,
      theme: 'light',
      expectText,
      failureState,
    } as const,
    {
      name: `${route}-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn,
      theme: 'light',
      expectText,
      failureState,
    } as const,
    {
      name: `${route}-dark-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn,
      theme: 'dark',
      expectText,
      failureState,
    } as const,
    {
      name: `${route}-dark-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn,
      theme: 'dark',
      expectText,
      failureState,
    } as const,
  ]),
  // The published-guide shell and the route error boundary join the
  // baselines, closing the two recorded screenshot gaps. The resources
  // index baselines only the built-in guides above, so the card a guide
  // published from the content editor adds to that index, the populated
  // published guide itself, its loading note and its missing-slug state
  // had no pixel coverage; neither did the plain-language recovery card
  // (apps/web/src/app/error.tsx) an owner meets when a route render
  // fails. The published guide is a synthetic, labelled sample served
  // only by the capture mock below — no real article is invented — and
  // the loading state holds that sample response open so the note is
  // baselined settled, never raced. The error card is reached by a
  // deterministic render error forced in the capture harness only (see
  // captureScreen); no production route or copy exists for the capture.
  // The tablet and Telugu/Hindi derivations below cover these screens
  // too. Registration stays closed on every screen; the error card
  // carries no closed note and offers no sign-up, like not-found.
  ...(
    [
      ['public-resources-published', '/resources', 'publishedIndex', 'Sample published guide'],
      [
        'public-resources-guide',
        '/resources/guide?slug=sample-published-guide',
        'publishedGuide',
        'The full guide text below is currently in English only.',
      ],
      [
        'public-resources-guide-loading',
        '/resources/guide?slug=sample-published-guide',
        'loadingGuide',
        'Loading the guide…',
      ],
      [
        'public-resources-guide-missing',
        '/resources/guide?slug=no-such-guide',
        'missingGuide',
        'This guide is not available.',
      ],
      [
        'route-error',
        '/resources/guide?slug=sample-published-guide',
        'routeError',
        'This page couldn’t load',
      ],
    ] as const
  ).flatMap(([route, path, routeState, expectText]) => [
    {
      name: `${route}-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn: false,
      theme: 'light',
      expectText,
      routeState,
    } as const,
    {
      name: `${route}-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn: false,
      theme: 'light',
      expectText,
      routeState,
    } as const,
    {
      name: `${route}-dark-mobile`,
      width: 390,
      height: 844,
      path,
      signedIn: false,
      theme: 'dark',
      expectText,
      routeState,
    } as const,
    {
      name: `${route}-dark-desktop`,
      width: 1280,
      height: 800,
      path,
      signedIn: false,
      theme: 'dark',
      expectText,
      routeState,
    } as const,
  ]),
] as const;

// Batch 146 (17.19): the 768px tablet regime joins the baselines. The
// tablet layout is its own Muse 5 regime (icon rail, narrower content
// measure), so every route/state/theme combination baselined at desktop
// width is baselined again at 768x1024 under a `-tablet` name, derived
// from the desktop entries so the two widths can never drift apart in
// coverage. Registration stays closed on every unsigned screen.
const tabletScreens = baseScreens
  .filter((screen) => screen.name.endsWith('-desktop'))
  .map((screen) => ({
    ...screen,
    name: screen.name.replace(/-desktop$/, '-tablet'),
    width: 768,
    height: 1024,
  }));

// Batch 149 (17.19): the open overlay states join the baselines. Every
// screen above is a settled, closed state, so the account menu, the
// notifications panel, the command palette and the mobile More sheet —
// the surfaces where the Muse 5/Mobile 1 shell can clip, overflow or
// lose its theme — had no pixel coverage at any width, theme or
// language. Each overlay is opened over the populated dashboard (the
// same synthetic, labelled sample owner) by clicking its real trigger,
// in both themes at every width it exists at: the More sheet is a
// Mobile 1 surface and exists only at 390px, the other three exist at
// mobile, tablet and desktop widths. The Telugu/Hindi derivation below
// covers these screens too, so the languages cannot drift apart in
// overlay coverage either. A capture must prove its overlay actually
// opened in its own language and stayed inside the viewport, or it
// fails instead of baselining the closed dashboard under an open name.
// Exact-head CI and owner acceptance remain open, so 17.19 stays
// partial.
const openStateScreens = (
  [
    ['account-menu', ['mobile', 'tablet', 'desktop']],
    ['notifications', ['mobile', 'tablet', 'desktop']],
    ['command-palette', ['mobile', 'tablet', 'desktop']],
    ['more-sheet', ['mobile']],
  ] as const
).flatMap(([openState, widths]) =>
  widths.flatMap((widthName) =>
    (['light', 'dark'] as const).map((theme) => ({
      name: `dashboard-${openState}${theme === 'dark' ? '-dark' : ''}-${widthName}`,
      width: widthName === 'mobile' ? 390 : widthName === 'tablet' ? 768 : 1280,
      height: widthName === 'mobile' ? 844 : widthName === 'tablet' ? 1024 : 800,
      path: '/dashboard',
      signedIn: true,
      theme,
      populated: true,
      expectText: 'Example Technologies',
      openState,
    })),
  ),
);

// Batch 151 (17.19): the modal dialog states join the baselines. The
// open overlays of Batch 149 are non-modal panels; the two surfaces
// that actually block the workspace — the legal-acceptance dialog an
// owner must answer before anything else works, and the interview
// drawer over an application detail — had no pixel coverage at any
// width, theme or language, so a clipped panel, a lost dark theme or
// a squeezed bottom sheet would ship unseen. Each modal is reached
// the real way: the legal dialog by a session whose legal versions
// moved on (acceptance required, checkbox unticked, accept disabled),
// the drawer by deep-linking the interviewing sample lead and clicking
// its real trigger. The Telugu/Hindi derivation below covers these
// screens too. A capture must prove its dialog opened in its own
// language and stayed inside the viewport, or it fails instead of
// baselining the page behind it. Exact-head CI and owner acceptance
// remain open, so 17.19 stays partial.
const modalStateScreens = (
  [
    ['dashboard-legal-acceptance', '/dashboard', 'legal-acceptance', 'Our terms have been updated'],
    [
      'applications-interview-drawer',
      '/applications?lead=sample-lead-5',
      'interview-drawer',
      'Senior Frontend Engineer',
    ],
  ] as const
).flatMap(([route, path, modalState, expectText]) =>
  (['mobile', 'tablet', 'desktop'] as const).flatMap((widthName) =>
    (['light', 'dark'] as const).map((theme) => ({
      name: `${route}${theme === 'dark' ? '-dark' : ''}-${widthName}`,
      width: widthName === 'mobile' ? 390 : widthName === 'tablet' ? 768 : 1280,
      height: widthName === 'mobile' ? 844 : widthName === 'tablet' ? 1024 : 800,
      path,
      signedIn: true,
      theme,
      populated: true,
      expectText,
      modalState,
    })),
  ),
);

// Batch 152 (17.19): the loading skeleton states and the 320px narrow
// regime join the baselines. Every screen above is a settled state, so
// the two skeletons an owner meets on every slow navigation — the
// public route loader (brand, ring and skeleton bars) and the in-shell
// workspace skeleton inside the Muse 5/Mobile 1 shell — had no pixel
// coverage at any width, theme or language, and no settled screen was
// baselined below the 390px Mobile 1 width, where the bottom
// navigation, hero and lead cards are most likely to clip. Each
// skeleton is reached the real way: the capture settles on its start
// screen, then holds the target route's script chunk while clicking
// its real navigation link, so the framework's own loading boundary
// renders exactly as it does on a slow connection; a capture must
// prove the skeleton bars and its localized loading text rendered, in
// its named theme, inside the viewport with no horizontal overflow,
// or it fails instead of baselining the settled screen behind it. The
// narrow regime derives the core settled screens (sign-in and the
// populated dashboard, saved, applications and jobs routes, both
// themes) from their Mobile 1 entries at 320x700, so the two widths
// can never drift apart in coverage. The Telugu/Hindi derivation below
// covers both regimes too. Registration stays closed: the public
// loader offers no sign-up claim and its start screen carries the
// closed note. Exact-head CI and owner acceptance remain open, so
// 17.19 stays partial.
const loadingStateScreens = (
  [
    ['route-loading', '/about', false, 'route', 'Loading your workspace…'],
    ['workspace-loading', '/dashboard', true, 'workspace', 'Loading…'],
  ] as const
).flatMap(([route, path, signedIn, loadingState, expectText]) =>
  (['narrow', 'mobile', 'tablet', 'desktop'] as const).flatMap((widthName) =>
    (['light', 'dark'] as const).map((theme) => ({
      name: `${route}${theme === 'dark' ? '-dark' : ''}-${widthName}`,
      width:
        widthName === 'narrow'
          ? 320
          : widthName === 'mobile'
            ? 390
            : widthName === 'tablet'
              ? 768
              : 1280,
      height:
        widthName === 'narrow'
          ? 700
          : widthName === 'mobile'
            ? 844
            : widthName === 'tablet'
              ? 1024
              : 800,
      path,
      signedIn,
      theme,
      populated: signedIn,
      expectText,
      loadingState,
    })),
  ),
);

const narrowCoreScreens = baseScreens
  .filter((screen) =>
    [
      'sign-in-mobile',
      'sign-in-dark-mobile',
      'dashboard-populated-mobile',
      'dashboard-populated-dark-mobile',
      'saved-populated-mobile',
      'saved-populated-dark-mobile',
      'applications-populated-mobile',
      'applications-populated-dark-mobile',
      'jobs-populated-mobile',
      'jobs-populated-dark-mobile',
    ].includes(screen.name),
  )
  .map((screen) => ({
    ...screen,
    name: screen.name.replace(/-mobile$/, '-narrow'),
    width: 320,
    height: 700,
  }));

// Batch 146 (17.19) added Telugu and Hindi baselines for the core
// screens; Batch 147 completed the Mobile 1 regime and Batch 148
// completes the Muse 5 desktop and tablet regimes: every route, state,
// theme and width combination baselined in English is derived again in
// Telugu and Hindi, so the three languages can never drift apart in
// coverage at any width. The stored interface language is seeded
// exactly as a returning visitor's browser would carry it, and each
// capture must prove the localized chrome rendered (localeText) and the
// document language followed, or it fails instead of baselining English
// under a te/hi name. Unsigned screens prove the registration-closed
// note in their own language (the features route also proves its
// localized title); populated screens keep their fixture proof.
// Exact-head CI and owner acceptance remain open, so 17.19 stays
// partial.
const localeScreens = (
  [
    {
      locale: 'te',
      dashboard: 'డాష్‌బోర్డ్',
      languageHeading: 'ఇంటర్‌ఫేస్ భాష',
      closedNote: 'నమోదు ఇంకా ప్రారంభం కాలేదు',
      featureTitle: 'మీరు పరిశీలించగల మ్యాచింగ్',
      // Batch 150: failure-state proof text per language, copied from
      // the interface-language catalogue.
      failureText: {
        expired: 'మీ సెషన్ ముగిసింది. సేవ్ చేయని మార్పులు ఏవీ సేవ్ కాలేదు.',
        rateLimited: 'చాలా ఎక్కువ సైన్-ఇన్ ప్రయత్నాలు జరిగాయి. కాసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
        notFound: 'పేజీ కనబడలేదు',
        workspaceUnavailable: 'వర్క్‌స్పేస్ అందుబాటులో లేదు',
      },
      // Batch 151: the legal dialog opens on its own, so its title is
      // the capture proof; the interview drawer is opened by clicking
      // its trigger after the fixture proof, so only its localized
      // title is asserted in the modal block below.
      legalTitle: 'మా నిబంధనలు నవీకరించబడ్డాయి',
      // Batch 152: loading skeleton proof text per language, copied
      // from the interface-language catalogue.
      loadingText: {
        route: 'మీ వర్క్‌స్పేస్ లోడ్ అవుతోంది…',
        workspace: 'లోడ్ అవుతోంది…',
      },
      // Published-guide / route-error proof text per language, copied
      // from the interface-language catalogue. The published index
      // proves its locale through the registration-closed note; the
      // sample card itself is asserted in the capture block.
      routeStateText: {
        publishedIndex: 'నమోదు ఇంకా ప్రారంభం కాలేదు',
        publishedGuide: 'కింద ఉన్న పూర్తి మార్గదర్శక పాఠ్యం ప్రస్తుతం ఇంగ్లీషులో మాత్రమే ఉంది.',
        loadingGuide: 'గైడ్ లోడ్ అవుతోంది…',
        missingGuide: 'ఈ గైడ్ అందుబాటులో లేదు.',
        routeError: 'ఈ పేజీని లోడ్ చేయలేకపోయాం',
      },
    },
    {
      locale: 'hi',
      dashboard: 'डैशबोर्ड',
      languageHeading: 'इंटरफ़ेस भाषा',
      closedNote: 'पंजीकरण अभी खुला नहीं है',
      featureTitle: 'जाँचने योग्य मैचिंग',
      failureText: {
        expired: 'आपका सत्र समाप्त हो गया है। सहेजे नहीं गए बदलाव खो गए हैं।',
        rateLimited: 'बहुत अधिक साइन-इन प्रयास। थोड़ी देर बाद फिर कोशिश करें।',
        notFound: 'पेज नहीं मिला',
        workspaceUnavailable: 'कार्यस्थान उपलब्ध नहीं है',
      },
      legalTitle: 'हमारी शर्तें अपडेट की गई हैं',
      loadingText: {
        route: 'आपका कार्यक्षेत्र लोड हो रहा है…',
        workspace: 'लोड हो रहा है…',
      },
      routeStateText: {
        publishedIndex: 'पंजीकरण अभी खुला नहीं है',
        publishedGuide: 'नीचे दिया पूरा मार्गदर्शिका पाठ अभी केवल अंग्रेज़ी में है।',
        loadingGuide: 'गाइड लोड हो रही है…',
        missingGuide: 'यह गाइड उपलब्ध नहीं है।',
        routeError: 'यह पेज लोड नहीं हो सका',
      },
    },
  ] as const
).flatMap(
  ({
    locale,
    dashboard,
    languageHeading,
    closedNote,
    featureTitle,
    failureText,
    legalTitle,
    loadingText,
    routeStateText,
  }) =>
    [
      ...baseScreens,
      ...tabletScreens,
      ...openStateScreens,
      ...modalStateScreens,
      ...loadingStateScreens,
      ...narrowCoreScreens,
    ].map((screen) => ({
      ...screen,
      name: screen.name.replace(/-(mobile|desktop|tablet|narrow)$/, `-${locale}-$1`),
      locale,
      ...('loadingState' in screen
        ? { expectText: loadingText[screen.loadingState] }
        : 'failureState' in screen
          ? { expectText: failureText[screen.failureState] }
          : 'routeState' in screen
            ? { expectText: routeStateText[screen.routeState] }
            : 'modalState' in screen && screen.modalState === 'legal-acceptance'
              ? { expectText: legalTitle }
              : !screen.signedIn
                ? {
                    expectText: screen.path === '/features' ? featureTitle : closedNote,
                  }
                : {}),
      localeText:
        'loadingState' in screen
          ? loadingText[screen.loadingState]
          : 'failureState' in screen
            ? failureText[screen.failureState]
            : 'routeState' in screen
              ? routeStateText[screen.routeState]
              : 'modalState' in screen && screen.modalState === 'legal-acceptance'
                ? legalTitle
                : !screen.signedIn
                  ? screen.path === '/features'
                    ? featureTitle
                    : closedNote
                  : screen.name.startsWith('settings-populated-')
                    ? languageHeading
                    : dashboard,
    })),
);

const screens = [
  ...baseScreens,
  ...tabletScreens,
  ...openStateScreens,
  ...modalStateScreens,
  ...loadingStateScreens,
  ...narrowCoreScreens,
  ...localeScreens,
];

/**
 * One capture, either regime. The Stitch rows carry the extra fields
 * the design regime needs (OTP session, forced interaction, design
 * reference, report labels); every other field is the existing
 * screen shape, so captureScreen, the mocks and the fixtures are
 * shared exactly instead of duplicated for the new widths.
 */
type CaptureScreen = (typeof screens)[number] & {
  stitchState?: 'sign-in-validation' | 'sign-in-otp-success';
  otpSession?: boolean;
  designReference?: string;
  designCompared?: boolean;
  routeLabel?: string;
  stateLabel?: string;
  viewportName?: string;
  core?: boolean;
};

const stitchScreens: CaptureScreen[] = [
  ...stitchRoutes.flatMap((route) =>
    stitchViewports.map(
      (viewport) =>
        ({
          name: `stitch-${route.slug}-${viewport.width}`,
          width: viewport.width,
          height: viewport.height,
          path: route.path,
          signedIn: route.signedIn,
          theme: 'light',
          ...(route.populated ? { populated: true } : {}),
          ...(route.expectText ? { expectText: route.expectText } : {}),
          ...(route.otpSession ? { otpSession: true } : {}),
          ...(route.designReference?.[viewport.name]
            ? { designReference: route.designReference[viewport.name] }
            : {}),
          designCompared: designComparedSlugs.includes(route.slug),
          routeLabel: route.routePattern,
          stateLabel: route.populated ? 'populated' : 'settled',
          viewportName: viewport.name,
          core: ['landing', 'dashboard', 'sign-in'].includes(route.slug),
        }) as CaptureScreen,
    ),
  ),
  ...stitchStates.flatMap((state) =>
    stitchViewports.map(
      (viewport) =>
        ({
          name: `stitch-state-${state.slug}-${viewport.width}`,
          width: viewport.width,
          height: viewport.height,
          path: state.path,
          signedIn: state.signedIn,
          theme: 'light',
          ...(state.populated ? { populated: true } : {}),
          ...(state.expectText ? { expectText: state.expectText } : {}),
          ...(state.otpSession ? { otpSession: true } : {}),
          ...(state.failureState ? { failureState: state.failureState } : {}),
          ...(state.routeState ? { routeState: state.routeState } : {}),
          ...(state.loadingState ? { loadingState: state.loadingState } : {}),
          ...(state.modalState ? { modalState: state.modalState } : {}),
          ...(state.stitchState ? { stitchState: state.stitchState } : {}),
          routeLabel: state.path.split('?')[0] ?? state.path,
          stateLabel: state.state,
          viewportName: viewport.name,
          core: false,
        }) as CaptureScreen,
    ),
  ),
];

/**
 * Fail closed if the Stitch matrix drifts from the app routes or a
 * design reference/mask is malformed, before any capture. Every app
 * route pattern must have a matrix row; every design reference must
 * exist as a tracked twin with auditable, bounded masks.
 */
function assertStitchMatrix(appFiles: readonly string[]) {
  const patterns = appRoutePatterns(appFiles);
  const covered = new Set(stitchRoutes.map((route) => route.routePattern));
  const uncovered = patterns.filter((pattern) => !covered.has(pattern));
  assert.deepEqual(
    uncovered,
    [],
    `app routes with no Stitch matrix row: ${uncovered.join(', ')} (add them to visual-stitch-matrix.ts)`,
  );
  const stale = stitchRoutes
    .map((route) => route.routePattern)
    .filter((pattern) => !patterns.includes(pattern));
  assert.deepEqual(stale, [], `Stitch matrix rows with no app route: ${stale.join(', ')}`);
  const names = stitchScreens.map((screen) => screen.name);
  assert.equal(new Set(names).size, names.length, 'duplicate Stitch screen names');
  for (const reference of designReferences) {
    assert.ok(
      existsSync(`${designReferenceDir}${reference.name}.png.b64`),
      `missing design reference twin ${reference.name}.png.b64`,
    );
    validateMasks(
      reference.masks,
      { width: reference.width, height: reference.height },
      `design reference ${reference.name}`,
    );
  }
}

// Coverage guard: fail before any capture if the screen list, the
// tracked baseline twins and the app routes drift apart (a new route
// with no baseline, a duplicate screen name, a missing or orphan
// twin). Recorded gaps live in visual-coverage.ts with their reasons.
const appFiles = readdirSync(fileURLToPath(new URL('../../apps/web/src/app/', import.meta.url)), {
  recursive: true,
}).map((file) => String(file).split('\\').join('/'));
const coverageSummary = assertVisualCoverage({
  screens: screens.map((screen) => ({ name: screen.name, path: screen.path })),
  baselineNames: readdirSync(baselineDir)
    .filter((file) => file.endsWith('.png.b64'))
    .map((file) => file.slice(0, -'.png.b64'.length)),
  appFiles,
  updating,
});
assertStitchMatrix(appFiles);
if (process.env.VISUAL_COVERAGE_ONLY === '1') {
  process.stdout.write(
    `visual coverage: ${coverageSummary.screens} screens, ${stitchScreens.length} stitch screens ` +
      `(${stitchRoutes.length} routes + ${stitchStates.length} states x ${stitchViewports.length} viewports), ` +
      `${coverageSummary.baselineTwins} baseline twins, ` +
      `${coverageSummary.coveredRoutePatterns}/${coverageSummary.routePatterns} route patterns baselined, ` +
      `${coverageSummary.knownRouteGaps} recorded route gap(s), ` +
      `${coverageSummary.knownStateGaps} recorded state gap(s)\n`,
  );
  process.exit(0);
}

// Registration-closed note per interface language; an unsigned capture
// must carry it in its own language, never a sign-up claim.
const closedNoteByLocale = {
  en: 'Registration is not open yet',
  te: 'నమోదు ఇంకా ప్రారంభం కాలేదు',
  hi: 'पंजीकरण अभी खुला नहीं है',
} as const;

// Workspace-unavailable heading per interface language, so a te/hi
// capture cannot baseline that error state under a populated name.
const workspaceUnavailableByLocale = {
  en: 'Workspace unavailable',
  te: 'వర్క్‌స్పేస్ అందుబాటులో లేదు',
  hi: 'कार्यस्थान उपलब्ध नहीं है',
} as const;

// Deterministic empty owner data for the signed-in capture: no profile, resume,
// search, lead or notification exists, so the dashboard renders its empty
// state. Anything unlisted is an explicit 404, never a live read.
const signedInFixtures: Record<string, unknown> = {
  '/api/session': {
    authenticated: true,
    csrf: 'synthetic-csrf-token',
    email: 'visual@example.test',
    emailVerifiedAt: '2026-10-20T12:00:00.000Z',
    owner: 'b'.repeat(64),
    aiEnabled: false,
    emailOtpEnabled: true,
  },
  '/api/profile': { revision: 0, profile: null, updatedAt: null },
  '/api/resumes': { enabled: true, items: [] },
  '/api/searches': { items: [] },
  '/api/leads': { items: [], nextCursor: null },
  '/api/notifications': { items: [], unreadCount: 0 },
  '/api/pipeline': { stages: [], stalledActive: 0 },
  '/api/offers': { items: [] },
  '/api/profile/accessibility': { reducedMotion: false },
  '/api/saved-searches': { items: [] },
  // Applications empty state: no tracked leads, no contacts, nothing
  // stalled; fractions stay null (unknown), never invented zeroes.
  '/api/pipeline/analytics': {
    total: 0,
    funnel: [],
    response: { acknowledged: 0, denominator: 0, fraction: null },
    medianDaysInCurrentStatus: null,
    coverage: { withStatusChangedAt: 0, total: 0, fraction: null },
    stalled: 0,
    thresholds: { savedDays: 7, appliedInterviewingDays: 14 },
    followUps: {
      items: [],
      totalDue: 0,
      truncated: 0,
      excludedUndated: 0,
      byAction: {},
      thresholdsDays: { saved: 7, applied: 14, interviewing: 14, offer: 3 },
    },
  },
  '/api/pipeline/stalled': { entries: [] },
  '/api/network-contacts': { items: [] },
  // No provider is activated, so every launch candidate honestly renders
  // unavailable in the jobs baseline; nothing is presented as searchable.
  '/api/job-sources': {
    items: [
      { id: 'greenhouse', label: 'Greenhouse', available: false, unavailableReason: null },
      { id: 'lever', label: 'Lever', available: false, unavailableReason: null },
      { id: 'ashby', label: 'Ashby', available: false, unavailableReason: null },
      { id: 'workable', label: 'Workable', available: false, unavailableReason: null },
    ],
  },

  // Batch 142: deterministic empty owner data for the remaining signed-in
  // routes. Shapes mirror the API/preview empty responses; fractions and
  // medians stay null (unknown), never invented zeroes.
  '/api/resume-builder/documents': { items: [] },
  // Batch 144: the profile editor reads these on every resume capture;
  // they were unmocked 404s in the empty baselines. Visibility is
  // private-only in the real API, and no claim exists yet.
  '/api/profile/verification-claims': { claims: [] },
  '/api/profile/visibility': { visibility: 'private' },
  '/api/skill-study-plans': { items: [] },
  '/api/insights': {
    insights: {
      applicationsByStatus: {},
      totalApplications: 0,
      postingsSeen: 0,
      salaryDisclosedPostings: 0,
      salaryDisclosureShare: 0,
      medianAnnualDisclosed: null,
      medianCurrency: null,
      note: 'Workspace summary only.',
    },
    skillGaps: [],
    sampledLeads: 0,
  },
  '/api/market/trends': {
    scope: 'workspace-only',
    windowWeeks: 12,
    weeks: [],
    totals: {
      postings: 0,
      companies: 0,
      sightings: 0,
      reposts: 0,
      firstSeenAt: null,
      lastSeenAt: null,
      excludedInvalid: 0,
    },
  },
  '/api/market/benchmarks': {
    scope: 'workspace-only',
    minimumSample: 5,
    valueMethod: 'annual-range-midpoint-or-single-bound',
    groups: [],
    coverage: { totalPostings: 0, disclosedPostings: 0, undisclosedPostings: 0, fraction: null },
    note: 'Workspace summary only.',
  },
  '/api/account/recovery-email': {
    configured: false,
    verifiedAt: null,
    cooldownEndsAt: null,
    available: false,
  },
  '/api/account/sessions': { sessions: [] },
  '/api/account/marketing-consent': { optedIn: false, version: null },
  '/api/notifications/preferences': {
    interviewRemindersInAppEnabled: true,
    kinds: {
      interview: { inApp: true, email: false },
      jobMatch: { inApp: true, email: false },
      application: { inApp: true, email: false },
      recruiter: { inApp: true, email: false },
    },
    locale: 'en',
    timeZone: 'Asia/Kolkata',
    quietHours: { enabled: false, start: '22:00', end: '07:00' },
    digest: { mode: 'immediate', time: '08:00' },
    jobMatchThresholdPercent: 70,
    marketingOptIn: false,
  },
  '/api/account/consents': {
    consents: [
      'marketing',
      'recruiter_discoverability',
      'scheduled_discovery',
      'notification_channels',
    ]
      .map((id) => ({
        id,
        state: 'not_recorded',
        recordedAt: null,
        version: null,
        channels: null,
        revoke: null,
      }))
      .concat([
        {
          id: 'mailbox_integration',
          state: 'not_available',
          recordedAt: null,
          version: null,
          channels: null,
          revoke: null,
        },
      ]),
    deletion: {
      method: 'POST',
      path: '/api/account/privacy-requests',
      body: { type: 'erasure' },
      available: false,
    },
  },
  '/api/account/verification': {
    verification: {
      status: 'none',
      statement: '',
      confirmsOwnProfile: false,
      confirmsAccurate: false,
      submittedAt: null,
      decidedAt: null,
      updatedAt: null,
    },
  },
  '/api/account/privacy-requests': { items: [] },
  '/api/moderation/reports': { items: [] },
  '/api/preparation': {
    profileRevision: 0,
    status: 'profile-required',
    limitations: [],
    checks: [],
    questions: [],
  },
  '/api/preparation/mock-interview': {
    method: 'rules-v1',
    source: 'generic-catalogue',
    leadId: null,
    title: null,
    company: null,
    questions: [],
    totalSuggestedMinutes: 0,
    limitations: [],
  },
  '/api/preparation/technical': { exercises: [] },
  '/api/preparation/behavioral': { questions: [] },
  '/api/preparation/system-design': { exercises: [] },
  // Candidate role only: the admin route renders its restricted state and
  // no administrator surface is invented.
  '/api/admin/me': {
    role: 'candidate',
    permissions: ['moderation:report', 'privacy:request', 'verification:request'],
  },
};

// Batch 143: synthetic populated owner data for the core routes. Every
// name is a generic sample, every link is example.test, and every lead is
// a candidate-entered manual lead (source 'manual', unscored), so nothing
// here impersonates a real person, employer or provider posting. The five
// leads (2 saved, 2 applied, 1 interviewing) are the single source the
// pipeline, analytics and insights fixtures below are counted from.
function populatedLead(
  id: string,
  title: string,
  company: string,
  status: string,
  createdAt: string,
  statusChangedAt: string,
) {
  const applied = status === 'applied' || status === 'interviewing';
  return {
    id,
    data: {
      fingerprint: `sample-${id}`,
      title,
      company,
      location: 'Hyderabad, Telangana',
      description: 'Sample role description for visual testing with React and TypeScript.',
      source: 'manual',
      sourceUrl: `https://example.test/jobs/${id}`,
      applyUrl: `https://example.test/jobs/${id}`,
      postedAt: null,
      isRemote: true,
      employmentType: 'fulltime',
      match: null,
    },
    notes: '',
    status,
    applicationEvidence: applied
      ? {
          method: 'company website',
          appliedAt: statusChangedAt,
          confirmation: 'received',
          source: 'manual',
          confidence: 'high',
        }
      : null,
    withdrawal: null,
    employerAcknowledgement: null,
    tags: [],
    livenessStatus: 'unknown',
    livenessCheckedAt: null,
    revision: 1,
    createdAt,
    updatedAt: statusChangedAt,
    statusChangedAt,
  };
}

const populatedLeads = [
  populatedLead(
    'sample-lead-1',
    'Frontend Engineer',
    'Example Technologies',
    'saved',
    '2026-10-18T09:00:00.000Z',
    '2026-10-18T09:00:00.000Z',
  ),
  populatedLead(
    'sample-lead-2',
    'Product Engineer',
    'Sample Labs',
    'saved',
    '2026-10-19T09:00:00.000Z',
    '2026-10-19T09:00:00.000Z',
  ),
  populatedLead(
    'sample-lead-3',
    'React Developer',
    'Example Systems',
    'applied',
    '2026-10-14T09:00:00.000Z',
    '2026-10-15T09:00:00.000Z',
  ),
  populatedLead(
    'sample-lead-4',
    'Full-stack Engineer',
    'Sample Cloud',
    'applied',
    '2026-10-16T09:00:00.000Z',
    '2026-10-17T09:00:00.000Z',
  ),
  populatedLead(
    'sample-lead-5',
    'Senior Frontend Engineer',
    'Example Health',
    'interviewing',
    '2026-10-12T09:00:00.000Z',
    '2026-10-19T09:00:00.000Z',
  ),
];

const populatedFixtures: Record<string, unknown> = {
  '/api/profile': {
    revision: 3,
    profile: {
      candidate: {
        fullName: 'Sample Candidate',
        email: 'visual@example.test',
        phone: '',
        location: 'Hyderabad, Telangana',
        segment: 'experienced',
        education: ['B.Tech, Computer Science'],
        experience: ['Frontend Engineer, 3 years'],
        projects: ['Sample portfolio project'],
        linkedin: '',
        github: '',
        portfolio: '',
      },
      preferences: {
        titles: ['Frontend Engineer'],
        techStack: ['React', 'TypeScript', 'Next.js'],
        locations: ['Hyderabad'],
        remoteOnly: false,
        minSalary: null,
        minSalaryCurrency: null,
        employmentTypes: ['fulltime'],
        excludeKeywords: [],
        excludeCompanies: [],
        preferredIndustries: [],
      },
      application: {
        currentCtc: '',
        expectedCtc: '',
        noticePeriodDays: 30,
        preferredContactMethod: 'email',
        willingToRelocate: true,
        yearsOfExperience: 3,
      },
      resumeId: null,
      resumeImportFields: [],
      accessibility: { reducedMotion: false },
      verificationClaims: [],
      privacy: { visibility: 'private' },
    },
    updatedAt: '2026-10-19T09:00:00.000Z',
  },
  '/api/resumes': {
    enabled: true,
    items: [
      {
        id: 'sample-resume-1',
        bytes: 48213,
        contentType: 'application/pdf',
        createdAt: '2026-10-18T09:00:00.000Z',
        targetRole: 'Frontend Engineer',
        versionGroupId: '00000000-0000-4000-8000-000000000001',
        versionNumber: 1,
        status: 'parsed',
      },
    ],
  },
  '/api/searches': {
    items: [
      {
        id: 'sample-search-1',
        status: 'completed',
        createdAt: '2026-10-19T10:00:00.000Z',
        // Same outcome the search detail below reports, so the jobs
        // history panel never contradicts the run it lists.
        sourceOutcomes: [
          {
            source: 'greenhouse',
            status: 'completed',
            accepted: 3,
            limited: false,
            durationMs: 1200,
            errorCode: null,
          },
        ],
        request: { query: 'Frontend Engineer' },
      },
    ],
  },
  // Counted from populatedLeads at the frozen clock (2026-10-20T12:00Z).
  '/api/pipeline': {
    stages: [
      { status: 'saved', count: 2, oldestDays: 2, stalled: 0 },
      { status: 'applied', count: 2, oldestDays: 5, stalled: 0 },
      { status: 'interviewing', count: 1, oldestDays: 1, stalled: 0 },
    ],
    stalledActive: 0,
  },
  '/api/pipeline/analytics': {
    total: 5,
    funnel: [
      { status: 'saved', count: 2 },
      { status: 'applied', count: 2 },
      { status: 'interviewing', count: 1 },
    ],
    response: { acknowledged: 1, denominator: 3, fraction: 1 / 3 },
    medianDaysInCurrentStatus: 3,
    coverage: { withStatusChangedAt: 5, total: 5, fraction: 1 },
    stalled: 0,
    thresholds: { savedDays: 7, appliedInterviewingDays: 14 },
    followUps: {
      items: [],
      totalDue: 0,
      truncated: 0,
      excludedUndated: 0,
      byAction: {},
      thresholdsDays: { saved: 7, applied: 14, interviewing: 14, offer: 3 },
    },
  },
  '/api/insights': {
    insights: {
      applicationsByStatus: { saved: 2, applied: 2, interviewing: 1 },
      totalApplications: 5,
      postingsSeen: 5,
      salaryDisclosedPostings: 0,
      salaryDisclosureShare: 0,
      medianAnnualDisclosed: null,
      medianCurrency: null,
      note: 'Workspace summary only.',
    },
    skillGaps: [
      { skill: 'TypeScript', postings: 3, share: 0.6 },
      { skill: 'React', postings: 2, share: 0.4 },
    ],
    sampledLeads: 5,
  },
  // Batch 144: the same sample owner on the remaining populated routes.
  // Saved searches name the sample query; alerts stay off, so nothing
  // here implies a provider is activated or a schedule is running.
  '/api/saved-searches': {
    items: [
      {
        id: 'sample-saved-search-1',
        name: 'Sample frontend roles',
        query: 'Frontend Engineer',
        schedule: 'off',
        alertEnabled: false,
        lastAlertedAt: null,
        createdAt: '2026-10-18T09:00:00.000Z',
        updatedAt: '2026-10-19T09:00:00.000Z',
      },
      {
        id: 'sample-saved-search-2',
        name: 'Sample React roles',
        query: 'React Developer',
        schedule: 'off',
        alertEnabled: false,
        lastAlertedAt: null,
        createdAt: '2026-10-18T09:00:00.000Z',
        updatedAt: '2026-10-18T09:00:00.000Z',
      },
    ],
  },
  // One candidate-entered claim, still claimed-unverified exactly as
  // the real API reports it; never shown as verified.
  '/api/profile/verification-claims': {
    claims: [
      {
        id: '00000000-0000-4000-8000-000000000002',
        type: 'education',
        issuer: 'Sample Institute',
        reference: 'B.Tech, Computer Science',
        date: '2022-05-01',
        status: 'claimed-unverified',
        createdAt: '2026-10-18T09:00:00.000Z',
        updatedAt: '2026-10-18T09:00:00.000Z',
      },
    ],
  },
  // Study plan entries cover the same two skill gaps the insights
  // fixture reports; no course or material is invented.
  '/api/skill-study-plans': {
    items: [
      {
        id: 'sample-study-plan-1',
        skill: 'TypeScript',
        status: 'learning',
        targetDate: '2026-11-15',
        note: null,
        createdAt: '2026-10-18T09:00:00.000Z',
        updatedAt: '2026-10-19T09:00:00.000Z',
      },
      {
        id: 'sample-study-plan-2',
        skill: 'React',
        status: 'planned',
        targetDate: null,
        note: null,
        createdAt: '2026-10-18T09:00:00.000Z',
        updatedAt: '2026-10-18T09:00:00.000Z',
      },
    ],
  },
  // The builder's debounced preview render for the prefilled sample
  // profile; static sample HTML, so the preview column is baselined
  // instead of racing the debounce.
  '/api/resume-builder/render': {
    templateId: 'classic',
    templates: [
      { id: 'classic', name: 'Classic' },
      { id: 'modern', name: 'Modern' },
      { id: 'compact', name: 'Compact' },
      { id: 'minimal', name: 'Minimal' },
      { id: 'executive', name: 'Executive' },
    ],
    html: '<!doctype html><html><body style="font-family:Georgia,serif;color:#111;padding:24px"><h1 style="text-align:center">Sample Candidate</h1><p style="text-align:center">Frontend Engineer · Hyderabad, Telangana</p><h2>Skills</h2><p>React, TypeScript, Next.js</p><h2>Experience</h2><p>Frontend Engineer, 3 years</p></body></html>',
    text: 'Sample Candidate\nFrontend Engineer',
  },
  '/api/resume-builder/documents': {
    items: [
      {
        id: 'sample-builder-document-1',
        groupId: 'sample-builder-group-1',
        version: 2,
        title: 'Sample Frontend Engineer resume',
        templateId: 'classic',
        createdAt: '2026-10-19T09:00:00.000Z',
      },
      {
        id: 'sample-builder-document-2',
        groupId: 'sample-builder-group-1',
        version: 1,
        title: 'Sample Frontend Engineer resume',
        templateId: 'classic',
        createdAt: '2026-10-18T09:00:00.000Z',
      },
    ],
  },
  // Preparation report for the sample profile revision above: checks and
  // questions quote only the sample profile's own fields as evidence.
  '/api/preparation': {
    profileRevision: 3,
    status: 'review-required',
    limitations: ['Sample report for visual testing; no employer facts are assessed.'],
    checks: [
      {
        id: 'sample-check-1',
        title: 'Profile evidence to review',
        state: 'review',
        detail: 'Confirm the sample experience line still describes your work.',
        evidence: [{ field: 'experience', value: 'Frontend Engineer, 3 years' }],
      },
      {
        id: 'sample-check-2',
        title: 'Skills evidence to review',
        state: 'review',
        detail: 'Confirm the sample tech stack is current.',
        evidence: [{ field: 'techStack', value: 'React, TypeScript, Next.js' }],
      },
    ],
    questions: [
      {
        id: 'sample-question-1',
        kind: 'practice',
        question: 'Describe a sample project you built with React and TypeScript.',
        evidence: [{ field: 'projects', value: 'Sample portfolio project' }],
      },
    ],
  },
  // Settings for the sample owner: one current session, a submitted
  // verification claim awaiting review (never shown as verified), one
  // open access request, and saved notification choices. Consents stay
  // not_recorded and marketing stays off, exactly as the empty fixture
  // reports; a populated screen must not invent a granted consent.
  '/api/account/sessions': {
    sessions: [
      {
        id: 'sample-session-1',
        createdAt: '2026-10-20T09:00:00.000Z',
        lastUsedAt: '2026-10-20T11:00:00.000Z',
        deviceLabel: 'Sample browser',
        current: true,
      },
    ],
  },
  '/api/account/verification': {
    verification: {
      status: 'pending',
      statement: 'Sample verification statement for visual testing.',
      confirmsOwnProfile: true,
      confirmsAccurate: true,
      submittedAt: '2026-10-19T09:00:00.000Z',
      decidedAt: null,
      updatedAt: '2026-10-19T09:00:00.000Z',
    },
  },
  '/api/account/privacy-requests': {
    items: [
      {
        id: 'sample-privacy-request-1',
        type: 'access',
        status: 'open',
        details: 'Sample access request for visual testing.',
        dueAt: '2026-11-19T09:00:00.000Z',
        overdue: false,
        createdAt: '2026-10-19T09:00:00.000Z',
      },
    ],
  },
  '/api/notifications/preferences': {
    interviewRemindersInAppEnabled: true,
    kinds: {
      interview: { inApp: true, email: true },
      jobMatch: { inApp: true, email: false },
      application: { inApp: true, email: true },
      recruiter: { inApp: false, email: false },
    },
    locale: 'en',
    timeZone: 'Asia/Kolkata',
    quietHours: { enabled: true, start: '22:00', end: '07:00' },
    digest: { mode: 'daily', time: '08:00' },
    jobMatchThresholdPercent: 70,
    marketingOptIn: false,
  },
};

// The dashboard recommended-jobs panel and the jobs route both read the
// latest completed search detail (Batch 144 widens the fixture to the
// full detail shape the jobs route parses; the dashboard panel reads
// its subset). Its three sample jobs carry the match scores the panel
// sorts by, with dimension weights copied from the shared MATCH_WEIGHTS
// and every dimension scored at the job's score, so the breakdown never
// contradicts the headline number. Companies and links stay sample and
// example.test; the job-sources fixture still reports every source
// unavailable, so the screen shows a past sample run, never a claim
// that a provider is activated now.
function sampleMatch(score: number, matchedSkills: string[], missingSkills: string[]) {
  const dimension = (weight: number) => ({
    score,
    weight,
    reason: 'Sample dimension evidence for visual testing.',
  });
  return {
    scoringVersion: 'deterministic-v3',
    score,
    heuristicScore: score,
    dimensions: {
      skills: dimension(0.36),
      title: dimension(0.13),
      seniority: dimension(0.12),
      experience: dimension(0.09),
      education: dimension(0.05),
      location: dimension(0.09),
      industry: dimension(0.05),
      compensation: dimension(0.07),
      recency: dimension(0.04),
    },
    matchedSkills,
    missingSkills,
    matchedRequiredSkills: matchedSkills,
    matchedPreferredSkills: [],
    missingRequiredSkills: missingSkills,
    missingPreferredSkills: [],
    confidence: 'high',
    excludedReason: null,
    flaggedCompany: false,
    resumeConsidered: true,
    resumeSkills: matchedSkills,
  };
}

function sampleSearchJob(
  id: string,
  title: string,
  company: string,
  location: string,
  score: number,
  matchedSkills: string[],
  missingSkills: string[],
) {
  return {
    id,
    data: {
      fingerprint: `sample-${id}`,
      title,
      company,
      location,
      description: 'Sample role description for visual testing with React and TypeScript.',
      source: 'greenhouse',
      sourceUrl: `https://example.test/jobs/${id}`,
      applyUrl: `https://example.test/jobs/${id}`,
      postedAt: '2026-10-19T09:00:00.000Z',
      isRemote: location === 'Remote',
      employmentType: 'fulltime',
      match: sampleMatch(score, matchedSkills, missingSkills),
    },
    feedbackReason: null,
    observation: {
      firstSeenAt: '2026-10-19T10:00:00.000Z',
      lastSeenAt: '2026-10-19T10:00:00.000Z',
    },
  };
}

const populatedSearchDetail = {
  runId: 'sample-search-1',
  status: 'completed',
  request: { query: 'Frontend Engineer', sources: ['greenhouse'] },
  sourceOutcomes: [
    {
      source: 'greenhouse',
      status: 'completed',
      accepted: 3,
      limited: false,
      durationMs: 1200,
      errorCode: null,
    },
  ],
  jobs: [
    sampleSearchJob(
      'sample-job-1',
      'Frontend Engineer',
      'Example Technologies',
      'Hyderabad, Telangana',
      0.86,
      ['React', 'TypeScript', 'Next.js'],
      [],
    ),
    sampleSearchJob(
      'sample-job-2',
      'React Developer',
      'Example Systems',
      'Remote',
      0.78,
      ['React', 'TypeScript'],
      ['Next.js'],
    ),
    sampleSearchJob(
      'sample-job-3',
      'Product Engineer',
      'Sample Labs',
      'Bengaluru, Karnataka',
      0.71,
      ['React'],
      ['TypeScript', 'Next.js'],
    ),
  ],
  events: [
    {
      cursor: 'sample-event-1',
      type: 'completed',
      createdAt: '2026-10-19T10:00:00.000Z',
      sourceProgress: null,
    },
  ],
};

// Flagged-off surfaces answer 403 exactly as the real API does while the
// recruiter portal and referrals stay restricted; their baselines are the
// honest unavailable cards, never invented invitations or employers.
const restrictedPaths = new Set([
  '/api/recruiter/invitations',
  '/api/referrals/requests',
  '/api/recruiter/dashboard',
]);

// Batch 149: the localized trigger/panel labels an open-state capture
// clicks and proves, copied from the interface-language catalogue. The
// proof text is what only the opened overlay shows (the account menu's
// private-workspace note, the empty notifications message, the More
// sheet's Help & Support row), so a closed dashboard can never pass
// under an open-state name in any language.
const openStateLabels = {
  en: {
    accountMenu: 'Account menu',
    privateWorkspace: 'Private, single-owner workspace.',
    notifications: 'Notifications',
    noReminders: 'No notifications yet.',
    paletteTitle: 'Go to',
    moreLabel: 'More workspace sections',
    helpSupport: 'Help & Support',
  },
  te: {
    accountMenu: 'ఖాతా మెను',
    privateWorkspace: 'వ్యక్తిగత, ఒకే వినియోగదారు వర్క్‌స్పేస్.',
    notifications: 'నోటిఫికేషన్‌లు',
    noReminders: 'ఇంకా నోటిఫికేషన్‌లు లేవు.',
    paletteTitle: 'వెళ్ళండి',
    moreLabel: 'మరిన్ని వర్క్‌స్పేస్ విభాగాలు',
    helpSupport: 'సహాయం & మద్దతు',
  },
  hi: {
    accountMenu: 'खाता मेनू',
    privateWorkspace: 'निजी, एकल-उपयोगकर्ता कार्यक्षेत्र।',
    notifications: 'सूचनाएँ',
    noReminders: 'अभी कोई सूचना नहीं है।',
    paletteTitle: 'जाएँ',
    moreLabel: 'और कार्यक्षेत्र अनुभाग',
    helpSupport: 'सहायता और समर्थन',
  },
} as const;

// Batch 151: the localized dialog labels a modal capture proves,
// copied from the interface-language catalogue. The legal dialog must
// show its title with the accept button still disabled; the interview
// drawer must show its title and its localized close button.
const modalLabels = {
  en: {
    legalTitle: 'Our terms have been updated',
    legalAccept: 'Accept and continue',
    interviewTitle: 'Interview rounds for this application',
    interviewClose: 'Close interview rounds',
  },
  te: {
    legalTitle: 'మా నిబంధనలు నవీకరించబడ్డాయి',
    legalAccept: 'అంగీకరించి కొనసాగండి',
    interviewTitle: 'ఈ దరఖాస్తు కోసం ఇంటర్వ్యూ రౌండ్లు',
    interviewClose: 'ఇంటర్వ్యూ రౌండ్లను మూసివేయండి',
  },
  hi: {
    legalTitle: 'हमारी शर्तें अपडेट की गई हैं',
    legalAccept: 'स्वीकार करें और जारी रखें',
    interviewTitle: 'इस आवेदन के लिए साक्षात्कार राउंड',
    interviewClose: 'साक्षात्कार राउंड बंद करें',
  },
} as const;

// Batch 152: the localized loading text a skeleton capture proves,
// copied from the interface-language catalogue. The public route
// loader and the in-shell workspace skeleton carry different text, so
// one can never pass under the other's name in any language.
const loadingLabels = {
  en: { route: 'Loading your workspace…', workspace: 'Loading…' },
  te: { route: 'మీ వర్క్‌స్పేస్ లోడ్ అవుతోంది…', workspace: 'లోడ్ అవుతోంది…' },
  hi: { route: 'आपका कार्यक्षेत्र लोड हो रहा है…', workspace: 'लोड हो रहा है…' },
} as const;
// Synthetic published guide for the published-guide baselines: labelled
// as a sample in its own title and summary, served only by the unsigned
// capture mock below, so no real article, author or date is invented.
// The shape mirrors the published-snapshot endpoint exactly.
const samplePublishedGuide = {
  slug: 'sample-published-guide',
  title: 'Sample published guide',
  summary: 'A sample guide that shows how a published guide reads on this page.',
  metaTitle: 'Sample published guide',
  metaDescription: 'A sample guide that shows how a published guide reads on this page.',
  publishedVersion: 1,
  publishedAt: '2026-10-20T12:00:00.000Z',
  sections: [
    {
      heading: 'Reading a job listing carefully',
      paragraphs: [
        'Start with the responsibilities and the requirements, and note which of ' +
          'your own skills each line asks for. Anything the listing does not say ' +
          'stays unknown; it is never filled in by guessing.',
        'Check where the role is based, how the work is arranged and what the ' +
          'next step in the process is, so you can decide with the full picture ' +
          'before you spend time on an application.',
      ],
      bullets: [
        'Match each requirement to evidence from your own work.',
        'Write down anything unclear and ask about it early.',
        'Keep a copy of the listing with your application notes.',
      ],
    },
    {
      heading: 'Keeping your notes together',
      paragraphs: [
        'Save the listing, the date you applied and every reply in one place. ' +
          'When an interview is arranged, those notes are the fastest way to ' +
          'prepare honest, specific answers.',
      ],
    },
  ],
} as const;

// Route error boundary actions per interface language, copied from the
// catalogue, so a capture proves the recovery card rendered in its own
// language with both ways out present.
const routeErrorLabels = {
  en: { tryAgain: 'Try again', goToDashboard: 'Go to dashboard' },
  te: { tryAgain: 'మళ్లీ ప్రయత్నించండి', goToDashboard: 'డాష్‌బోర్డ్‌కు వెళ్లండి' },
  hi: { tryAgain: 'फिर कोशिश करें', goToDashboard: 'डैशबोर्ड पर जाएँ' },
} as const;

const stableCss = `
  *, *::before, *::after {
    animation: none !important;
    transition: none !important;
    caret-color: transparent !important;
  }
`;

// Batch 152: at 320px the bottom tab bar's six columns are narrower
// than its longest labels, and the page-overflow check cannot see a
// label clipped inside its own column; a narrow capture must prove
// every tab label fits, or it would baseline the clipping.
async function assertBottomNavLabelsFit(page: Page, name: string) {
  const clipped = await page.evaluate(() => {
    const nav = document.querySelector('nav[class*="mobileNav"]');
    if (!nav) return ['missing bottom navigation'];
    return Array.from(nav.children)
      .filter((item) => item.scrollWidth > item.clientWidth + 1)
      .map((item) => item.textContent?.trim() ?? '');
  });
  assert.deepEqual(clipped, [], `${name} bottom navigation clips labels: ${clipped.join(', ')}`);
}

async function captureScreen(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  screen: CaptureScreen,
): Promise<Buffer> {
  // Batch 146: a te/hi screen runs in its own browser locale and seeds
  // the stored interface language before any app script reads it, the
  // same way the theme is seeded; every other screen stays English.
  const locale = 'locale' in screen ? screen.locale : 'en';
  const context = await browser.newContext({
    viewport: { width: screen.width, height: screen.height },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    locale: locale === 'en' ? 'en-US' : `${locale}-IN`,
    timezoneId: 'UTC',
  });
  try {
    const page = await context.newPage();
    const unmocked: string[] = [];
    // Batch 152: a loading-skeleton capture settles on its start
    // screen first, then holds the target route's script chunk while
    // clicking its real navigation link, so the framework's own
    // loading boundary renders exactly as it does on a slow
    // connection. The hold is armed only after the start screen has
    // settled; its own chunks are never delayed.
    let holdChunks = false;
    if ('loadingState' in screen) {
      await page.route('**/_next/static/**', async (route) => {
        if (holdChunks && route.request().url().endsWith('.js')) return;
        return route.continue();
      });
    }
    // Batch 150: the workspace-unavailable screens fail the session read
    // itself (500, retried once by the session query), exactly as an
    // unreachable API answers; every other screen keeps its fixture.
    const sessionFailure =
      'failureState' in screen && screen.failureState === 'workspaceUnavailable';
    if (screen.signedIn) {
      // Freeze the clock so the time-of-day greeting is identical on every run.
      await page.clock.setFixedTime(new Date('2026-10-20T12:00:00.000Z'));
      // Seed the persisted dashboard theme before any app script reads it.
      await page.addInitScript(
        ({ theme, language }) => {
          window.localStorage.setItem('careerscope:dashboard-theme', theme);
          window.localStorage.setItem('careerscope:interface-language', language);
        },
        { theme: screen.theme, language: locale },
      );
      const populated = 'populated' in screen && screen.populated;
      await page.route('**/api/**', (route) => {
        const url = new URL(route.request().url());
        const { pathname } = url;
        if (sessionFailure && pathname === '/api/session')
          return route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'INTERNAL',
              message: 'Internal error',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          });
        // Batch 151: the legal-acceptance screens carry a session whose
        // legal versions moved on, so the blocking dialog opens over
        // the populated dashboard exactly as it does for a returning
        // owner; registration itself stays closed and nothing is
        // accepted by the capture. The interview-drawer screens answer
        // the deep-linked lead detail and its empty interview rounds,
        // history, status proposals and duplicate check, so the drawer
        // baselines its honest empty organizer, never invented rounds.
        if ('modalState' in screen && screen.modalState === 'legal-acceptance') {
          if (pathname === '/api/session')
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                ...(signedInFixtures['/api/session'] as Record<string, unknown>),
                legalAcceptanceEnabled: true,
              }),
            });
          if (pathname === '/api/account/legal')
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({
                acceptanceRequired: true,
                acceptedTermsVersion: '1',
                acceptedPrivacyVersion: '1',
                current: {
                  termsVersion: '2',
                  termsUrl: 'https://example.test/terms',
                  privacyVersion: '2',
                  privacyUrl: 'https://example.test/privacy',
                },
              }),
            });
        }
        if ('modalState' in screen && screen.modalState === 'interview-drawer') {
          const leadDetail = populatedLeads.find((lead) => lead.id === 'sample-lead-5');
          const modalFixture =
            pathname === '/api/leads/sample-lead-5'
              ? leadDetail
              : pathname === '/api/leads/sample-lead-5/interviews' ||
                  pathname === '/api/leads/sample-lead-5/status-proposals' ||
                  pathname === '/api/application-stages'
                ? { items: [] }
                : pathname === '/api/leads/sample-lead-5/history'
                  ? { items: [], nextCursor: null }
                  : pathname === '/api/leads/sample-lead-5/possible-duplicates'
                    ? { entries: [] }
                    : undefined;
          if (modalFixture)
            return route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(modalFixture),
            });
        }
        if (pathname === '/api/profile/photo') return route.fulfill({ status: 204 });
        if (populated && pathname === '/api/leads') {
          // Status-filtered exactly as the real API answers, so the
          // dashboard counts and each list tab see their own leads.
          const status = url.searchParams.get('status');
          const items = populatedLeads.filter((lead) => !status || lead.status === status);
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ items, nextCursor: null }),
          });
        }
        if (populated && pathname.startsWith('/api/searches/'))
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(populatedSearchDetail),
          });
        if (pathname.startsWith('/api/leads/by-job/'))
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ lead: null }),
          });
        if (restrictedPaths.has(pathname))
          return route.fulfill({
            status: 403,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'FORBIDDEN',
              message: 'Not available',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          });
        const fixture = populated
          ? (populatedFixtures[pathname] ?? signedInFixtures[pathname])
          : signedInFixtures[pathname];
        if (!fixture) unmocked.push(pathname);
        return route.fulfill({
          status: fixture ? 200 : 404,
          contentType: 'application/json',
          body: JSON.stringify(
            fixture ?? {
              code: 'NOT_FOUND',
              message: 'Not found',
              requestId: '00000000-0000-4000-8000-000000000000',
            },
          ),
        });
      });
    } else {
      // Batch 145: seed the stored theme before any app script reads it,
      // exactly as for the signed-in capture, so a dark public baseline
      // proves the public shell honours the visitor's preference.
      await page.addInitScript(
        ({ theme, language }) => {
          window.localStorage.setItem('careerscope:dashboard-theme', theme);
          window.localStorage.setItem('careerscope:interface-language', language);
        },
        { theme: screen.theme, language: locale },
      );
      if ('routeState' in screen && screen.routeState === 'routeError') {
        // Force a deterministic render error in the capture harness
        // only: the published-guide view reads its slug through
        // URLSearchParams.get during render, so making that one read
        // throw exercises the real route error boundary exactly as a
        // render failure does. The boundary, the root layout and every
        // other screen never read that key, and no production route,
        // copy or test hook exists for this capture. If the view stops
        // reading the slug this way, the capture fails on its missing
        // error heading instead of baselining the guide.
        await page.addInitScript(() => {
          const originalGet = URLSearchParams.prototype.get;
          URLSearchParams.prototype.get = function (name: string) {
            if (name === 'slug') throw new Error('forced render error for visual capture');
            return originalGet.call(this, name);
          };
        });
      }
      // The screen must not depend on live data: every API call is answered
      // as signed out, except the public guides list, which answers empty
      // so the resources index baselines only the built-in guides and
      // never races a retry against an unreachable API. The
      // published-guide screens answer the synthetic sample guide
      // instead: the index card, the populated article, its held-open
      // loading note and the missing-slug 404.
      await page.route('**/api/**', async (route) => {
        const { pathname } = new URL(route.request().url());
        if (sessionFailure && pathname === '/api/session')
          return route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'INTERNAL',
              message: 'Internal error',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          });
        if (pathname === '/api/content/guides')
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              guides:
                'routeState' in screen && screen.routeState === 'publishedIndex'
                  ? [
                      {
                        slug: samplePublishedGuide.slug,
                        title: samplePublishedGuide.title,
                        summary: samplePublishedGuide.summary,
                        publishedVersion: samplePublishedGuide.publishedVersion,
                        publishedAt: samplePublishedGuide.publishedAt,
                      },
                    ]
                  : [],
            }),
          });
        if (pathname === `/api/content/guides/${samplePublishedGuide.slug}`) {
          if ('routeState' in screen && screen.routeState === 'loadingGuide') {
            // Hold the sample response open so the loading note is the
            // settled screen; the capture context closing ends the hold.
            await new Promise(() => {});
          }
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ guide: samplePublishedGuide }),
          });
        }
        if (pathname.startsWith('/api/content/guides/'))
          return route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: JSON.stringify({
              code: 'NOT_FOUND',
              message: 'Not found',
              requestId: '00000000-0000-4000-8000-000000000000',
            }),
          });
        // Stitch regime: the sign-in rows capture the real email-OTP
        // form, so their session enables OTP (registration stays
        // closed) and the code request answers like the real API —
        // the success state is reached through the form, never by
        // seeding component state.
        if (screen.otpSession && pathname === '/api/otp/request')
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ resendAfterSeconds: 30 }),
          });
        return route.fulfill({
          status: pathname === '/api/session' ? 200 : 401,
          contentType: 'application/json',
          body:
            pathname === '/api/session'
              ? JSON.stringify(
                  screen.otpSession
                    ? { authenticated: false, emailOtpEnabled: true, registrationEnabled: false }
                    : { authenticated: false },
                )
              : JSON.stringify({ error: 'unauthenticated' }),
        });
      });
    }
    if (screen.stitchState) {
      // Freeze the clock so the resend countdown in the OTP success
      // state reads the same on every run.
      await page.clock.setFixedTime(new Date('2026-10-20T12:00:00.000Z'));
    }
    await page.goto(`${baseUrl}${screen.path}`, {
      // The loading-guide capture holds its guide response open, so the
      // network never idles; its loading note is the settled proof.
      waitUntil:
        'routeState' in screen && screen.routeState === 'loadingGuide'
          ? 'domcontentloaded'
          : 'networkidle',
    });
    if ('loadingState' in screen) {
      // Batch 152: prove the start screen settled in its named theme
      // (the populated dashboard fixture, or the public about page
      // carrying the registration-closed note), then hold the target
      // route's script chunk and click its real navigation link so
      // the loading skeleton renders. The skeleton must prove its
      // bars and localized loading text, stay inside the viewport
      // and cause no horizontal overflow — the settled screen behind
      // a skeleton that never appeared must fail here instead of
      // being baselined under a loading name.
      await page.waitForFunction(
        () => (document.querySelector('h1')?.textContent?.trim().length ?? 0) > 0,
        undefined,
        { timeout: 30_000 },
      );
      if (screen.signedIn) {
        await page.waitForFunction(
          (text) => (document.body.textContent ?? '').includes(text),
          'Example Technologies',
          { timeout: 30_000 },
        );
      } else {
        // Localized copy applies on hydration; wait for the note in
        // this screen's language rather than reading pre-hydration text.
        await page
          .waitForFunction(
            (text) => (document.body.textContent ?? '').includes(text),
            closedNoteByLocale[locale],
            { timeout: 30_000 },
          )
          .catch(() => {
            throw new Error(`${screen.name} start screen lost the registration-closed note`);
          });
      }
      holdChunks = true;
      await page
        .locator(`a[href="${screen.loadingState === 'route' ? '/contact' : '/saved'}"]:visible`)
        .first()
        .click();
      await page.locator('[data-route-skeleton]').waitFor({ state: 'visible', timeout: 30_000 });
      assert.equal(
        await page.locator('[data-route-skeleton] span').count(),
        3,
        `${screen.name} skeleton lost its bars`,
      );
      const skeletonText = await page.evaluate(() => document.body.textContent ?? '');
      assert.ok(
        skeletonText.includes(loadingLabels[locale][screen.loadingState]),
        `${screen.name} skeleton did not render in ${locale}`,
      );
      // The stored theme applies on hydration (server render is light),
      // which can lag networkidle on a loaded machine; wait for the
      // named theme instead of asserting the pre-hydration value. A
      // screen that never reaches it still fails, by timeout.
      await page
        .waitForFunction(
          (theme) => document.querySelector('[data-theme]')?.getAttribute('data-theme') === theme,
          screen.theme,
          { timeout: 30_000 },
        )
        .catch(() => {
          throw new Error(`${screen.name} did not render the ${screen.theme} theme`);
        });
      const cardBox = await page.locator('.route-state-card').first().boundingBox();
      assert.ok(cardBox, `${screen.name} skeleton card has no layout box`);
      assert.ok(
        cardBox.x >= 0 && cardBox.x + cardBox.width <= screen.width + 1,
        `${screen.name} skeleton card leaves the viewport horizontally (${cardBox.x}..${cardBox.x + cardBox.width} of ${screen.width})`,
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        0,
        `${screen.name} overflows horizontally with the skeleton open`,
      );
      if (!screen.signedIn) {
        assert.ok(
          !/create[^.]*account|sign up|ఖాతాను సృష్టించండి|खाता बनाएँ/i.test(skeletonText),
          `${screen.name} offered registration while it is closed`,
        );
      }
      assert.deepEqual(
        unmocked,
        [],
        `${screen.name} made unmocked API reads: ${unmocked.join(', ')}`,
      );
      if (screen.signedIn && screen.width <= 360) await assertBottomNavLabelsFit(page, screen.name);
      // Park the pointer away from the navigation link so a hover
      // state never becomes part of the baseline.
      await page.mouse.move(0, 0);
    } else if (screen.signedIn) {
      // The capture is only a baseline if the authenticated shell and the
      // dashboard heading actually rendered; an error or sign-in screen
      // must fail here instead of being baselined.
      await page.waitForFunction(
        () => (document.querySelector('h1')?.textContent?.trim().length ?? 0) > 0,
        undefined,
        { timeout: 30_000 },
      );
      assert.equal(
        new URL(page.url()).pathname,
        screen.path.split('?')[0],
        `${screen.name} left its route`,
      );
      // Batch 150: the signed-in workspace-unavailable screen must prove
      // that exact heading rendered; every other signed-in screen must
      // prove it did not.
      assert.equal(
        await page
          .getByRole('heading', { level: 1, name: workspaceUnavailableByLocale[locale] })
          .count(),
        sessionFailure ? 1 : 0,
        sessionFailure
          ? `${screen.name} did not render the workspace-unavailable state`
          : `${screen.name} rendered the workspace-unavailable state`,
      );
      if (sessionFailure) {
        // Batch 150: the tablet capture first squeezed this card into
        // the 76px icon-rail column with its text clipped, and the
        // overflow check could not see it; the heading must keep a
        // readable measure at every width.
        const headingBox = await page
          .getByRole('heading', { level: 1, name: workspaceUnavailableByLocale[locale] })
          .boundingBox();
        assert.ok(
          headingBox && headingBox.width >= 120,
          `${screen.name} workspace-unavailable card is squeezed (${headingBox?.width}px)`,
        );
      }
      // A baseline must be the settled empty/restricted state, never a
      // loading screen captured before its fixture answered. The
      // preparation panel's 'Preparing review...' copy carries no
      // 'loading' word in any language, so it is named explicitly:
      // preparation-dark-hi-mobile was baselined mid-spinner without it.
      await page.waitForFunction(
        () =>
          !Array.from(document.querySelectorAll('[role="status"]')).some((node) =>
            /loading|preparing|లోడ్|సిద్ధమవుతోంది|लोड|तैयार हो रही/i.test(node.textContent ?? ''),
          ),
        undefined,
        { timeout: 30_000 },
      );
      // The stored theme applies on hydration (server render is light),
      // which can lag networkidle on a loaded machine; wait for the
      // named theme instead of asserting the pre-hydration value. A
      // screen that never reaches it still fails, by timeout.
      await page
        .waitForFunction(
          (theme) => document.querySelector('[data-theme]')?.getAttribute('data-theme') === theme,
          screen.theme,
          { timeout: 30_000 },
        )
        .catch(() => {
          throw new Error(`${screen.name} did not render the ${screen.theme} theme`);
        });
      // Batch 144: a baseline with horizontal overflow would lock the
      // defect in as the expected screen; refuse it at capture time.
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        0,
        `${screen.name} overflows horizontally`,
      );
      // Batch 152: the 320px narrow regime must also prove the bottom
      // tab labels fit their columns.
      if (screen.width <= 360) await assertBottomNavLabelsFit(page, screen.name);
      if ('expectText' in screen) {
        // A populated baseline must prove its fixture actually rendered;
        // an empty state captured under a populated name would silently
        // re-baseline the wrong screen.
        await page.waitForFunction(
          (text) => (document.body.textContent ?? '').includes(text),
          screen.expectText,
          { timeout: 30_000 },
        );
        if (screen.path === '/resume') {
          // The builder preview renders after a 700ms debounce; baseline
          // the settled preview, never whichever side of the debounce
          // the capture happened to land on.
          await page.waitForFunction(
            () =>
              Array.from(document.querySelectorAll('iframe')).some((frame) =>
                (frame.getAttribute('srcdoc') ?? '').includes('Sample Candidate'),
              ),
            undefined,
            { timeout: 30_000 },
          );
        }
        assert.deepEqual(
          unmocked,
          [],
          `${screen.name} made unmocked API reads: ${unmocked.join(', ')}`,
        );
      }
    }
    if (!screen.signedIn && !('loadingState' in screen)) {
      // Batch 145: a public baseline must prove it rendered its own route
      // in its named theme with no horizontal overflow, the same refusal
      // the signed-in capture applies; a redirect, error page or
      // light-rendered dark screen must fail instead of being baselined.
      await page.waitForFunction(
        () => (document.querySelector('h1')?.textContent?.trim().length ?? 0) > 0,
        undefined,
        { timeout: 30_000 },
      );
      assert.equal(
        new URL(page.url()).pathname,
        screen.path.split('?')[0],
        `${screen.name} left its route`,
      );
      // The stored theme applies on hydration (server render is light),
      // which can lag networkidle on a loaded machine; wait for the
      // named theme instead of asserting the pre-hydration value. A
      // screen that never reaches it still fails, by timeout.
      await page
        .waitForFunction(
          (theme) => document.querySelector('[data-theme]')?.getAttribute('data-theme') === theme,
          screen.theme,
          { timeout: 30_000 },
        )
        .catch(() => {
          throw new Error(`${screen.name} did not render the ${screen.theme} theme`);
        });
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        0,
        `${screen.name} overflows horizontally`,
      );
      const expectText = 'expectText' in screen ? screen.expectText : undefined;
      if (expectText) {
        await page.waitForFunction(
          (text) => (document.body.textContent ?? '').includes(text),
          expectText,
          { timeout: 30_000 },
        );
        // Registration stays closed: every public baseline carries the
        // closed note, never a sign-up claim. Batch 150: the not-found
        // and workspace-unavailable screens are the two honest
        // exceptions — they carry no closed note and offer no sign-up —
        // so they prove the absence of a sign-up claim instead. The
        // route error boundary is the same honest exception.
        const bodyText = await page.evaluate(() => document.body.textContent ?? '');
        if (
          ('failureState' in screen &&
            (screen.failureState === 'notFound' ||
              screen.failureState === 'workspaceUnavailable')) ||
          ('routeState' in screen && screen.routeState === 'routeError')
        ) {
          assert.ok(
            !/create[^.]*account|sign up|ఖాతాను సృష్టించండి|खाता बनाएँ/i.test(bodyText),
            `${screen.name} offered registration while it is closed`,
          );
        } else {
          assert.ok(
            bodyText.includes(closedNoteByLocale[locale]),
            `${screen.name} lost the registration-closed note`,
          );
        }
      }
      if ('routeState' in screen) {
        // Each published-guide / route-error capture must prove its own
        // state rendered — the sample card or article with its real
        // link, the loading or missing note with no article behind it,
        // or the recovery card with both localized actions inside the
        // viewport — or it fails instead of baselining a neighbouring
        // state under this name.
        if (screen.routeState === 'publishedIndex' || screen.routeState === 'publishedGuide') {
          await page.waitForFunction(
            (text) => (document.body.textContent ?? '').includes(text),
            samplePublishedGuide.title,
            { timeout: 30_000 },
          );
          const guideText = await page.evaluate(() => document.body.textContent ?? '');
          assert.ok(
            guideText.includes(samplePublishedGuide.summary),
            `${screen.name} lost the sample guide summary`,
          );
          if (screen.routeState === 'publishedIndex') {
            assert.equal(
              await page
                .locator(`a[href="/resources/guide?slug=${samplePublishedGuide.slug}"]`)
                .count(),
              1,
              `${screen.name} published card link is missing or duplicated`,
            );
          } else {
            assert.ok(
              guideText.includes('Reading a job listing carefully'),
              `${screen.name} lost the sample guide sections`,
            );
            assert.equal(
              await page.locator('main a[href="/resources"]').count(),
              1,
              `${screen.name} back-to-resources link is missing or duplicated`,
            );
          }
        } else if (screen.routeState === 'loadingGuide' || screen.routeState === 'missingGuide') {
          const guideText = await page.evaluate(() => document.body.textContent ?? '');
          assert.ok(
            !guideText.includes(samplePublishedGuide.title),
            `${screen.name} rendered the sample article in the ${screen.routeState} state`,
          );
          assert.equal(
            await page.locator('main a[href="/resources"]').count(),
            1,
            `${screen.name} back-to-resources link is missing or duplicated`,
          );
        } else {
          const labels = routeErrorLabels[locale];
          await page.getByRole('button', { name: labels.tryAgain }).waitFor({ state: 'visible' });
          assert.equal(
            await page.locator('a[href="/dashboard"]').count(),
            1,
            `${screen.name} dashboard recovery link is missing or duplicated`,
          );
          const cardBox = await page.locator('.route-state-card').first().boundingBox();
          assert.ok(cardBox, `${screen.name} error card has no layout box`);
          assert.ok(
            cardBox.x >= 0 && cardBox.x + cardBox.width <= screen.width + 1,
            `${screen.name} error card leaves the viewport horizontally (${cardBox.x}..${cardBox.x + cardBox.width} of ${screen.width})`,
          );
        }
      }
    }
    // Batch 146: the document language must follow the seeded interface
    // language on every screen (assistive technology reads the page in
    // that language), and a te/hi capture must prove its localized
    // chrome actually rendered instead of baselining English.
    await page
      .waitForFunction((lang) => document.documentElement.lang === lang, locale, {
        timeout: 30_000,
      })
      .catch(() => {
        throw new Error(`${screen.name} did not set the document language to ${locale}`);
      });
    if ('localeText' in screen) {
      await page.waitForFunction(
        (text) => (document.body.textContent ?? '').includes(text),
        screen.localeText,
        { timeout: 30_000 },
      );
    }
    if ('openState' in screen) {
      // Batch 149: open the overlay through its real trigger and prove
      // it opened in this screen's language, inside the viewport, with
      // no horizontal overflow — a clipped or closed overlay must fail
      // here instead of being baselined as the expected screen.
      const labels = openStateLabels[locale];
      const panel =
        screen.openState === 'account-menu'
          ? page.locator(`div[role="group"][aria-label="${labels.accountMenu}"]`)
          : screen.openState === 'notifications'
            ? page.locator(`section[aria-label="${labels.notifications}"]`)
            : screen.openState === 'command-palette'
              ? page.locator(`div[role="dialog"][aria-label="${labels.paletteTitle}"]`)
              : page.locator(`div[role="group"][aria-label="${labels.moreLabel}"]`);
      if (screen.openState === 'account-menu') {
        await page.locator(`summary[aria-label="${labels.accountMenu}"]`).click();
        await panel.waitFor({ state: 'visible' });
        assert.ok(
          (await panel.textContent())?.includes('visual@example.test'),
          `${screen.name} account menu lost the signed-in identity`,
        );
        assert.ok(
          (await panel.textContent())?.includes(labels.privateWorkspace),
          `${screen.name} account menu did not render in ${locale}`,
        );
      } else if (screen.openState === 'notifications') {
        await page.locator(`summary[aria-label="${labels.notifications}"]`).click();
        await panel.waitFor({ state: 'visible' });
        await page.waitForFunction(
          (text) => (document.body.textContent ?? '').includes(text),
          labels.noReminders,
          { timeout: 30_000 },
        );
      } else if (screen.openState === 'command-palette') {
        await page.locator(`button[aria-label="${labels.paletteTitle}"]`).click();
        await panel.waitFor({ state: 'visible' });
        await panel.locator('[role="combobox"]').waitFor({ state: 'visible' });
      } else {
        const trigger = page.locator(`button[aria-label="${labels.moreLabel}"]`);
        await trigger.click();
        assert.equal(
          await trigger.getAttribute('aria-expanded'),
          'true',
          `${screen.name} More sheet did not expand`,
        );
        await panel.waitFor({ state: 'visible' });
        assert.ok(
          (await panel.textContent())?.includes(labels.helpSupport),
          `${screen.name} More sheet did not render in ${locale}`,
        );
      }
      const box = await panel.boundingBox();
      assert.ok(box, `${screen.name} overlay has no layout box`);
      assert.ok(
        box.x >= 0 && box.x + box.width <= screen.width + 1,
        `${screen.name} overlay leaves the viewport horizontally (${box.x}..${box.x + box.width} of ${screen.width})`,
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        0,
        `${screen.name} overflows horizontally with the overlay open`,
      );
      // Park the pointer away from the trigger so a hover state never
      // becomes part of the baseline.
      await page.mouse.move(0, 0);
    }
    if ('modalState' in screen) {
      // Batch 151: prove the modal actually opened in this screen's
      // language and stayed inside the viewport — the page behind a
      // closed or clipped dialog must fail here instead of being
      // baselined as the expected screen.
      const labels = modalLabels[locale];
      const dialog = page.locator('div[role="dialog"], form[role="dialog"]');
      if (screen.modalState === 'interview-drawer') {
        const trigger = page.locator('button[aria-haspopup="dialog"]');
        await trigger.scrollIntoViewIfNeeded();
        await trigger.click();
        assert.equal(
          await trigger.getAttribute('aria-expanded'),
          'true',
          `${screen.name} interview drawer trigger did not expand`,
        );
      }
      await dialog.waitFor({ state: 'visible' });
      assert.equal(
        await dialog.getAttribute('aria-modal'),
        'true',
        `${screen.name} dialog is not modal`,
      );
      const dialogText = (await dialog.textContent()) ?? '';
      if (screen.modalState === 'legal-acceptance') {
        assert.ok(
          dialogText.includes(labels.legalTitle),
          `${screen.name} legal dialog did not render in ${locale}`,
        );
        // Nothing is accepted by the capture: the checkbox starts
        // unticked and the accept button stays disabled until the
        // owner ticks it.
        assert.equal(
          await dialog.locator('input[type="checkbox"]').isChecked(),
          false,
          `${screen.name} legal checkbox starts ticked`,
        );
        assert.equal(
          await dialog.getByRole('button', { name: labels.legalAccept }).isDisabled(),
          true,
          `${screen.name} legal accept is enabled before confirmation`,
        );
      } else {
        assert.ok(
          dialogText.includes(labels.interviewTitle),
          `${screen.name} interview drawer did not render in ${locale}`,
        );
        await dialog
          .locator(`button[aria-label="${labels.interviewClose}"]`)
          .waitFor({ state: 'visible' });
        // The drawer moves focus to its close button on open; a
        // capture that lost that would baseline a keyboard trap.
        assert.equal(
          await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
          labels.interviewClose,
          `${screen.name} interview drawer did not focus its close button`,
        );
      }
      const box = await dialog.boundingBox();
      assert.ok(box, `${screen.name} dialog has no layout box`);
      assert.ok(
        box.x >= 0 &&
          box.x + box.width <= screen.width + 1 &&
          box.y >= 0 &&
          box.y + box.height <= screen.height + 1,
        `${screen.name} dialog leaves the viewport (${box.x},${box.y} ${box.width}x${box.height} of ${screen.width}x${screen.height})`,
      );
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        0,
        `${screen.name} overflows horizontally with the dialog open`,
      );
      assert.deepEqual(
        unmocked,
        [],
        `${screen.name} made unmocked API reads: ${unmocked.join(', ')}`,
      );
      await page.mouse.move(0, 0);
    }
    if (screen.stitchState) {
      // Validation and success states, reached through the real
      // sign-in form: an invalid email must be refused by the form's
      // own validation without leaving the route or showing the code
      // step, and a valid request must land on the code step with
      // its check-your-inbox notice. A capture that cannot prove its
      // state fails instead of baselining the plain form.
      const emailInput = page.locator('#otp-email');
      await emailInput.waitFor({ state: 'visible', timeout: 30_000 });
      if (screen.stitchState === 'sign-in-validation') {
        await emailInput.fill('not-an-email');
        await page.locator('button[type="submit"]').first().click();
        const validity = await emailInput.evaluate((input: HTMLInputElement) => ({
          valid: input.validity.valid,
          typeMismatch: input.validity.typeMismatch,
          message: input.validationMessage,
        }));
        assert.equal(validity.valid, false, `${screen.name} accepted an invalid email`);
        assert.equal(validity.typeMismatch, true, `${screen.name} lost email type validation`);
        assert.ok(validity.message.length > 0, `${screen.name} showed no validation message`);
        assert.equal(
          await page.locator('#otp-code').count(),
          0,
          `${screen.name} advanced to the code step on an invalid email`,
        );
        assert.equal(new URL(page.url()).pathname, '/sign-in', `${screen.name} left its route`);
      } else {
        await emailInput.fill('visual@example.test');
        await page.locator('button[type="submit"]').first().click();
        await page.locator('#otp-code').waitFor({ state: 'visible', timeout: 30_000 });
        await page.waitForFunction(
          (text) => (document.body.textContent ?? '').includes(text),
          'check your inbox for a verification code',
          { timeout: 30_000 },
        );
      }
      await page.mouse.move(0, 0);
    }
    await page.addStyleTag({ content: stableCss });
    await page.evaluate(() => document.fonts.ready);
    // Signed-in screens capture the viewport, not the full page: the fixed
    // mobile bottom navigation would otherwise stitch across the middle of a
    // full-page image and hide content in the baseline itself.
    return await page.screenshot({ fullPage: !screen.signedIn, animations: 'disabled' });
  } finally {
    await context.close();
  }
}

/**
 * The comparison script runs as plain text in the browser. Bundling it through tsx would add helper
 * calls that do not exist in the page, so it is kept as a string.
 *
 * Exact mode (self-regression) requires identical dimensions. Design
 * mode compares the overlapping top region at the capture width —
 * design screens are taller than a viewport capture — excludes the
 * recorded dummy-data masks, and reports the height delta instead of
 * hiding it inside the pixel count.
 */
const comparePixelsScript = `async ({ expectedUrl, actualUrl, tolerance, exactSize, masks }) => {
  const load = (src) =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = src;
    });
  const [left, right] = await Promise.all([load(expectedUrl), load(actualUrl)]);
  const sizeMatches = left.width === right.width && left.height === right.height;
  if (left.width !== right.width || (exactSize && !sizeMatches)) {
    return {
      changed: 0,
      total: 0,
      masked: 0,
      sizeMatches: false,
      comparedHeight: 0,
      expectedHeight: left.height,
      actualHeight: right.height,
    };
  }
  const comparedHeight = Math.min(left.height, right.height);
  const read = (image) => {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = comparedHeight;
    const context2d = canvas.getContext('2d');
    context2d.drawImage(image, 0, 0);
    return context2d.getImageData(0, 0, image.width, comparedHeight).data;
  };
  const a = read(left);
  const b = read(right);
  const maskedAt = (x, y) =>
    masks.some((mask) => x >= mask.x && x < mask.x + mask.width && y >= mask.y && y < mask.y + mask.height);
  let changed = 0;
  let total = 0;
  let masked = 0;
  for (let y = 0; y < comparedHeight; y += 1) {
    for (let x = 0; x < left.width; x += 1) {
      if (maskedAt(x, y)) {
        masked += 1;
        continue;
      }
      total += 1;
      const i = (y * left.width + x) * 4;
      if (
        Math.abs(a[i] - b[i]) > tolerance ||
        Math.abs(a[i + 1] - b[i + 1]) > tolerance ||
        Math.abs(a[i + 2] - b[i + 2]) > tolerance ||
        Math.abs(a[i + 3] - b[i + 3]) > tolerance
      )
        changed += 1;
    }
  }
  return {
    changed,
    total,
    masked,
    sizeMatches,
    comparedHeight,
    expectedHeight: left.height,
    actualHeight: right.height,
  };
}`;

interface PixelComparison {
  changed: number;
  total: number;
  masked: number;
  sizeMatches: boolean;
  comparedHeight: number;
  expectedHeight: number;
  actualHeight: number;
}

/** Counts pixels that differ between two PNGs. The comparison runs in a browser canvas, so no image library is needed. */
async function comparePixels(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  expected: Buffer,
  actual: Buffer,
  options: { exactSize: boolean; masks?: readonly VisualMask[] },
): Promise<PixelComparison> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const argument = {
      expectedUrl: `data:image/png;base64,${expected.toString('base64')}`,
      actualUrl: `data:image/png;base64,${actual.toString('base64')}`,
      tolerance: channelTolerance,
      exactSize: options.exactSize,
      masks: (options.masks ?? []).map(({ x, y, width, height }) => ({ x, y, width, height })),
    };
    return await page.evaluate(`(${comparePixelsScript})(${JSON.stringify(argument)})`);
  } finally {
    await context.close();
  }
}

async function readBaseline(dir: string, name: string): Promise<Buffer> {
  const path = `${dir}${name}.png`;
  try {
    return await readFile(path);
  } catch {
    // Text-only snapshot pushes cannot carry the binary PNG; its base64
    // twin carries the identical bytes.
    const encoded = await readFile(`${path}.b64`, 'utf8').catch(() => {
      throw new Error(`missing baseline ${name}; run with VISUAL_UPDATE=1 on the CI image`);
    });
    return Buffer.from(encoded.replace(/\s+/g, ''), 'base64');
  }
}

function baselineExists(dir: string, name: string): boolean {
  return existsSync(`${dir}${name}.png`) || existsSync(`${dir}${name}.png.b64`);
}

async function writeBaseline(dir: string, name: string, actual: Buffer) {
  const path = `${dir}${name}.png`;
  await writeFile(path, actual);
  const encoded = actual.toString('base64').replace(/(.{76})/g, '$1\n');
  await writeFile(`${path}.b64`, encoded.endsWith('\n') ? encoded : `${encoded}\n`);
}

function viewportName(screen: CaptureScreen): string {
  if (screen.viewportName) return screen.viewportName;
  if (screen.width >= 1440) return 'desktop';
  if (screen.width >= 1024) return 'desktop';
  if (screen.width >= 600) return 'tablet';
  if (screen.width <= 360) return 'narrow';
  return 'mobile';
}

async function designResult(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  screen: CaptureScreen,
  actual: Buffer,
): Promise<VisualDesignResult | undefined> {
  if (!screen.designCompared) return undefined;
  if (!screen.designReference) {
    return {
      reference: 'none',
      status: 'missing-reference',
      diffPercent: null,
      changedPixels: null,
      comparedPixels: null,
      maskedPercent: null,
      heightDeltaPx: null,
      masks: [],
      note:
        `no Stitch screenshot downloaded for ${screen.routeLabel ?? screen.path} at ` +
        `${screen.width}px; download it via Stitch MCP and add it to visual-design-reference/`,
    };
  }
  const reference = designReferenceByName(screen.designReference);
  const expected = await readBaseline(designReferenceDir, reference.name);
  const comparison = await comparePixels(browser, expected, actual, {
    exactSize: false,
    masks: reference.masks,
  });
  const percent = diffPercent(comparison.changed, comparison.total);
  const comparedArea = comparison.total + comparison.masked;
  return {
    reference: reference.name,
    status:
      percent === null
        ? 'size-mismatch'
        : designMaxDiffPercent === undefined
          ? 'reported'
          : percent <= designMaxDiffPercent
            ? 'pass'
            : 'fail',
    diffPercent: percent,
    changedPixels: comparison.changed,
    comparedPixels: comparison.total,
    maskedPercent: diffPercent(comparison.masked, comparedArea),
    heightDeltaPx: comparison.actualHeight - comparison.expectedHeight,
    masks: reference.masks,
    note: reference.note,
  };
}

async function writeReport(results: VisualScreenResult[]) {
  const report = buildVisualReport({
    generatedAt: new Date().toISOString(),
    regime: regime === 'stitch' ? `stitch-${scope}` : 'standard',
    baseUrl,
    thresholds,
    designMaxDiffPercent,
    results,
  });
  const markdown = visualReportMarkdown(report);
  const jsonPath =
    process.env.VISUAL_REPORT_JSON ?? `test-results/visual-report-${report.regime}.json`;
  const markdownPath =
    process.env.VISUAL_REPORT_MD ?? `test-results/visual-report-${report.regime}.md`;
  for (const [path, content] of [
    [jsonPath, `${JSON.stringify(report, null, 2)}\n`],
    [markdownPath, markdown],
  ] as const) {
    if (path === 'none') continue;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    process.stdout.write(`visual report: ${path}\n`);
  }
  process.stdout.write(`\n${markdown}`);
  return report;
}

async function main() {
  const dir = regime === 'stitch' ? stitchBaselineDir : baselineDir;
  await mkdir(dir, { recursive: true });
  // Fail fast with a clear message instead of timing out per screen
  // when the web server was never started.
  await fetch(baseUrl, { signal: AbortSignal.timeout(5_000) }).catch(() => {
    throw new Error(
      `visual base ${baseUrl} is not reachable; build and start the web app first ` +
        '(npm run build && npm run start:web), or set CAREERSCOPE_VISUAL_BASE',
    );
  });
  const browser = await chromium.launch({
    args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'],
  });
  const results: VisualScreenResult[] = [];
  try {
    assert.ok(
      shardCount >= 1 && shardIndex >= 0 && shardIndex < shardCount,
      `invalid VISUAL_SHARD=${process.env.VISUAL_SHARD}`,
    );
    const pool: CaptureScreen[] =
      regime === 'stitch'
        ? stitchScreens.filter((screen) => scope === 'full' || screen.core)
        : screens;
    const selected = pool
      .filter((screen) => screen.name.includes(nameFilter))
      .filter((_, index) => index % shardCount === shardIndex);
    assert.ok(selected.length > 0, `no visual screen matches VISUAL_FILTER=${nameFilter}`);
    for (const screen of selected) {
      const result: VisualScreenResult = {
        name: screen.name,
        route: screen.routeLabel ?? screen.path.split('?')[0] ?? screen.path,
        viewport: viewportName(screen),
        width: screen.width,
        height: screen.height,
        state: screen.stateLabel ?? 'settled',
        status: 'error',
        diffPercent: null,
        changedPixels: null,
        totalPixels: null,
        baseline: `${dir}${screen.name}.png`,
      };
      try {
        const actual = await captureScreen(browser, screen);
        result.design = await designResult(browser, screen, actual);
        if (updating) {
          await writeBaseline(dir, screen.name, actual);
          result.status = 'written';
          process.stdout.write(`PASS wrote baseline ${screen.name}\n`);
        } else if (regime === 'stitch' && !baselineExists(dir, screen.name)) {
          // A matrix row with no approved baseline yet is reported as
          // missing — never as a pass. VISUAL_REQUIRE_BASELINES=1
          // turns it into a failure once baselines are approved.
          result.status = 'missing-baseline';
          process.stdout.write(
            `MISSING-BASELINE ${screen.name} (run VISUAL_REGIME=stitch VISUAL_UPDATE=1 to write it)\n`,
          );
        } else {
          const expected = await readBaseline(dir, screen.name);
          const comparison = await comparePixels(browser, expected, actual, { exactSize: true });
          result.changedPixels = comparison.changed;
          result.totalPixels = comparison.total;
          result.diffPercent = diffPercent(comparison.changed, comparison.total);
          if (!comparison.sizeMatches) {
            result.status = 'size-mismatch';
            result.error =
              `changed size: baseline height ${comparison.expectedHeight}, ` +
              `capture height ${comparison.actualHeight}`;
          } else {
            result.status =
              comparison.changed / comparison.total <= maxChangedRatio ? 'pass' : 'fail';
          }
          process.stdout.write(
            `${result.status.toUpperCase()} ${screen.name} ` +
              `(${comparison.changed} changed pixels, ${result.diffPercent ?? '—'}% diff)\n`,
          );
        }
        if (result.design && result.design.diffPercent !== null) {
          process.stdout.write(
            `DESIGN ${screen.name} vs ${result.design.reference}: ` +
              `${result.design.diffPercent}% diff, ${result.design.maskedPercent}% masked, ` +
              `height delta ${result.design.heightDeltaPx}px (${result.design.status})\n`,
          );
        }
      } catch (error) {
        result.status = 'error';
        result.error = (error instanceof Error ? error.message : String(error))
          .replaceAll('\n', ' | ')
          .slice(0, 600);
        process.stdout.write(`ERROR ${screen.name}: ${result.error}\n`);
      }
      results.push(result);
    }
  } finally {
    await browser.close();
  }
  const report = await writeReport(results);
  if (visualReportFailed(report, requireBaselines)) {
    throw new Error(
      `visual regression failed: ${report.summary.fail} diff failure(s), ` +
        `${report.summary.sizeMismatch} size mismatch(es), ${report.summary.error} error(s), ` +
        `${report.summary.designFail} design failure(s)` +
        (requireBaselines ? `, ${report.summary.missingBaseline} missing baseline(s)` : ''),
    );
  }
}

try {
  await main();
} catch (error) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const safe = message
    .replaceAll('\n', ' | ')
    .replace(/cookie:[^|]*/gi, 'cookie: [redacted]')
    .slice(0, 600);
  process.stdout.write(`::error::visual failed: ${safe}\n`);
  throw error;
}
