import path from 'path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'src/**/*.test.ts',
      'packages/erp-core/src/**/*.test.ts',
      'packages/design-tokens/src/**/*.test.ts',
      'app/src/**/*.test.ts',
    ],
    exclude: ['node_modules', 'dist', '.worktrees/**'],
  },
  resolve: {
    alias: {
      src: path.join(process.cwd(), 'src'),
      '@erp/core': path.join(process.cwd(), 'packages/erp-core/src/index.ts'),
      '@erp/design-tokens': path.join(process.cwd(), 'packages/design-tokens/src/index.ts'),
    },
  },
});
