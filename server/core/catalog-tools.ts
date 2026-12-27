import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { catalog, installations } from '../game/index.ts';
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
 * Register tools that resolve installed clients and valid block properties.
 * @param server Local MCP host. Handlers receive optional filters or a version id.
 * @returns Nothing.
 */
export function registerCatalog(server: McpServer): void {
   server.registerTool(
      'list_versions',
      {
         description:
            'Discover locally installed Minecraft Java clients, their data versions and available block counts.',
         annotations: query,
      },
      () => reply(installations)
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
            const matches = catalog(version).filter(
               (block) => key(block.id).includes(needle) || key(block.name).includes(needle)
            );
            const exact = matches.findIndex(
               (block) => block.id === 'minecraft:' + query.trim() || block.id === query.trim()
            );
            if (exact > 0) matches.unshift(...matches.splice(exact, 1));
            return { version, total: matches.length, blocks: matches.slice(offset, offset + 25) };
         })
   );
}
