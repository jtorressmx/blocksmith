import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { dataDir } from './database.ts';
import { litematic, UserError } from './index.ts';
import { addition, id, reply } from './protocol.ts';

/**
 * Register export to a new file in the application's managed output folder.
 * @param server Host for a handler receiving only the project id.
 * @returns Nothing.
 */
export function registerExport(server: McpServer): void {
   server.registerTool(
      'export_litematic',
      {
         description:
            'Write a new .litematic file to the local application exports folder and return its absolute path. World projects anchor layers.seaLevel at the placement origin automatically. Local plans keep their original offsets. Existing files and game worlds are untouched.',
         annotations: addition,
         inputSchema: { id },
      },
      ({ id }) =>
         reply(() => {
            if (dataDir === ':memory:')
               throw new UserError('La biblioteca temporal no admite exportaciones a disco.');
            const bytes = litematic(id);
            const directory = join(dataDir, 'exports');
            const path = join(directory, id + '-' + randomUUID() + '.litematic');
            mkdirSync(directory, { recursive: true });
            writeFileSync(path, bytes, { flag: 'wx' });
            return { id, path, bytes: bytes.length };
         })
   );
}
