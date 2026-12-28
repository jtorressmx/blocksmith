import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { creationGuide } from './design.ts';
import { create, duplicate, list, rename } from './index.ts';
import { addition, id, modification, name, offset, query, reply, version } from './protocol.ts';

/**
 * Register library tools, returning the absolute layer range when creating a world project.
 * @param server Host for handlers receiving a project id, new name or page offset.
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
            'Start a new Minecraft Java build in the Blocksmith library. Returns an empty project, layers (minY, seaLevel, maxY) and the full minecraft-architect skill in next. Follow it directly. Use inspect_project for an existing target.',
         annotations: addition,
         inputSchema: { name, version },
      },
      ({ name, version }) => reply(() => ({ ...create(name, version), next: creationGuide }))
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
