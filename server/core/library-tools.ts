import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { create, duplicate, list, rename } from './index.ts';
import { addition, id, modification, name, offset, query, reply, version } from './protocol.ts';

/**
 * Register library management while reserving deletion for the user interface.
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
            'Create a blank project targeting an installed Java version. Returns the id and revision for edit_blocks.',
         annotations: addition,
         inputSchema: { name, version },
      },
      ({ name, version }) => reply(() => create(name, version))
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
