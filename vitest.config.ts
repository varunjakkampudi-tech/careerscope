/**
 * Node-only test projects: package tests plus web component render tests
 * (server-rendered markup with a seeded query cache; no DOM needed).
 * Other web tests run under node:test (see `test:unit`).
 */

import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const alias = Object.fromEntries(
  ['shared', 'resume', 'matching', 'providers'].map((name) => [
    `@careerscope/${name}`,
    fileURLToPath(new URL(`./packages/${name}/src/index.ts`, import.meta.url)),
  ]),
);

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: {
          name: 'node',
          include: ['packages/{shared,resume,matching,providers}/src/**/*.test.ts'],
          environment: 'node',
          globals: false,
        },
      },
      {
        resolve: {
          alias: { '@': fileURLToPath(new URL('./apps/web/src', import.meta.url)) },
        },
        test: {
          name: 'web',
          include: ['apps/web/src/**/*.test.tsx'],
          environment: 'node',
          globals: false,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/index.ts', '**/types.ts', '**/constants.ts'],
    },
  },
});
