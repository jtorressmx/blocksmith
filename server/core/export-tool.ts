import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { compareVersions } from 'compare-versions';

import manifest from '../../package.json' with { type: 'json' };
import { emptyMap, mapHeader, mapRequirement, serializeMap } from '../../shared/map.ts';
import { dataDir } from './database.ts';
import { litematic, UserError } from './index.ts';
import { appVersion, placeId } from './map-schema.ts';
import { addition, id, reply } from './protocol.ts';
import { stored } from './queries.ts';

/** Write a new export in the managed directory without overwriting existing files.
 * @param id Validated project UUID.
 * @param extension File type selected by the tool.
 * @param bytes Encoded file contents.
 * @returns Project identifier, full path and byte count.
 */
function publish(id: string, extension: '.bsmap' | '.litematic', bytes: Buffer) {
   if (dataDir === ':memory:')
      throw new UserError('La biblioteca temporal no admite exportaciones a disco.');
   const directory = join(dataDir, 'exports');
   const path = join(directory, id + '-' + randomUUID() + extension);
   mkdirSync(directory, { recursive: true });
   writeFileSync(path, bytes, { flag: 'wx' });
   return { id, path, bytes: bytes.length };
}

/**
 * Register schematic and map exports, reporting incompatibility with the current importer.
 * @param server Host for handlers receiving a project ID and optional zone or map requirement.
 * @returns Nothing.
 */
export function registerExport(server: McpServer): void {
   server.registerTool(
      'export_litematic',
      {
         description:
            'Write a new .litematic file for the full project or a named zone to the local application exports folder and return its absolute path. World projects anchor layers.seaLevel at the placement origin automatically. Local plans keep their original offsets. Existing files and game worlds are untouched.',
         annotations: addition,
         inputSchema: { id, zone: placeId.optional() },
      },
      ({ id, zone }) => reply(() => publish(id, '.litematic', litematic(id, zone)))
   );
   server.registerTool(
      'export_map',
      {
         description:
            'Write all saved zones, points and notes as .bsmap JSON without blocks or progress. Returns the local path and minimum Blocksmith version. Report any compatibilityWarning. Use export_litematic for geometry.',
         annotations: addition,
         inputSchema: {
            id,
            minAppVersion: appVersion
               .optional()
               .describe(
                  'Require a newer Blocksmith release for this file only. Use an exact semantic version at least as high as minAppVersion from get_map.'
               ),
         },
      },
      ({ id, minAppVersion }) =>
         reply(() => {
            const map = stored(id).map ?? emptyMap;
            const minimum = mapHeader(map).minAppVersion;
            if (minAppVersion && compareVersions(minAppVersion, minimum) < 0)
               throw new UserError(`El archivo debe requerir Blocksmith ${minimum} o posterior.`);
            const file = { ...map, minAppVersion: minAppVersion ?? minimum };
            return {
               ...publish(id, '.bsmap', Buffer.from(serializeMap(file))),
               minAppVersion: file.minAppVersion,
               compatibilityWarning: mapRequirement(file, manifest.version).error,
            };
         })
   );
}
