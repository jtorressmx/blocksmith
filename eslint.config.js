import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

export default defineConfig(
   { ignores: ['.data/**', 'dist/**'] },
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
      files: ['src/**/*.{ts,tsx}'],
      plugins: { 'react-hooks': hooks },
      rules: {
         'react-hooks/rules-of-hooks': 'error',
         'react-hooks/exhaustive-deps': 'error',
      },
   }
);
