import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'core',
          root: './packages/core',
          include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
          exclude: ['**/node_modules/**', '**/__fixtures__/**'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'action',
          root: './packages/action',
          include: ['src/**/*.test.ts', 'test/**/*.test.ts'],
          exclude: ['**/node_modules/**', '**/__fixtures__/**'],
          environment: 'node',
        },
      },
    ],
  },
});
