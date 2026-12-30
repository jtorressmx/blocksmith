import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { Arch, build as pack, Platform } from 'electron-builder';
import { build } from 'esbuild';

import mcp from '../mcp.json' with { type: 'json' };
import pkg from '../package.json' with { type: 'json' };
import { appId, productName } from './brand.ts';
import { bundle } from './bundle.ts';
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
   license: pkg.license,
   productName,
   author: productName,
   description: 'Taller local de construcciones para Minecraft Java y Bedrock',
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
   await copyFile(join(root, 'LICENSE'), join(app, 'LICENSE'));
   await writeFile(join(resources, 'icon.ico'), await icon(join(root, 'public/block.svg')));
   await build(bundle(root, stage));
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
            'LICENSE',
            { from: join(root, 'dist'), to: 'dist', filter: ['**/*'] },
         ],
         extraResources: [
            { from: join(root, 'server/world/Overworld.java'), to: 'Overworld.java' },
            { from: join(root, 'LICENSE'), to: 'licenses/Blocksmith.txt' },
            {
               from: join(stage, 'agent'),
               to: 'agent',
               filter: ['mcp.mjs', mcp.version + '/mcp.mjs'],
            },
            {
               from: join(root, 'node_modules/minecraft-data/minecraft-data/data'),
               to: 'registry',
               filter: [
                  'dataPaths.json',
                  'pc/*/blocks.json',
                  'pc/*/items.json',
                  'pc/*/blockCollisionShapes.json',
                  'bedrock/{1.21.80,1.26.30,1.26.70}/{blockStates,blocksJ2B,items,blockCollisionShapes}.json',
               ],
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
