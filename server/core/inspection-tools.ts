import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { inspect, region } from './inspect.ts';
import { id, offset, query, reply } from './protocol.ts';
import { point } from './selection.ts';

/**
 * Register bounded read tools for agents checking geometry and materials.
 * @param server Host for handlers receiving a project, an optional offset and selection corners.
 * @returns Nothing.
 */
export function registerInspection(server: McpServer): void {
   server.registerTool(
      'inspect_project',
      {
         description:
            'Get revision, min corner, size, all static entities, total block count and up to 100 states with cell counts and placement item quantities. Use offset for more states.',
         annotations: query,
         inputSchema: { id, offset },
      },
      ({ id, offset = 0 }) => reply(() => inspect(id, offset))
   );
   server.registerTool(
      'read_region',
      {
         description:
            'Read up to 512 occupied cells from inclusive corners as [x,y,z,paletteIndex]. Indices are zero-based and local to the page. Other cells are air after reading all pages of the same revision.',
         annotations: query,
         inputSchema: { id, from: point, to: point, offset },
      },
      ({ id, from, to, offset = 0 }) => reply(() => region(id, from, to, offset))
   );
}
