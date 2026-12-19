import node from '@labnol/js-config/eslint/node';

export default [
  // Claude Code's agent worktrees: whole copies of the repo
  { ignores: ['.claude/**'] },
  ...node,
  // A server logs to the console; Cloud Run collects it
  { files: ['app/**/*.js'], rules: { 'no-console': 'off' } },
  // Apps Script has no modules: its globals are built in, and the page calls uploadImage through google.script.run
  {
    files: ['apps-script/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { PropertiesService: 'readonly', UrlFetchApp: 'readonly', Utilities: 'readonly' },
    },
    rules: { 'no-unused-vars': 'off' },
  },
  { files: ['**/*.js'], rules: { 'import-x/no-default-export': 'error' } },
  // Tool configs must default-export
  { files: ['*.config.js'], rules: { 'import-x/no-default-export': 'off' } },
];
