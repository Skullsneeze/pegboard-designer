import pluginVue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';
import vueParser from 'vue-eslint-parser';

const browserGlobals = [
  'window',
  'document',
  'navigator',
  'location',
  'history',
  'localStorage',
  'sessionStorage',
  'fetch',
  'DOMParser',
  'HTMLElement',
  'self',
  'requestAnimationFrame',
];

const engineMessage = 'src/engine is pure TS: no Vue or DOM.';

export default tseslint.config(
  { ignores: ['dist/', 'node_modules/', 'source-3mf/'] },
  ...tseslint.configs.recommended,
  ...pluginVue.configs['flat/essential'],
  {
    files: ['**/*.vue'],
    languageOptions: { parser: vueParser, parserOptions: { parser: tseslint.parser } },
  },
  {
    files: ['src/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['vue', 'vue/*', '@vue/*', '*.vue', '**/app/**'], message: engineMessage },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        ...['globalThis', ...browserGlobals].map((name) => ({ name, message: engineMessage })),
      ],
    },
  },
);
