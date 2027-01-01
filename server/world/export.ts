import { zipSync } from 'fflate';

import { exportName } from '../../shared/filename.ts';
import { worldFormat, type WorldType, worldVersion } from '../../shared/overworld.ts';
import { schedule } from '../../shared/work.ts';
import { read, UserError } from '../core/index.ts';
import { project } from '../core/projects/queries.ts';
import { terrainScene, worldIcon } from '../core/inspection/render.ts';
import { installation } from '../game/resources/installations.ts';
import { anvil } from './anvil.ts';
import type { Landscape } from './landscape.ts';
import { mcworld } from './mcworld.ts';
import { plan } from './plan.ts';
import { terrainData } from './storage.ts';

/** Package only the reviewed project, never a local save directory or a player's data.
 * @param id Saved project identifier.
 * @param revision Required revision of the complete project, including its entities.
 * @param signal Cancellation from HTTP or MCP.
 * @param type Optional terrain selection for the exported world.
 * @param landscape Optional palette-indexed background for a Bedrock void export.
 * @returns A playable native archive with a generated preview and placement information.
 */
export async function exportWorld(
   id: string,
   revision: number,
   signal: AbortSignal,
   type?: WorldType,
   landscape?: Landscape
) {
   const build = read(id);
   if (build.revision !== revision)
      throw new UserError('La construcción cambió. Revisa la nueva versión antes de exportar.');
   const client = installation(build.version);
   const format = worldFormat(build.version);
   if (!format)
      throw new UserError(
         'La exportación de mundos admite Java 1.18 a 1.21.8 y ' +
            worldVersion +
            '. Para esta versión puedes exportar un .litematic.'
      );
   const layout = plan(build, type, landscape);
   signal.throwIfAborted();
   const icon = worldIcon(build.count ? build : terrainScene(build, terrainData(build)));
   const files: Record<string, Uint8Array> = {};
   if (client.edition === 'java') {
      const save = await schedule(anvil(layout, client.dataVersion), signal);
      const folder = (exportName(build.name) || 'Blocksmith') + '-' + id.slice(0, 8);
      files[folder + '/icon.png'] = icon;
      for (const [path, data] of Object.entries(save)) files[folder + '/' + path] = data;
   } else {
      files['world_icon.jpeg'] = icon;
      Object.assign(files, await schedule(mcworld(layout), signal));
   }
   signal.throwIfAborted();
   if (project(id).revision !== revision)
      throw new UserError(
         'El proyecto cambió durante la exportación. Revisa la nueva versión y vuelve a intentarlo.'
      );
   const bytes = Buffer.from(zipSync(files, { level: 3 }));
   return {
      bytes,
      format,
      edition: client.edition,
      release: build.release,
      type: layout.type,
      spawn: layout.spawn,
      offsetY: layout.shift,
      ...(build.world?.biomeMap && {
         biome: build.world.biomeMap.biome,
         mode: 'adventure',
         boundary: { block: 'minecraft:barrier', minY: -64, maxY: 319, outside: 'void' },
      }),
   };
}
