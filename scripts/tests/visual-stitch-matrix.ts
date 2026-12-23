/**
 * Stitch v2 ("Fresh Path") visual matrix: every app route and every
 * forceable state at desktop 1440, tablet 768 and mobile 390.
 *
 * The long-standing suite in visual-regression.ts already baselines
 * every route/state/theme/language at 1280/768/390/320 against itself.
 * This matrix is the design-implementation regime on top of it: the
 * 1440 desktop width the Stitch screens were designed at, one settled
 * capture per route (route map + app routes), the loading / empty /
 * error / 404 / success / validation states the capture harness can
 * force through its existing mocks, and — for landing and dashboard —
 * a design-reference comparison against the downloaded Stitch v2
 * screenshots in visual-design-reference/.
 *
 * Stitch route names map onto app routes as follows (design route
 * map, project 3286983778051890016): /app/<route> in the design is
 * /<route> in the app; board/cover/design-system/components screens
 * are design artefacts, not app routes, and carry no capture.
 * Auth-board and system-board states are covered by the state rows
 * below where the app can actually reach them (expired session,
 * rate-limited sign-in, workspace unavailable, not-found, route
 * error, loading, empty, OTP success/validation, legal modal);
 * onboarding, offline and maintenance have no app route yet and are
 * recorded as gaps in docs/UI-VERIFICATION.md, never faked here.
 */

import type { VisualMask } from './visual-report.js';

export const stitchViewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

export type StitchViewportName = (typeof stitchViewports)[number]['name'];

export interface StitchRoute {
  slug: string;
  /** App route pattern this row covers (dynamic segments kept). */
  routePattern: string;
  /** Concrete path captured (sample slug for dynamic routes). */
  path: string;
  signedIn: boolean;
  /** Synthetic populated owner data instead of the empty state. */
  populated?: boolean;
  /** Fixture proof text; populated rows only, so copy changes in the
   * design pass cannot fail a capture for the wrong reason. */
  expectText?: string;
  /** Unsigned session with email OTP enabled (the real sign-in form). */
  otpSession?: boolean;
  /** Stitch screen key from the design route map. */
  stitchKey: string;
  /** Design-reference baseline per viewport, where one was downloaded. */
  designReference?: Partial<Record<StitchViewportName, string>>;
}

export const stitchRoutes: readonly StitchRoute[] = [
  {
    slug: 'landing',
    routePattern: '/',
    path: '/',
    signedIn: false,
    stitchKey: 'core1-landing',
    designReference: { desktop: 'landing-desktop' },
  },
  {
    slug: 'features',
    routePattern: '/features',
    path: '/features',
    signedIn: false,
    stitchKey: 'pub-features',
  },
  {
    slug: 'how-it-works',
    routePattern: '/how-it-works',
    path: '/how-it-works',
    signedIn: false,
    stitchKey: 'pub-how',
  },
  {
    slug: 'about',
    routePattern: '/about',
    path: '/about',
    signedIn: false,
    stitchKey: 'pub-about',
  },
  {
    slug: 'resources',
    routePattern: '/resources',
    path: '/resources',
    signedIn: false,
    stitchKey: 'pub-resources',
  },
  {
    slug: 'resource-detail',
    routePattern: '/resources/[slug]',
    path: '/resources/how-matching-works',
    signedIn: false,
    stitchKey: 'pub-resource-detail',
  },
  {
    slug: 'resources-guide',
    routePattern: '/resources/guide',
    path: '/resources/guide?slug=sample-published-guide',
    signedIn: false,
    stitchKey: 'pub-resources-guide',
  },
  {
    slug: 'contact',
    routePattern: '/contact',
    path: '/contact',
    signedIn: false,
    stitchKey: 'pub-contact',
  },
  {
    slug: 'grievance',
    routePattern: '/grievance',
    path: '/grievance',
    signedIn: false,
    stitchKey: 'pub-grievance',
  },
  {
    slug: 'sign-in',
    routePattern: '/sign-in',
    path: '/sign-in',
    signedIn: false,
    otpSession: true,
    stitchKey: 'core3-signin',
  },
  {
    slug: 'dashboard',
    routePattern: '/dashboard',
    path: '/dashboard',
    signedIn: true,
    populated: true,
    expectText: 'Example Technologies',
    stitchKey: 'core4-dashboard',
    designReference: { desktop: 'dashboard-desktop', mobile: 'dashboard-mobile' },
  },
  {
    slug: 'resume',
    routePattern: '/resume',
    path: '/resume',
    signedIn: true,
    populated: true,
    expectText: 'Sample Frontend Engineer resume',
    stitchKey: 'core6-resume',
  },
  {
    slug: 'skills',
    routePattern: '/skills',
    path: '/skills',
    signedIn: true,
    populated: true,
    expectText: 'TypeScript',
    stitchKey: 'core9-skills',
  },
  {
    slug: 'jobs',
    routePattern: '/jobs',
    path: '/jobs',
    signedIn: true,
    populated: true,
    expectText: 'Example Technologies',
    stitchKey: 'core7-jobs',
  },
  {
    slug: 'saved',
    routePattern: '/saved',
    path: '/saved',
    signedIn: true,
    populated: true,
    expectText: 'Frontend Engineer',
    stitchKey: 'app-saved',
  },
  {
    slug: 'applications',
    routePattern: '/applications',
    path: '/applications',
    signedIn: true,
    populated: true,
    expectText: 'React Developer',
    stitchKey: 'app-applications',
  },
  {
    slug: 'preparation',
    routePattern: '/preparation',
    path: '/preparation',
    signedIn: true,
    populated: true,
    expectText: 'Profile evidence to review',
    stitchKey: 'core8-preparation',
  },
  {
    slug: 'insights',
    routePattern: '/insights',
    path: '/insights',
    signedIn: true,
    populated: true,
    expectText: 'TypeScript',
    stitchKey: 'app-insights',
  },
  {
    slug: 'settings',
    routePattern: '/settings',
    path: '/settings',
    signedIn: true,
    populated: true,
    expectText: 'Sample browser',
    stitchKey: 'core10-settings',
  },
  {
    slug: 'ai-assistant',
    routePattern: '/ai-assistant',
    path: '/ai-assistant',
    signedIn: true,
    stitchKey: 'app-ai-assistant',
  },
  {
    slug: 'career-resources',
    routePattern: '/career-resources',
    path: '/career-resources',
    signedIn: true,
    stitchKey: 'app-career-resources',
  },
  {
    slug: 'matching',
    routePattern: '/matching',
    path: '/matching',
    signedIn: true,
    stitchKey: 'app-matching',
  },
  {
    slug: 'invitations',
    routePattern: '/invitations',
    path: '/invitations',
    signedIn: true,
    stitchKey: 'app-invitations',
  },
  {
    slug: 'referrals',
    routePattern: '/referrals',
    path: '/referrals',
    signedIn: true,
    stitchKey: 'app-referrals',
  },
  {
    slug: 'recruiter',
    routePattern: '/recruiter',
    path: '/recruiter',
    signedIn: true,
    stitchKey: 'app-recruiter',
  },
  { slug: 'admin', routePattern: '/admin', path: '/admin', signedIn: true, stitchKey: 'app-admin' },
];

