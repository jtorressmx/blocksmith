import { execSync } from 'child_process';

import react from '@vitejs/plugin-react';
import { defineConfig, normalizePath } from 'vite';

import manifest from './package.json' with { type: 'json' };

const projectRoot = normalizePath(import.meta.dirname).replace(/[()[\]{}*?!+@]/g, '\\$&');

let gitBranch = '';
try {
   gitBranch = execSync('git rev-parse --abbrev-ref HEAD', { encoding: 'utf8' }).trim();
} catch {
   // fuera de repositorio o git no disponible
}

export default defineConfig({
   plugins: [react()],
   resolve: { tsconfigPaths: true },
   define: {
      'import.meta.env.VITE_BLOCKSMITH_VERSION': JSON.stringify(manifest.version),
      'import.meta.env.VITE_GIT_BRANCH': JSON.stringify(gitBranch),
   },
   build: {
      rolldownOptions: {
         output: {
            codeSplitting: {
               groups: [
                  { name: 'three-core', test: /three\.core\.js$/ },
                  { name: 'three-webgl', test: /three\.module\.js$/ },
               ],
            },
         },
      },
   },
   server: {
      host: '127.0.0.1',
      fs: {
         deny: [
            '**/.env*',
            '**/.git/**',
            projectRoot + '/**/.codex/**',
            '**/.data/**',
            '**/.desktop/**',
            '**/desktop/**',
            '**/release/**',
            '**/server/**',
            '**/*.{pem,crt,sqlite,sqlite-wal,sqlite-shm}',
         ],
      },
      watch: { ignored: ['**/.data/**', '**/.desktop/**', '**/release/**'] },
   },
});
