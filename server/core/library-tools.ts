import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { width, worldVersion } from '../../shared/overworld.ts';
import { plan, templates } from '../design/index.ts';
import { progress } from '../live/session.ts';
import { generate, savedWorlds } from '../world/generate.ts';
import { worldInput } from '../world/storage.ts';
import { creationGuide } from './design.ts';
import { create, duplicate, list, rename } from './index.ts';
import { UserError } from './limits.ts';
import { mapInput } from './map-schema.ts';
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
   targetVersion,
   version,
} from './protocol.ts';

/**
 * Register library tools, preserving MCP place ownership and reporting presence on creation.
 * @param server Host for project, template and local save requests with optional terrain, map and paging.
 * @returns Nothing.
 */
export function registerLibrary(server: McpServer): void {
   server.registerTool(
      'list_saved_worlds',
      {
         description:
            'List local Java Overworld folders in the configured saves directory when the player wants an existing world. Use the selected name as create_project.world.save. The chosen area must already be saved in the supported version. No player files or coordinates are returned.',
         annotations: query,
         inputSchema: { offset },
      },
      ({ offset = 0 }) =>
         reply(() => {
            const saves = savedWorlds();
            return {
               version: worldVersion,
               width,
               total: saves.length,
               saves: saves.slice(offset, offset + 100),
               nextOffset: offset + 100 < saves.length ? offset + 100 : undefined,
            };
         })
   );
   server.registerTool(
      'list_projects',
      {
         description:
            'List up to 100 projects by recency with UUIDs, names, editions, versions, dimensions and revisions.',
         annotations: query,
         inputSchema: { offset, edition },
      },
      ({ offset = 0, edition }) =>
         reply(() => {
            const projects = list().filter((project) => !edition || project.edition === edition);
            return { total: projects.length, projects: projects.slice(offset, offset + 100) };
         })
   );
   server.registerTool(
      'create_project',
      {
         description:
            'Start a Java or Bedrock project using a version ID from list_versions. Optionally generate an Overworld fragment or import a complete user-provided .bsmap as map. These places are read-only in the app. Returns edition, release, layers and the minecraft-architect skill in next. Use get_map before building from imported places. For existing projects use inspect_project.',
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
                  'Java 26.4.1 only. Use a 64x64 full-height Overworld as context. Pass {} for random, seed as signed decimal text for original terrain, or save for an existing local world. Input x,z are the build location. Returned world.x,z are the northwest corner. Inspect terrain and read_region before building.'
               ),
            guide: z
               .boolean()
               .optional()
               .describe(
                  'Set false if minecraft-architect is already loaded to skip the duplicate guide. Defaults to true.'
               ),
         },
      },
      async ({ name, version, edition, map, world, template, guide = true }, { signal }) => {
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
                        'Use inspect_terrain at the target and foundation columns before designing. Use read_region for exact blocks.',
                     guide && creationGuide,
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
