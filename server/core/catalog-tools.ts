import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { overworld } from '../../shared/layers.ts';
import { catalog, installations } from '../game/index.ts';
import { blockLanguage } from './database.ts';
import { offset, query, reply, version } from './protocol.ts';

/**
 * Fold accents and spaces for localized names and registry identifiers.
 * @param value User search query or block name.
 * @returns A lowercase comparison key.
 */
function key(value: string): string {
   return value.trim().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('_', ' ').toLowerCase();
}

/**
 * Register installed client and world layer discovery and localized block searches.
 * @param server Local MCP host. Handlers receive optional filters or a version id.
 * @returns Nothing.
 */
export function registerCatalog(server: McpServer): void {
   server.registerTool(
      'list_versions',
      {
         description:
            'Discover installed Minecraft Java clients, data versions, block counts and Overworld layers for new projects.',
         annotations: query,
      },
      () =>
         reply(() =>
            installations().map((client) => ({
               ...client,
               layers: overworld(client.dataVersion),
            }))
         )
   );
   server.registerTool(
      'search_blocks',
      {
         description:
            'Find up to 25 blocks by id or localized name. Returns every allowed property value and default for that installation. Use offset for more.',
         annotations: query,
         inputSchema: { version, query: z.string().max(100).optional(), offset },
      },
      ({ version, query = '', offset = 0 }) =>
         reply(() => {
            const needle = key(query);
            const matches = catalog(version, blockLanguage() ?? undefined).filter(
               (block) => key(block.id).includes(needle) || key(block.name).includes(needle)
            );
            matches.sort((a, b) => Number(key(b.name) === needle) - Number(key(a.name) === needle));
            const exactId = matches.findIndex(
               (block) => block.id === 'minecraft:' + query.trim() || block.id === query.trim()
            );
            if (exactId > 0) matches.unshift(...matches.splice(exactId, 1));
            return { version, total: matches.length, blocks: matches.slice(offset, offset + 25) };
         })
   );
}
