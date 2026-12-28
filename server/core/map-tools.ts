import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { emptyMap, mapHeader } from '../../shared/map.ts';
import { mapChanges } from './map-schema.ts';
import { editMap } from './maps.ts';
import { id, modification, offset, query, reply, revision } from './protocol.ts';
import { stored } from './queries.ts';

/** Register paginated map navigation with export metadata and atomic edits of project landmarks.
 * @param server Host for handlers receiving the project ID, page or revision and changes.
 * @returns Nothing.
 */
export function registerMaps(server: McpServer): void {
   server.registerTool(
      'get_map',
      {
         description:
            'List the saved .bsmap in construction order, 50 zones or points per page (zones first). minAppVersion is the minimum Blocksmith version for a new export. Use zone IDs with inspect_project, read_region, render_project, edit_blocks or export_litematic. Use point IDs as edit origins or review route stops. All positions are absolute.',
         annotations: query,
         inputSchema: { id, offset },
      },
      ({ id, offset = 0 }) =>
         reply(() => {
            const { revision, map = emptyMap } = stored(id);
            const { zones, points } = map;
            return {
               id,
               revision,
               ...mapHeader(map),
               total: zones.length + points.length,
               zones: zones.slice(offset, offset + 50),
               points: points.slice(
                  Math.max(0, offset - zones.length),
                  Math.max(0, offset + 50 - zones.length)
               ),
            };
         })
   );
   server.registerTool(
      'edit_map',
      {
         description:
            'Save named inclusive zones and strategic points, even before placing blocks. Upsert only changed entries by stable ID. Preserve other entries. Use notes for construction steps. Up to 128 zones and 256 points. One undoable revision, invalidating existing block previews. Set dryRun to validate only.',
         annotations: modification,
         inputSchema: mapChanges.extend({ id, revision, dryRun: z.boolean().optional() }),
      },
      ({ id, revision, dryRun, ...changes }) =>
         reply(() => editMap(id, revision, { changes }, dryRun))
   );
}
