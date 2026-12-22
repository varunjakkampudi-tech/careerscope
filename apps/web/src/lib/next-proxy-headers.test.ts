import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

// Canary for the local test-access gate. `testAccessAllowed` refuses any request that carries
// X-Forwarded-For, Forwarded or X-Real-IP, and the browser's /api calls reach the API through
// Next's rewrite proxy. That proxy must add none of those headers, so this test reads the installed
// Next source and fails when a Next upgrade starts forwarding them.
test('the Next rewrite proxy adds no peer-forwarding headers', () => {
  const require = createRequire(import.meta.url);
  const source = readFileSync(
    require.resolve('next/dist/server/lib/router-utils/proxy-request.js'),
    'utf8',
  );
  assert.equal(
    /xfwd/.test(source),
    false,
    'Next enabled httpxy xfwd, which adds forwarding headers',
  );
  assert.match(source, /headers: \{\s*'x-forwarded-host': req\.headers\.host/);
});

// The web app must not be weaker than the production proxy: the isolation
// headers Caddy sets are also set by Next itself, and both keep the
// microphone available to this origin only (voice practice speech
// recognition) instead of disabling it outright.
test('web and proxy security headers agree, microphone self-only', () => {
  const nextConfig = readFileSync(new URL('../../next.config.ts', import.meta.url), 'utf8');
  const caddy = readFileSync(
    new URL('../../../../infra/caddy/Caddyfile.production', import.meta.url),
    'utf8',
  );
  for (const header of [
    'Cross-Origin-Opener-Policy',
    'Cross-Origin-Resource-Policy',
    'Permissions-Policy',
    'X-Content-Type-Options',
    'Referrer-Policy',
    'X-Frame-Options',
  ]) {
    assert.ok(nextConfig.includes(header), `next.config.ts is missing ${header}`);
    assert.ok(caddy.includes(header), `Caddyfile.production is missing ${header}`);
  }
  assert.match(nextConfig, /microphone=\(self\)/);
  assert.match(caddy, /microphone=\(self\)/);
  assert.doesNotMatch(nextConfig, /microphone=\(\)/);
  assert.doesNotMatch(caddy, /microphone=\(\)/);
});
