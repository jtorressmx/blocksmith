import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { progress } from '../live/session.ts';
import { creationGuide } from './design.ts';
import { create, duplicate, list, rename } from './index.ts';
import { mapInput } from './map-schema.ts';
import { addition, id, modification, name, offset, query, reply, version } from './protocol.ts';

/**
 * Register library tools, preserving MCP place ownership and reporting presence on creation.
 * @param server Host for handlers receiving a project id, name, version, optional map, guide preference or page offset.
 * @returns Nothing.
 */
export function registerLibrary(server: McpServer): void {
   server.registerTool(
      'list_projects',
      {
         description:
            'List up to 100 projects by recency with UUIDs, names, versions, dimensions and revisions.',
         annotations: query,
         inputSchema: { offset },
      },
      ({ offset = 0 }) =>
         reply(() => {
            const projects = list();
            return { total: projects.length, projects: projects.slice(offset, offset + 100) };
         })
   );
   server.registerTool(
      'create_project',
      {
         description:
            'Start a new Minecraft Java project with no blocks. Optionally supply a complete user-provided .bsmap as map to import places atomically. These places are read-only in the app. Returns layers and the minecraft-architect skill in next. Use get_map before building from imported places. For existing projects use inspect_project.',
         annotations: addition,
         inputSchema: {
            name,
            version,
            map: mapInput.optional(),
            guide: z
               .boolean()
               .optional()
               .describe(
                  'Set false if minecraft-architect is already loaded to skip the duplicate guide. Defaults to true.'
               ),
         },
      },
      ({ name, version, map, guide = true }) =>
         reply(() => {
            const project = create(name, version, { palette: [], blocks: [], map }, 'mcp');
            return {
               ...project,
               live: progress(
                  project.id,
                  project.revision,
                  'Proyecto creado. La construcción empieza con el trazado del plano.',
                  'planning'
               ),
               next: guide
                  ? creationGuide
                  : map
                    ? 'Check get_map for imported places.'
                    : 'Use these layers and revision for the new project.',
            };
         })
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
