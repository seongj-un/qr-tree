import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const textOnly = 'Put text into the page with textContent or input.value only.';

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'test-results/', 'playwright-report/'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // The link and the share hash are user data: never parse them as HTML.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[property.name=/^(innerHTML|outerHTML|insertAdjacentHTML|srcdoc)$/]',
          message: textOnly,
        },
        {
          selector:
            "CallExpression[callee.property.name=/^(write|writeln)$/][callee.object.name='document']",
          message: textOnly,
        },
      ],
    },
  },
);
