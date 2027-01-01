import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { bedrockLinks } from '../../shared/api.ts';
import { biomeDesign } from '../../shared/biome-schema.ts';
import { bedrockWorldVersion, width, worldVersion } from '../../shared/overworld.ts';
import { plan, templates } from '../design/index.ts';
import { progress } from '../live/session.ts';
import {
   prepareArea,
   prepareInput,
   previewArea,
   previewBiome,
   previewInput,
} from '../world/preview.ts';
import { openWorld } from '../world/archive.ts';
import { currentSpace } from '../core/projects/database.ts';
import { modArchives } from '../mcp-build.ts';
import { probeJava } from '../world/regions.ts';
import { biomeTerrain, landscape } from '../world/biome.ts';
import { descriptions, releaseWorld } from '../world/saves.ts';
import { dependencyRequest, manageBedrock } from '../world/bedrock-server.ts';
import { generate, savedWorlds, terrainSupport } from '../world/generate.ts';
import { chunkList, worldInput } from '../world/storage.ts';
import { guides } from './design.ts';
import { create, duplicate, list, rename } from '../core/index.ts';
import { loadSavedChunks } from '../core/projects/library.ts';
import { UserError } from '../core/limits.ts';
import { mapInput } from '../core/editing/map-schema.ts';
import {
   addition,
   edition,
   failure,
   id,
   modification,
   name,
   offset,
   query,
   reply,
   revision,
   targetVersion,
   version,
} from './protocol.ts';

/** Share the map response between read-only inspection and explicit generation.
 * @param operation Preview or preparation promise with image and coverage data.
 * @returns MCP text and PNG, or a controlled tool failure.
 */
async function areaReply(operation: ReturnType<typeof previewArea>) {
   try {
      const { image, ...info } = await operation;
      return {
         content: [
            { type: 'text' as const, text: JSON.stringify(info) },
            { type: 'image' as const, mimeType: 'image/png', data: image },
         ],
      };
   } catch (error) {
      return failure(error);
   }
}

/**
 * Register library tools, preserving MCP place ownership and reporting presence on creation.
 * @param server Host for projects, authored biome maps, templates and local saves.
 * @returns Nothing.
 */
