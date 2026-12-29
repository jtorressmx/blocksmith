import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { overworld } from '../../shared/layers.ts';
import type { BlockInfo } from '../../shared/types.ts';
import { index } from '../game/catalog.ts';
import { catalog, installations } from '../game/index.ts';
import { resources } from '../game/resources.ts';
import { blockLanguage } from './database.ts';
import { UserError } from './limits.ts';
import { planPalette, roles } from './palette.ts';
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
 * Check exact registry IDs in one lookup, sharing identical state definitions.
 * @param version Installed Java release.
 * @param ids Bare or Minecraft-qualified names in request order.
 * @returns Distinct bare IDs grouped by allowed states and defaults, plus unknown IDs.
 */
function lookup(version: string, ids: string[]) {
   const entries = index(resources(version));
   const groups = new Map<string, Pick<BlockInfo, 'properties' | 'defaults'> & { ids: string[] }>();
   const missing: string[] = [];
   for (const id of new Set(ids.map((name) => name.replace(/^minecraft:/, '')))) {
      const entry = entries.get(id);
      if (!entry) {
         missing.push(id);
         continue;
      }
      const { properties, defaults } = entry.info;
      const signature = JSON.stringify([properties, defaults]);
      const group = groups.get(signature) ?? { ids: [], properties, defaults };
      group.ids.push(id);
      groups.set(signature, group);
   }
   return { version, groups: [...groups.values()], missing };
}

/**
 * Register installed client discovery, material planning and localized block searches.
 * @param server Local MCP host. Handlers receive filters, exact IDs, a version ID or material roles.
 * @returns Nothing.
 */
export function registerCatalog(server: McpServer): void {
   server.registerTool(
      'plan_palette',
      {
         description:
            'Before building, turn reference materials and colors into installed Java blocks. Choose a family for each purpose, e.g. metal truss or water basin. Each role returns up to four nearby colors or a tonal range with compatible details. Local only.',
         annotations: query,
         inputSchema: z.strictObject({ version, roles }),
      },
      ({ version, roles }) => reply(() => planPalette(version, roles))
   );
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
            'Use ids for one batch of exact blocks grouped by allowed properties and defaults. For discovery use query by ID or localized name, 25 results per page.',
         annotations: query,
         inputSchema: {
            version,
            ids: z
               .array(
                  z
                     .string()
                     .trim()
                     .max(100)
                     .regex(/^(?:minecraft:)?[a-z0-9_]+$/)
               )
               .min(1)
               .max(64)
               .optional(),
            query: z.string().max(100).optional(),
            offset,
         },
      },
      ({ version, ids, query, offset }) =>
         reply(() => {
            if (ids) {
               if (query !== undefined || offset !== undefined)
                  throw new UserError(
                     'Usa ids sin query ni offset para consultar bloques exactos.'
                  );
               return lookup(version, ids);
            }
            const term = query?.trim() ?? '';
            const start = offset ?? 0;
            const needle = key(term);
            const matches = catalog(version, blockLanguage() ?? undefined).filter(
               (block) => key(block.id).includes(needle) || key(block.name).includes(needle)
            );
            matches.sort((a, b) => Number(key(b.name) === needle) - Number(key(a.name) === needle));
            const exactId = matches.findIndex(
               (block) => block.id === 'minecraft:' + term || block.id === term
            );
            if (exactId > 0) matches.unshift(...matches.splice(exactId, 1));
            return { version, total: matches.length, blocks: matches.slice(start, start + 25) };
         })
   );
}
