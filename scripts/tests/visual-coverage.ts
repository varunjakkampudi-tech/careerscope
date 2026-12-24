/**
 * Screenshot-coverage guard for scripts/tests/visual-regression.ts.
 *
 * The visual suite baselines a hand-maintained screen list, so a new
 * app route, a renamed screen or a deleted baseline twin could drift
 * out of pixel coverage silently. This module is the fail-closed
 * check that runs before any capture: every `page.tsx` route under
 * apps/web/src/app must be baselined (or listed below as a known gap
 * with its reason), screen names must be unique, and the tracked
 * `<name>.png.b64` baseline twins must match the screen list exactly
 * (no missing twin outside VISUAL_UPDATE=1, no orphan twin ever).
 *
 * Known gaps are deliberate, recorded limits — never silent omissions.
 * Closing one means adding its screens and baselines and deleting its
 * entry here; the guard fails if a listed gap becomes covered or its
 * route disappears, so the list cannot go stale.
 */

export interface VisualScreenRef {
  name: string;
  path: string;
}

export interface KnownVisualGap {
  /** Route path (for route gaps) or state id (for state gaps). */
  id: string;
  reason: string;
  /** What closing the gap requires, so the next batch can pick it up. */
  nextStep: string;
}

/** App routes with no pixel baseline yet. None: every route pattern is
 * baselined, including /resources/guide (populated, loading and
 * missing-slug states from a synthetic published snapshot). */
export const knownUnbaselinedRoutes: readonly KnownVisualGap[] = [];

/** Non-route screens (boundaries/states) with no pixel baseline yet.
 * None: the route error boundary (apps/web/src/app/error.tsx) is
 * baselined through a deterministic render error forced in the capture
 * harness, beside not-found and the other failure states. */
export const knownUnbaselinedStates: readonly KnownVisualGap[] = [];

/**
 * Map app-router file paths (relative to apps/web/src/app, POSIX
 * separators) to route patterns: `page.tsx` files only, route groups
 * `(app)` stripped, dynamic segments kept as `[slug]`.
 */
export function appRoutePatterns(appFiles: readonly string[]): string[] {
  const routes: string[] = [];
  for (const file of appFiles) {
    const parts = file.split('/');
    if (parts[parts.length - 1] !== 'page.tsx') continue;
    const segments = parts
      .slice(0, -1)
      .filter((segment) => !(segment.startsWith('(') && segment.endsWith(')')));
    routes.push(segments.length === 0 ? '/' : `/${segments.join('/')}`);
  }
  return routes.sort();
}

function patternMatches(pattern: string, path: string): boolean {
  const patternParts = pattern.split('/');
  const pathParts = path.split('/');
  if (patternParts.length !== pathParts.length) return false;
  return patternParts.every(
    (part, index) => part === pathParts[index] || (part.startsWith('[') && part.endsWith(']')),
  );
}

export interface VisualCoverageSummary {
  screens: number;
  baselineTwins: number;
  routePatterns: number;
  coveredRoutePatterns: number;
  knownRouteGaps: number;
  knownStateGaps: number;
}

/**
 * Fail closed on any drift between the screen list, the baseline
 * twins on disk and the app routes. `updating` (VISUAL_UPDATE=1)
 * tolerates missing twins for screens being baselined for the first
 * time; orphan twins fail in every mode.
 */
export function assertVisualCoverage(input: {
  screens: readonly VisualScreenRef[];
  baselineNames: readonly string[];
  appFiles: readonly string[];
  updating: boolean;
  /** Recorded route gaps; injectable so the stale-gap guard stays tested
   * while the recorded list itself is empty. */
  knownRouteGaps?: readonly KnownVisualGap[];
}): VisualCoverageSummary {
  const { screens, baselineNames, appFiles, updating } = input;
  const knownRouteGaps = input.knownRouteGaps ?? knownUnbaselinedRoutes;

  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const screen of screens) {
    if (seen.has(screen.name)) duplicates.push(screen.name);
    seen.add(screen.name);
  }
  if (duplicates.length > 0) {
    throw new Error(`duplicate visual screen names: ${duplicates.sort().join(', ')}`);
  }

  const baselineSet = new Set(baselineNames);
  const orphans = baselineNames.filter((name) => !seen.has(name)).sort();
  if (orphans.length > 0) {
    throw new Error(
      `orphan visual baselines with no screen (delete the twin or restore the screen): ${orphans.join(', ')}`,
    );
  }
  if (!updating) {
    const missing = screens
      .map((screen) => screen.name)
      .filter((name) => !baselineSet.has(name))
      .sort();
    if (missing.length > 0) {
      throw new Error(
        `visual screens with no baseline twin (run with VISUAL_UPDATE=1 on the CI image): ${missing.join(', ')}`,
      );
    }
  }

  const screenPaths = [
    ...new Set(screens.map((screen) => screen.path.split('?')[0] ?? screen.path)),
  ];
  const patterns = appRoutePatterns(appFiles);
  const gapIds = new Set(knownRouteGaps.map((gap) => gap.id));

  for (const gap of knownRouteGaps) {
    if (!patterns.includes(gap.id)) {
      throw new Error(
        `known visual gap ${gap.id} no longer matches an app route; remove or update its entry in visual-coverage.ts`,
      );
    }
    if (screenPaths.includes(gap.id)) {
      throw new Error(
        `known visual gap ${gap.id} is now baselined; remove its entry from visual-coverage.ts`,
      );
    }
  }

  const uncovered = patterns.filter(
    (pattern) => !gapIds.has(pattern) && !screenPaths.some((path) => patternMatches(pattern, path)),
  );
  if (uncovered.length > 0) {
    throw new Error(
      `app routes with no visual baseline and no recorded gap: ${uncovered.join(', ')} ` +
        '(add screens to visual-regression.ts or record the gap in visual-coverage.ts)',
    );
  }

  return {
    screens: screens.length,
    baselineTwins: baselineNames.length,
    routePatterns: patterns.length,
    coveredRoutePatterns: patterns.length - gapIds.size,
    knownRouteGaps: knownRouteGaps.length,
    knownStateGaps: knownUnbaselinedStates.length,
  };
}