export function registerLibrary(server: McpServer): void {
   server.registerTool(
      'manage_bedrock_server',
      {
         description:
            'Check status, install or remove the optional official Windows x64 Bedrock Dedicated Server for seed generation. Saves and export work without it. Before install show the license and privacy links from status and require explicit user consent to both and the download. Remove only after explicit user confirmation. Never manages external installations.',
         annotations: { ...modification, openWorldHint: true },
         inputSchema: {
            action: z.enum(['status', 'install', 'remove']),
            acceptedTerms: z.literal(true).optional(),
            confirmRemoval: z.literal(true).optional(),
         },
      },
      async (input, { mcpReq: { signal } }) => {
         try {
            const request = dependencyRequest.safeParse(input);
            if (!request.success)
               throw new UserError(
                  'Para instalar confirma acceptedTerms. Para eliminar confirma confirmRemoval. Usa status sin opciones para consultar los requisitos.'
               );
            const status = await manageBedrock(request.data, signal);
            return reply(() => ({ ...status, ...bedrockLinks }));
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'open_world',
      {
         description:
            'Open a local Minecraft folder, .zip or .mcworld explicitly selected by the user. Returns temporary save label, edition, original version, seed and spawn. Use save with inspect_world_area and create_project in this session. Never modifies the source. Close with close_world when finished.',
         inputSchema: { path: z.string().min(1).max(4096) },
         annotations: addition,
      },
      async ({ path }, { mcpReq: { signal } }) => {
         try {
            const info = await openWorld(path, signal);
            return reply(() => ({
               ...info,
               version: info.edition === 'bedrock' ? bedrockWorldVersion : worldVersion,
            }));
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'inspect_saved_blocks',
      {
         description:
            'Probe exact saved Java Overworld cells including modded block IDs, orientation properties, block light and skylight. Use a closed world and the label from open_world or list_saved_worlds. Requires the selected Fabric release. Null means no explicit light array or unlit chunk. Does not generate, edit or load mods.',
         annotations: query,
         inputSchema: {
            save: z.string().min(1).max(255),
            positions: z
               .array(
                  z.tuple([
                     z.int().min(-30000000).max(30000000),
                     z.int().min(-64).max(319),
                     z.int().min(-30000000).max(30000000),
                  ])
               )
               .min(1)
               .max(64),
         },
      },
      async ({ save, positions }, { mcpReq: { signal } }) => {
         try {
            const space = currentSpace();
            if (!space?.target.startsWith('fabric:'))
               throw new UserError('Selecciona un proyecto de Fabric.');
            const { formats } = z
               .object({ formats: z.object({ world: z.int() }) })
               .parse(JSON.parse(modArchives[space.target].manifest));
            const samples = await probeJava(save, space.version, formats.world, positions, signal);
            return reply(() => ({ release: space.version, samples }));
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'inspect_world_area',
      {
         description:
            'Preview a Java or Bedrock save without generating anything. Use version and save from open_world or list_saved_worlds. North is up. The PNG stripes mark missing chunks. Reports northwest block coordinates, side length in blocks, saved count, missing chunk coordinates, surface Y at target and elevation range. Margin adds context around the radius for this preview only. Use the same save, x, z, radius in create_project.world.',
         inputSchema: previewInput.shape,
         annotations: query,
      },
      (input, { mcpReq: { signal } }) => areaReply(previewArea(input, signal))
   );
   server.registerTool(
      'prepare_world_area',
      {
         description:
            'Generate missing chunks for a preview before creating a project. Only use when requested. Uses the selected save and optional absolute chunk pairs. May start a local Minecraft engine. Returns a PNG and prepared chunk coordinates. The last generated area is reusable in this session. Does not edit the save or create a project.',
         inputSchema: prepareInput.shape,
         annotations: addition,
      },
      (input, { mcpReq: { signal } }) => areaReply(prepareArea(input, signal))
   );
   server.registerTool(
      'close_world',
      {
         description:
            'Release a temporary open_world selection and its private extraction. Does not remove any project or original world.',
         inputSchema: { save: z.string().max(255) },
         annotations: modification,
      },
      ({ save }) =>
         reply(() => {
            releaseWorld(save);
            return { closed: true };
         })
   );
   server.registerTool(
      'list_saved_worlds',
      {
         description:
            'List local Java or Bedrock Overworld saves by edition or version from list_versions. Defaults to Java. Use the exact label as create_project.world.save with the same version. Ask the player to save and close the world first. No paths or player data are returned.',
         annotations: query,
         inputSchema: { offset, edition, version: version.optional() },
      },
      ({ offset = 0, edition, version }) =>
         reply(() => {
            const selected = version
               ? targetVersion(version, edition)
               : edition === 'bedrock'
                 ? bedrockWorldVersion
                 : worldVersion;
            if (!terrainSupport(selected))
               throw new UserError('Selecciona una versión con terreno en list_versions.');
            const saves = savedWorlds(selected);
            return {
               version: selected,
               width,
               total: saves.length,
               worlds: descriptions(selected, saves.slice(offset, offset + 100)),
               saves: saves.slice(offset, offset + 100),
               nextOffset: offset + 100 < saves.length ? offset + 100 : undefined,
            };
         })
   );
   server.registerTool(
      'list_projects',
      {
         description:
            'Find constructions in this workspace (legacy requires saved blocks or terrain) by name, UUID or edition. Results include UUIDs and revisions in recency order. Follow nextOffset within the same filters.',
         annotations: query,
         inputSchema: {
            offset,
            edition,
            query: z
               .string()
               .trim()
               .max(80)
               .optional()
               .describe('Substring of the project name or UUID.'),
            limit: z.int().min(1).max(100).optional().describe('Page size. Defaults to 100.'),
         },
      },
      ({ offset = 0, edition, query, limit = 100 }) =>
         reply(() => {
            const term = query?.toLowerCase();
            const projects = list().filter(
               (project) =>
                  (!edition || project.edition === edition) &&
                  (!term || project.name.toLowerCase().includes(term) || project.id.includes(term))
            );
            const end = offset + limit;
            return {
               total: projects.length,
               projects: projects.slice(offset, end),
               nextOffset: end < projects.length ? end : undefined,
            };
         })
   );
   server.registerTool(
      'create_biome_map',
      {
         description:
            'Design a bounded playable Java or Bedrock map by hand. See guide topic worlds. Requires list_versions.biomeMap. Preview with dryRun:true, then repeat the design with dryRun:false to create one terrain project. North is up, gold marks automatic barriers and red marks spawn. Add buildings and vegetation with edit_blocks, then export_world. No seed or server needed.',
         annotations: addition,
         inputSchema: z.strictObject({
            name,
            version,
            edition,
            design: biomeDesign,
            dryRun: z
               .boolean()
               .default(true)
               .describe('Preview only by default. False creates a new project each time.'),
         }),
      },
      ({ name, version, edition, design, dryRun }, { mcpReq: { signal } }) => {
         try {
            const selected = targetVersion(version, edition);
            const site = landscape(selected, design);
            const image = previewBiome(site);
            const terrain = dryRun ? undefined : biomeTerrain(site);
            signal.throwIfAborted();
            const project = terrain && create(name, selected, undefined, 'mcp', terrain);
            const info = {
               ...project,
               saved: !!project,
               version: selected,
               biome: design.biome,
               originXZ: [site.world.x, site.world.z],
               width: site.width,
               groundRange: site.range,
               waterY: site.waterY,
               spawn: site.spawn,
               playableColumns: site.world.biomeMap.columns,
               boundary: {
                  block: 'minecraft:barrier',
                  columns: site.barriers,
                  minY: -64,
                  maxY: 319,
                  outside: 'void',
               },
               next: project
                  ? 'Keep spawn open to the sky. Survey with inspect_terrain. Add landmarks, paths and vegetation inside the polygon with edit_blocks. Review a route from spawn, commit the draft and export_world with terrain in Adventure mode.'
                  : 'Inspect the relief and arrival. Revise the design or repeat it with dryRun:false to save the terrain once.',
            };
            return {
               content: [
                  { type: 'text' as const, text: JSON.stringify(info) },
                  { type: 'image' as const, mimeType: 'image/png', data: image },
               ],
            };
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'create_project',
      {
         description:
            'Start a construction inside the explicitly selected workspace as a Java or Bedrock project using a version ID from list_versions. Keep its ID. Versioned workspaces keep empty constructions. In legacy only, builds without terrain appear in the library after their first block save and expire after an hour of inactivity. To abandon one use finish_activity with discardEmpty:true. Optionally include terrain or a complete user-provided .bsmap. For terrain see guide topic worlds. For existing projects use inspect_project.',
         annotations: addition,
         inputSchema: {
            name,
            version,
            edition,
            map: mapInput.optional(),
            template: z
               .string()
               .min(1)
               .max(80)
               .optional()
               .describe(
                  'Exact built-in plan from list_versions.templates for a flat project. For an existing terrain example use duplicate_project.'
               ),
            world: worldInput
               .optional()
               .describe(
                  'Check list_versions.terrain.sources. Pass {} for random terrain, seed as signed decimal text, or save from list_saved_worlds or open_world. Radius 1–4 selects 32–128 blocks per side. x,z select the build location. Use savedOnly:true to keep missing chunks ungenerated.'
               ),
            guide: z
               .boolean()
               .optional()
               .describe(
                  'Include the build guide in next. Defaults to true. Set false if already loaded or only creating a project.'
               ),
         },
      },
      async (
         { name, version, edition, map, world, template, guide = true },
         { mcpReq: { signal } }
      ) => {
         try {
            const selected = targetVersion(version, edition);
            if (template && (world || !templates(selected).includes(template)))
               throw new UserError('Elige una plantilla compatible para un proyecto sin terreno.');
            const project = create(
               name,
               selected,
               { ...(plan(template) ?? { palette: [], blocks: [] }), map },
               'mcp',
               world && (await generate(selected, world, signal))
            );
            return reply(() => ({
               ...project,
               live: progress(
                  project.id,
                  project.revision,
                  'Proyecto creado. La construcción empieza con el trazado del plano.',
                  'planning'
               ),
               next:
                  [
                     map && 'Check get_map for imported places.',
                     world &&
                        'Survey the site with inspect_terrain. For terrain and world workflows use get_design_guide with topic worlds.',
                     guide && guides.build,
                  ]
                     .filter(Boolean)
                     .join('\n') || 'Use these layers and revision for the new project.',
            }));
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'load_saved_chunks',
      {
         description:
            'Add saved chunks inside a partial project without generating terrain or replacing existing blocks. Specify absolute [chunkX,chunkZ] pairs, or omit chunks to include every saved gap, including previously excluded chunks. Optionally pass a reopened save label from open_world. Returns project coverage and revision.',
         annotations: modification,
         inputSchema: {
            id,
            revision,
            chunks: chunkList.optional(),
            save: z.string().min(1).max(255).optional(),
         },
      },
      async ({ id, revision, chunks, save }, { mcpReq: { signal } }) => {
         try {
            const updated = await loadSavedChunks(id, revision, signal, chunks, save);
            return reply(() => updated);
         } catch (error) {
            return failure(error);
         }
      }
   );
   server.registerTool(
      'duplicate_project',
      {
         description:
            'Create an independent copy of the current build without copying its undo history.',
         annotations: addition,
         inputSchema: { id },
      },
      ({ id }) => reply(() => duplicate(id))
   );
   server.registerTool(
      'rename_project',
      {
         description: 'Update a project display name. Returns the new revision.',
         annotations: modification,
         inputSchema: { id, name },
      },
      ({ id, name }) => reply(() => rename(id, name))
   );
}
