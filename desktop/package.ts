import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { Arch, build as pack, Platform } from 'electron-builder';
import { build } from 'esbuild';

import pkg from '../package.json' with { type: 'json' };
import { appId, productName } from './brand.ts';
import { icon } from './icon.ts';

const root = resolve(import.meta.dirname, '..');
const work = join(root, '.desktop');
const require = createRequire(import.meta.url);
const binary: unknown = require('electron');
if (typeof binary !== 'string' || process.platform !== 'win32' || process.arch !== 'x64')
   throw new Error('Compila el instalador en Windows x64.');
const manifest = {
   name: pkg.name,
   version: pkg.version,
   productName,
   author: productName,
   description: 'Taller local de construcciones para Minecraft Java',
   main: 'server/main.mjs',
   type: 'module',
};
await mkdir(work, { recursive: true });
const stage = await mkdtemp(join(work, 'pack-'));
const app = join(stage, 'app');
const resources = join(stage, 'assets');
const target = process.argv.includes('--dir') ? 'dir' : 'nsis';
try {
   await mkdir(app);
   await mkdir(resources);
   await writeFile(join(app, 'package.json'), JSON.stringify(manifest));
   await writeFile(join(resources, 'icon.ico'), await icon(join(root, 'public/block.svg')));
   await build({
      absWorkingDir: root,
      entryPoints: { 'app/server/main': 'desktop/main.ts', 'agent/mcp': 'server/mcp.ts' },
      platform: 'node',
      mainFields: ['module', 'main'],
      format: 'esm',
      target: 'node24',
      bundle: true,
      outdir: stage,
      outExtension: { '.js': '.mjs' },
      external: ['electron'],
      legalComments: 'eof',
      banner: {
         js: "import {createRequire as makeRequire} from 'node:module'; const require=makeRequire(import.meta.url);",
      },
   });
   await pack({
      projectDir: app,
      targets: Platform.WINDOWS.createTarget(target, Arch.x64),
      publish: 'never',
      config: {
         appId,
         productName,
         directories: { output: join(root, 'release'), buildResources: resources },
         electronVersion: pkg.devDependencies.electron,
         electronDist: dirname(binary),
         /** All runtime imports are bundled by esbuild. No inputs are needed.
          * @returns False to skip copying unrelated workspace dependencies.
          */
         beforeBuild: async () => false,
         electronLanguages: ['es', 'es-419', 'en-US'],
         files: [
            'server/main.mjs',
            'package.json',
            { from: join(root, 'dist'), to: 'dist', filter: ['**/*'] },
         ],
         extraResources: [
            { from: join(stage, 'agent'), to: 'agent', filter: ['mcp.mjs'] },
            {
               from: join(root, 'node_modules/minecraft-data/minecraft-data/data'),
               to: 'registry',
               filter: ['dataPaths.json', 'pc/*/blocks.json'],
            },
            ...Object.keys(pkg.dependencies).map((name) => ({
               from: join(root, 'node_modules', name),
               to: 'licenses/' + name,
               filter: ['LICENSE*', 'LICENCE*', 'COPYRIGHT*', 'NOTICE*', 'OFL*'],
            })),
         ],
         win: {
            icon: join(resources, 'icon.ico'),
            artifactName: 'Blocksmith-Setup-${version}-x64.${ext}',
         },
         nsis: {
            oneClick: true,
            perMachine: false,
            createDesktopShortcut: true,
            createStartMenuShortcut: true,
            runAfterFinish: true,
            deleteAppDataOnUninstall: false,
            installerLanguages: ['es_ES', 'en_US'],
            packElevateHelper: false,
         },
      },
   });
} finally {
   if (dirname(await realpath(stage)) === (await realpath(work)))
      await rm(stage, { recursive: true, force: true });
}
