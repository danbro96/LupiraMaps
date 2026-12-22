// `src/generated` is orval output and is never linted — the same rule the web client applies to its
// own generated client. The package must stay free of app concerns (no auth, no storage, no
// navigation): the two apps authenticate differently and each installs its own transport.
export default {
  plugins: ['eslint'],
  categories: { correctness: 'off' },
  ignorePatterns: ['node_modules/**', 'src/generated/**', '*.config.ts', 'merge-specs.mjs'],
  overrides: [
    {
      files: ['src/**/*.ts', '*.test.ts'],
      rules: {
        'no-restricted-imports': ['error', {
          patterns: [
            { group: ['@lupira/*', '**/data/*', '**/state/*', '**/ui/*'], message: 'The api package must not reach into an app.' },
          ],
        }],
      },
    },
  ],
};
