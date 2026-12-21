/**
 * Visual regression for the public sign-in screen and the signed-in dashboard,
 * saved-leads and jobs empty states. The baselines are PNG files in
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
 */

import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const baseUrl = process.env.CAREERSCOPE_VISUAL_BASE ?? 'http://127.0.0.1:5280';
const updating = process.env.VISUAL_UPDATE === '1';
const baselineDir = fileURLToPath(new URL('./visual-baselines/', import.meta.url));
// A pixel counts as changed when any channel differs by more than this, which ignores anti-aliasing noise.
const channelTolerance = 8;
// The share of changed pixels allowed before the screenshot counts as a regression.
const maxChangedRatio = 0.0005;

const screens = [
  { name: 'sign-in-mobile', width: 390, height: 844, path: '/', signedIn: false, theme: 'light' },
  { name: 'sign-in-desktop', width: 1280, height: 800, path: '/', signedIn: false, theme: 'light' },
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
] as const;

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
  '/api/profile/accessibility': { reducedMotion: false },
  '/api/saved-searches': { items: [] },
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
};

const stableCss = `
  *, *::before, *::after {
    animation: none !important;
    transition: none !important;
    caret-color: transparent !important;
  }
`;

async function captureScreen(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  screen: (typeof screens)[number],
): Promise<Buffer> {
  const context = await browser.newContext({
    viewport: { width: screen.width, height: screen.height },
    deviceScaleFactor: 1,
    colorScheme: 'light',
    reducedMotion: 'reduce',
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  try {
    const page = await context.newPage();
    if (screen.signedIn) {
      // Freeze the clock so the time-of-day greeting is identical on every run.
      await page.clock.setFixedTime(new Date('2026-10-20T12:00:00.000Z'));
      // Seed the persisted dashboard theme before any app script reads it.
      await page.addInitScript((theme) => {
        window.localStorage.setItem('careerscope:dashboard-theme', theme);
      }, screen.theme);
      await page.route('**/api/**', (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/api/profile/photo') return route.fulfill({ status: 204 });
        const fixture = signedInFixtures[pathname];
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
      // The screen must not depend on live data: every API call is answered as signed out.
      await page.route('**/api/**', (route) =>
        route.fulfill({
          status: route.request().url().endsWith('/api/session') ? 200 : 401,
          contentType: 'application/json',
          body: route.request().url().endsWith('/api/session')
            ? JSON.stringify({ authenticated: false })
            : JSON.stringify({ error: 'unauthenticated' }),
        }),
      );
    }
    await page.goto(`${baseUrl}${screen.path}`, { waitUntil: 'networkidle' });
    if (screen.signedIn) {
      // The capture is only a baseline if the authenticated shell and the
      // dashboard heading actually rendered; an error or sign-in screen
      // must fail here instead of being baselined.
      await page.waitForFunction(
        () => (document.querySelector('h1')?.textContent?.trim().length ?? 0) > 0,
        undefined,
        { timeout: 30_000 },
      );
      assert.equal(new URL(page.url()).pathname, screen.path, `${screen.name} left its route`);
      assert.equal(
        await page.getByRole('heading', { level: 1, name: 'Workspace unavailable' }).count(),
        0,
        `${screen.name} rendered the workspace-unavailable state`,
      );
      assert.equal(
        await page.locator('[data-theme]').first().getAttribute('data-theme'),
        screen.theme,
        `${screen.name} did not render the ${screen.theme} theme`,
      );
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
 */
const comparePixelsScript = `async ({ expectedUrl, actualUrl, tolerance }) => {
  const load = (src) =>
    new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = src;
    });
  const [left, right] = await Promise.all([load(expectedUrl), load(actualUrl)]);
  if (left.width !== right.width || left.height !== right.height) {
    return { changed: Number.POSITIVE_INFINITY, total: 1, sizeMatches: false };
  }
  const read = (image) => {
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context2d = canvas.getContext('2d');
    context2d.drawImage(image, 0, 0);
    return context2d.getImageData(0, 0, image.width, image.height).data;
  };
  const a = read(left);
  const b = read(right);
  let changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (
      Math.abs(a[i] - b[i]) > tolerance ||
      Math.abs(a[i + 1] - b[i + 1]) > tolerance ||
      Math.abs(a[i + 2] - b[i + 2]) > tolerance ||
      Math.abs(a[i + 3] - b[i + 3]) > tolerance
    )
      changed += 1;
  }
  return { changed, total: a.length / 4, sizeMatches: true };
}`;

/** Counts pixels that differ between two PNGs. The comparison runs in a browser canvas, so no image library is needed. */
async function changedRatio(
  browser: Awaited<ReturnType<typeof chromium.launch>>,
  expected: Buffer,
  actual: Buffer,
): Promise<{ changed: number; total: number; sizeMatches: boolean }> {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const argument = {
      expectedUrl: `data:image/png;base64,${expected.toString('base64')}`,
      actualUrl: `data:image/png;base64,${actual.toString('base64')}`,
      tolerance: channelTolerance,
    };
    return await page.evaluate(`(${comparePixelsScript})(${JSON.stringify(argument)})`);
  } finally {
    await context.close();
  }
}

async function readBaseline(name: string): Promise<Buffer> {
  const path = `${baselineDir}${name}.png`;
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

async function main() {
  await mkdir(baselineDir, { recursive: true });
  const browser = await chromium.launch({
    args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-color-profile=srgb'],
  });
  try {
    for (const screen of screens) {
      const actual = await captureScreen(browser, screen);
      const path = `${baselineDir}${screen.name}.png`;
      if (updating) {
        await writeFile(path, actual);
        const encoded = actual.toString('base64').replace(/(.{76})/g, '$1\n');
        await writeFile(`${path}.b64`, encoded.endsWith('\n') ? encoded : `${encoded}\n`);
        process.stdout.write(`PASS wrote baseline ${screen.name}
`);
        continue;
      }
      const expected = await readBaseline(screen.name);
      const result = await changedRatio(browser, expected, actual);
      assert.equal(result.sizeMatches, true, `${screen.name} changed size`);
      const ratio = result.changed / result.total;
      assert.ok(
        ratio <= maxChangedRatio,
        `${screen.name}: ${result.changed} pixels changed (${(ratio * 100).toFixed(3)}%)`,
      );
      process.stdout.write(`PASS ${screen.name} (${result.changed} changed pixels)
`);
    }
  } finally {
    await browser.close();
  }
}

await main();
