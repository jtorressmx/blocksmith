import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import { strFromU8, unzipSync } from 'fflate';
import { defineConfig, normalizePath } from 'vite';
import { z } from 'zod';

import { modelPreview } from '../server/core/workshop/model-preview.ts';
import { checkDesign, modelDesign } from '../server/core/workshop/model-schema.ts';
import app from '../vite.config.ts';
import { windmillDemo } from './windmill.ts';

const root = resolve(import.meta.dirname, '..');
const packages = createRequire(import.meta.url);
const examples = normalizePath(resolve(root, 'examples')) + '/';
const project = z.object({ family: z.object({ design: modelDesign }) });

export default defineConfig({
   base: './',
   define: { __WINDMILL__: JSON.stringify(windmillDemo()) },
   build: {
      license: { fileName: 'licenses.txt' },
      rolldownOptions: {
         input: {
            home: resolve(import.meta.dirname, 'index.html'),
            blog: resolve(import.meta.dirname, 'blog.html'),
            forest: resolve(import.meta.dirname, 'arbol-del-sol.html'),
         },
      },
   },
   server: { ...app.server, fs: { ...app.server?.fs, allow: [root] } },
   plugins: [
      react(),
      {
         name: 'font-licenses',
         /** Ship the notices for CSS assets omitted by the JavaScript license report. No inputs.
          * @returns Nothing.
          */
         generateBundle() {
            const notices = [
               '@fontsource-variable/inter',
               '@fontsource-variable/space-grotesk',
               '@fontsource/chakra-petch',
            ].map((font) => readFileSync(packages.resolve(font + '/LICENSE'), 'utf8'));
            this.emitFile({
               type: 'asset',
               fileName: 'font-licenses.txt',
               source: notices.join('\n\n'),
            });
         },
      },
      {
         name: 'workshop-covers',
         /** Render checked-in workshop models with the gallery renderer at build time.
          * @param id Resolved file name including the requested asset query.
          * @returns A PNG data URL module for example covers, otherwise no override.
          */
         load(id) {
            if (!id.endsWith('.bsmodel?cover')) return;
            const file = normalizePath(resolve(id.slice(0, -'?cover'.length)));
            if (!file.startsWith(examples)) return;
            this.addWatchFile(file);
            const archive = unzipSync(readFileSync(file), {
               filter: (entry) => entry.name === 'project.json',
            });
            const { family } = project.parse(JSON.parse(strFromU8(archive['project.json'])));
            const { image } = modelPreview(checkDesign(family.design));
            return `export default "data:image/png;base64,${image.toString('base64')}"`;
         },
      },
   ],
});
