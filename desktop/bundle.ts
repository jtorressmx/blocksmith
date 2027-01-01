import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { BuildOptions } from 'esbuild';
import { z } from 'zod';

import manifest from '../mcp.json' with { type: 'json' };
import { mcpSource } from '../server/mcp-source.ts';

/** Bundle the native host and stdio entry with the architecture skill and Fabric inventory.
 * @param root Absolute workspace root.
 * @param outdir Destination for the host, stable launcher and versioned MCP module.
 * @param port Loopback renderer port, present only during development.
 * @returns Shared esbuild options for a release or watched build.
 */
export function bundle(root: string, outdir: string, port?: number): BuildOptions {
   const checkout =
      port === undefined
         ? undefined
         : {
              root,
              node: process.execPath,
              registry: z
                 .object({ version: z.string() })
                 .parse(
                    JSON.parse(
                       readFileSync(join(root, 'node_modules/minecraft-data/package.json'), 'utf8')
                    )
                 ).version,
           };
   return {
      absWorkingDir: root,
      entryPoints: {
         'app/server/main': 'desktop/main.ts',
         ...(port === undefined
            ? {
                 'agent/mcp': 'desktop/agent.ts',
                 ['agent/' + manifest.version + '/mcp']: 'server/mcp.ts',
              }
            : { 'agent/mcp': 'server/mcp.ts' }),
      },
      plugins: [
         {
            name: 'blocksmith-mcp',
            /** Embed the server identity and catalog size in the host and the data in the MCP.
             * @param build Active bundler lifecycle.
             * @returns Nothing.
             */
            setup(build) {
               build.onLoad({ filter: /[\\/]server[\\/]mcp-build\.ts$/ }, () => {
                  const { mcpBuild, guideSources, modArchives, catalogBytes, watchFiles } =
                     mcpSource(root);
                  return {
                     contents:
                        'export const mcpBuild = ' +
                        JSON.stringify(mcpBuild) +
                        '; export const catalogBytes = ' +
                        catalogBytes +
                        '; export const guideSources = ' +
                        JSON.stringify(guideSources) +
                        '; export const modArchives = ' +
                        JSON.stringify(modArchives) +
                        ';',
                     watchFiles,
                  };
               });
            },
         },
      ],
      platform: 'node',
      mainFields: ['module', 'main'],
      format: 'esm',
      target: 'node24',
      bundle: true,
      outdir,
      outExtension: { '.js': '.mjs' },
      external: ['electron'],
      legalComments: 'eof',
      define: {
         BLOCKSMITH_CHECKOUT: JSON.stringify(checkout) ?? 'undefined',
         BLOCKSMITH_BEDROCK_ROOT:
            port === undefined
               ? 'undefined'
               : JSON.stringify(join(root, '.data', 'bedrock-server')),
         BLOCKSMITH_WORLD_SOURCE:
            port === undefined
               ? 'undefined'
               : JSON.stringify(join(root, 'server', 'world', 'Overworld.java')),
         'import.meta.env.DEV': JSON.stringify(port !== undefined),
         'import.meta.env.VITE_PREVIEW_PORT': JSON.stringify(port ?? 0),
      },
      banner: {
         js: "import {createRequire as makeRequire} from 'node:module'; const require=makeRequire(import.meta.url);",
      },
   };
}
