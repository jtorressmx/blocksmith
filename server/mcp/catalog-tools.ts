import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { mapLimit } from '../../shared/biome.ts';
import { worldLayers } from '../../shared/layers.ts';
import { worldFormat } from '../../shared/overworld.ts';
import { type BlockInfo, species } from '../../shared/types.ts';
import { currentSpace } from '../core/projects/database.ts';
import { formats, minecraftVersion } from '../../shared/versions.ts';
import { templates } from '../design/index.ts';
import { blockNames, index } from '../game/resources/catalog.ts';
import { catalog, installations } from '../game/index.ts';
import { resources } from '../game/resources/resources.ts';
import { terrainSupport } from '../world/generate.ts';
import { blockLanguage } from '../core/projects/database.ts';
import { UserError } from '../core/limits.ts';
import { planPalette, roles } from '../core/palette.ts';
import { edition, offset, query, reply, targetVersion, version } from './protocol.ts';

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
 * @param version Selected edition and release key.
 * @param ids Bare or Minecraft-qualified names in request order.
 * @returns Design IDs grouped by allowed states, aliases, entity IDs and unknown IDs.
 */
function lookup(version: string, ids: string[]) {
   const assets = resources(version);
   const entries = index(assets);
   const native: Record<string, BlockInfo['bedrock']> = {};
   const aliases: Record<string, string> = {};
   const groups = new Map<string, Pick<BlockInfo, 'properties' | 'defaults'> & { ids: string[] }>();
   const missing: string[] = [];
   const entities: string[] = [];
   for (const id of new Set(ids.map((name) => name.replace(/^minecraft:/, '')))) {
      if (species.some((name) => name === id)) {
         entities.push(id);
         continue;
      }
      const placement = entries.has(id)
         ? id
         : id === 'snow_layer'
           ? 'snow'
           : assets.bedrock?.native.get(id)?.placement;
      const entry = placement && entries.get(placement.split('[')[0]);
      if (!entry) {
         missing.push(id);
         continue;
      }
      const { properties, defaults } = entry.info;
      const designId = entry.info.id.slice(10);
      if (placement && designId !== id) aliases[id] = placement;
      if (entry.info.bedrock) native[designId] = entry.info.bedrock;
      const signature = JSON.stringify([properties, defaults]);
      const group = groups.get(signature) ?? { ids: [], properties, defaults };
      if (!group.ids.includes(designId)) group.ids.push(designId);
      groups.set(signature, group);
   }
   return {
      version,
      ...minecraftVersion(version),
      groups: [...groups.values()],
      missing,
      ...((assets.bedrock || Object.keys(aliases).length) && { aliases }),
      ...(assets.bedrock && { bedrock: native }),
      ...(entities.length && { entities, placementTool: 'set_entities' }),
   };
}

/**
 * Register installation, biome map and export discovery, material planning and block searches.
 * @param server Local MCP host. Handlers receive edition filters, exact IDs, a version ID or material roles.
 * @returns Nothing.
 */
export function registerCatalog(server: McpServer): void {
   server.registerTool(
      'plan_palette',
      {
         description:
            'Plan materials for a Java or Bedrock target. Choose a family per purpose, e.g. metal truss or water basin. Each role returns up to four approximate colors with compatible details. Bedrock previews use local Java artwork when available and approximate materials otherwise.',
         annotations: query,
         inputSchema: z.strictObject({ version, edition, roles }),
      },
      ({ version, edition, roles }) =>
         reply(() => planPalette(targetVersion(version, edition), roles))
   );
   server.registerTool(
      'list_versions',
      {
         description:
            'Within the selected release if any, list installed Java clients and built-in Bedrock targets with layers, templates and terrain capabilities. Reuse id as version. biomeMap enables create_biome_map. terrain enables create_project.world for seeds and saves.',
         annotations: query,
         inputSchema: { edition },
      },
      ({ edition }) =>
         reply(() =>
            installations()
               .filter((client) => !currentSpace() || client.id === currentSpace()?.version)
               .filter((client) => !edition || client.edition === edition)
               .map((client) => ({
                  ...client,
                  format: formats[client.edition],
                  worldFormat: worldFormat(client.id),
                  biomeMap: worldFormat(client.id)
                     ? { maxSpan: mapLimit * 2, boundary: 'barrier', mode: 'adventure' }
                     : undefined,
                  layers: worldLayers(client),
                  templates: templates(client.id),
                  terrain: terrainSupport(client.id),
               }))
         )
   );
   server.registerTool(
      'search_blocks',
      {
         description:
            'Use ids for exact blocks grouped by placement properties and defaults. Aliases include snow_layer for snow[layers=1..8] and native Bedrock names. Shared IDs take precedence. The bedrock field describes group defaults. Use query for discovery by ID or localized name and follow nextOffset. Place entities separately with set_entities.',
         annotations: query,
         inputSchema: {
            version,
            edition,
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
      ({ version: requested, edition, ids, query, offset }) =>
         reply(() => {
            const version = targetVersion(requested, edition);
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
            const native = resources(version).bedrock?.native.get(term.replace(/^minecraft:/, ''));
            const alias =
               key(term.replace(/^minecraft:/, '')) === 'snow layer'
                  ? 'snow'
                  : native?.placement?.split('[')[0];
            const locale = blockLanguage() ?? undefined;
            const entities =
               needle && !start
                  ? blockNames(version, locale)
                       .filter(
                          ([id, name]) =>
                             id.startsWith('entity:') &&
                             (key('minecraft:' + id.slice(7)).includes(needle) ||
                                key(name).includes(needle))
                       )
                       .map(([id, name]) => ({ id: id.slice(7), name }))
                  : [];
            const matches = catalog(version, locale).filter(
               (block) =>
                  (alias && block.id === 'minecraft:' + alias) ||
                  key(block.id).includes(needle) ||
                  key(block.name).includes(needle) ||
                  (block.bedrock && key(block.bedrock.id).includes(needle))
            );
            matches.sort((a, b) => Number(key(b.name) === needle) - Number(key(a.name) === needle));
            const exactId = matches.findIndex(
               (block) => block.id === 'minecraft:' + term || block.id === term
            );
            if (exactId > 0) matches.unshift(...matches.splice(exactId, 1));
            return {
               version,
               ...minecraftVersion(version),
               total: matches.length,
               blocks: matches.slice(start, start + 25),
               nextOffset: start + 25 < matches.length ? start + 25 : undefined,
               ...(entities.length && { entities, placementTool: 'set_entities' }),
            };
         })
   );
}
