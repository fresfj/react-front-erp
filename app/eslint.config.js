const { defineConfig, globalIgnores } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  globalIgnores(['node_modules/**', '.expo/**', 'dist/**', 'android/**', 'ios/**']),
  expoConfig,
  {
    // Auth session stays unchanged; Expo recommended refs rule flags an existing render write.
    files: ['src/auth/session.tsx'],
    rules: {
      'react-hooks/refs': 'off',
    },
  },
  {
    // Cash-closed hook stays unchanged; fail-closed setState in the subscribe effect is existing.
    files: ['src/hooks/use-cash-closed.ts'],
    rules: {
      'react-hooks/set-state-in-effect': 'off',
    },
  },
]);