export interface StitchState {
  slug: string;
  state: string;
  path: string;
  signedIn: boolean;
  populated?: boolean;
  expectText?: string;
  otpSession?: boolean;
  failureState?: 'expired' | 'rateLimited' | 'notFound' | 'workspaceUnavailable';
  routeState?: 'publishedIndex' | 'publishedGuide' | 'loadingGuide' | 'missingGuide' | 'routeError';
  loadingState?: 'route' | 'workspace';
  modalState?: 'legal-acceptance' | 'interview-drawer';
  /** Interactions only this regime forces (see visual-regression.ts). */
  stitchState?: 'sign-in-validation' | 'sign-in-otp-success';
  stitchKey: string;
}

/**
 * States the harness can force through its existing mocks/fixtures.
 * Each runs at all three viewports, light theme, English; the main
 * suite covers the same states in dark theme and Telugu/Hindi.
 */
export const stitchStates: readonly StitchState[] = [
  {
    slug: 'loading-route',
    state: 'loading',
    path: '/about',
    signedIn: false,
    loadingState: 'route',
    expectText: 'Loading your workspace…',
    stitchKey: 'sys-loading',
  },
  {
    slug: 'loading-workspace',
    state: 'loading',
    path: '/dashboard',
    signedIn: true,
    populated: true,
    loadingState: 'workspace',
    expectText: 'Loading…',
    stitchKey: 'sys-loading',
  },
  {
    slug: 'empty-dashboard',
    state: 'empty',
    path: '/dashboard',
    signedIn: true,
    stitchKey: 'sys-access-empty',
  },
  {
    slug: 'empty-saved',
    state: 'empty',
    path: '/saved',
    signedIn: true,
    stitchKey: 'sys-access-empty',
  },
  {
    slug: 'error-route',
    state: 'error',
    path: '/resources/guide?slug=sample-published-guide',
    signedIn: false,
    routeState: 'routeError',
    expectText: 'This page couldn’t load',
    stitchKey: 'sys-errors',
  },
  {
    slug: 'error-workspace-unavailable',
    state: 'error',
    path: '/dashboard',
    signedIn: true,
    failureState: 'workspaceUnavailable',
    expectText: 'Workspace unavailable',
    stitchKey: 'sys-errors',
  },
  {
    slug: 'not-found',
    state: '404',
    path: '/no-such-page',
    signedIn: false,
    failureState: 'notFound',
    expectText: 'Page not found',
    stitchKey: 'sys-errors',
  },
  {
    slug: 'sign-in-expired',
    state: 'error',
    path: '/sign-in?expired=1',
    signedIn: false,
    failureState: 'expired',
    expectText: 'Your session has expired. Any unsaved changes were not saved.',
    stitchKey: 'sys-access-empty',
  },
  {
    slug: 'sign-in-rate-limited',
    state: 'error',
    path: '/sign-in?notice=rate_limited',
    signedIn: false,
    failureState: 'rateLimited',
    expectText: 'Too many sign-in attempts. Try again shortly.',
    stitchKey: 'auth-board-2',
  },
  {
    slug: 'sign-in-validation',
    state: 'validation',
    path: '/sign-in',
    signedIn: false,
    otpSession: true,
    stitchState: 'sign-in-validation',
    stitchKey: 'sys-feedback',
  },
  {
    slug: 'sign-in-otp-success',
    state: 'success',
    path: '/sign-in',
    signedIn: false,
    otpSession: true,
    stitchState: 'sign-in-otp-success',
    stitchKey: 'sys-feedback',
  },
  {
    slug: 'guide-loading',
    state: 'loading',
    path: '/resources/guide?slug=sample-published-guide',
    signedIn: false,
    routeState: 'loadingGuide',
    expectText: 'Loading the guide…',
    stitchKey: 'sys-loading',
  },
  {
    slug: 'guide-missing',
    state: 'empty',
    path: '/resources/guide?slug=no-such-guide',
    signedIn: false,
    routeState: 'missingGuide',
    expectText: 'This guide is not available.',
    stitchKey: 'sys-access-empty',
  },
  {
    slug: 'modal-legal-acceptance',
    state: 'modal',
    path: '/dashboard',
    signedIn: true,
    populated: true,
    modalState: 'legal-acceptance',
    expectText: 'Our terms have been updated',
    stitchKey: 'sys-feedback',
  },
];

