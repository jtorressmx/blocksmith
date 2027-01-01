import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

export default defineConfig(
   { ignores: ['.data/**', '.desktop/**', 'release/**', '**/dist/**'] },
   js.configs.recommended,
   ts.configs.recommended,
   {
      rules: {
         'no-console': 'error',
         'no-debugger': 'error',
         'no-empty': ['error', { allowEmptyCatch: false }],
      },
   },
   {
      files: ['{src,site}/**/*.{ts,tsx}'],
      plugins: { 'react-hooks': hooks },
      rules: {
         'react-hooks/rules-of-hooks': 'error',
         'react-hooks/exhaustive-deps': 'error',
      },
   }
);
