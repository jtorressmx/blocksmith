import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
   plugins: [react()],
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
            '**/.codex/**',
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