/**
 * Design-reference baselines downloaded from Stitch v2 and stored as
 * base64 twins in visual-design-reference/ (PNGs are local working
 * copies, like the main baselines). Each was resized once, from the
 * Stitch export size to the capture width, so the comparison is
 * pixel-for-pixel at the capture width with no runtime scaling of
 * the reference. Dummy data in the design (names, scores, the hero
 * photograph, activity charts) can never match the implemented UI;
 * the masks below exclude exactly those regions, with reasons, and
 * the masked share is reported beside every design diff. Everything
 * outside the masks — layout, spacing, colour, type, cards, nav —
 * is compared honestly, so the diff stays large until the design is
 * actually implemented.
 */
export interface DesignReference {
  name: string;
  stitchKey: string;
  /** Stitch export size before the one-time resize to capture width. */
  sourceWidth: number;
  sourceHeight: number;
  width: number;
  height: number;
  masks: readonly VisualMask[];
  note: string;
}

export const designReferences: readonly DesignReference[] = [
  {
    name: 'landing-desktop',
    stitchKey: 'core1-landing',
    sourceWidth: 2560,
    sourceHeight: 5482,
    width: 1440,
    height: 3084,
    masks: [
      {
        x: 0,
        y: 0,
        width: 80,
        height: 90,
        reason:
          'Stitch export shows a broken logo image; the implemented inline SVG logo is the contract',
      },
      {
        x: 610,
        y: 130,
        width: 810,
        height: 500,
        reason: 'Dummy hero photograph and dummy roadmap/resume/match/next-step preview cards',
      },
    ],
    note: 'Full-page landing; height delta is reported separately from the pixel diff.',
  },
  {
    name: 'dashboard-desktop',
    stitchKey: 'core4-dashboard',
    sourceWidth: 2560,
    sourceHeight: 2090,
    width: 1440,
    height: 1176,
    masks: [
      {
        x: 0,
        y: 0,
        width: 80,
        height: 90,
        reason:
          'Stitch export shows a broken logo image; the implemented inline SVG logo is the contract',
      },
      {
        x: 170,
        y: 25,
        width: 340,
        height: 50,
        reason: 'Dummy greeting name in the design; the capture owner is a labelled sample',
      },
      {
        x: 170,
        y: 79,
        width: 550,
        height: 28,
        reason: 'Dummy target role, city and cycle in the design',
      },
      {
        x: 968,
        y: 149,
        width: 444,
        height: 270,
        reason: 'Dummy weekly-activity chart and hours in the design',
      },
    ],
    note: 'Viewport capture compared against the top of the taller design screen.',
  },
  {
    name: 'dashboard-mobile',
    stitchKey: 'mob-dashboard',
    sourceWidth: 780,
    sourceHeight: 2540,
    width: 390,
    height: 1270,
    masks: [
      { x: 348, y: 12, width: 35, height: 35, reason: 'Dummy avatar initials in the design' },
      {
        x: 15,
        y: 75,
        width: 330,
        height: 28,
        reason: 'Dummy greeting name in the design; the capture owner is a labelled sample',
      },
      {
        x: 15,
        y: 112,
        width: 360,
        height: 25,
        reason: 'Dummy target role and city in the design',
      },
    ],
    note: 'Viewport capture compared against the top of the taller design screen.',
  },
];

export function designReferenceByName(name: string): DesignReference {
  const reference = designReferences.find((entry) => entry.name === name);
  if (!reference) throw new Error(`unknown design reference ${name}`);
  return reference;
}

/** Routes whose design comparison is expected at every viewport. */
export const designComparedSlugs: readonly string[] = ['landing', 'dashboard'];
