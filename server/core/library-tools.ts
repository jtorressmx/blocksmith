import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { progress } from '../live/session.ts';
import { creationGuide } from './design.ts';
import { create, duplicate, list, rename } from './index.ts';
import { mapInput } from './map-schema.ts';
import {
   addition,
   edition,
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
 * @param server Host for handlers receiving a project id, name, edition, version, optional map, guide preference or page offset.
 * @returns Nothing.
 */
export function registerLibrary(server: McpServer): void {
   server.registerTool(
      'list_projects',
      {
         description:
            'List up to 100 projects with saved blocks by recency, with UUIDs, names, editions, versions, dimensions and revisions.',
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
            'Start a provisional Java or Bedrock project using a version ID from list_versions. Keep its returned ID until the first block save publishes it in the library. Empty workspaces expire after an hour of inactivity. Optionally import a complete user-provided .bsmap as map. These places are read-only in the app. Returns edition, release, layers and the minecraft-architect skill in next. Use get_map before building from imported places. For existing projects use inspect_project.',
         annotations: addition,
         inputSchema: {
            name,
            version,
            edition,
            map: mapInput.optional(),
            guide: z
               .boolean()
               .optional()
               .describe(
                  'Set false if minecraft-architect is already loaded to skip the duplicate guide. Defaults to true.'
               ),
         },
      },
      ({ name, version, edition, map, guide = true }) =>
         reply(() => {
            const project = create(
               name,
               targetVersion(version, edition),
               { palette: [], blocks: [], map },
               'mcp'
            );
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
