import { crop } from '../../shared/map.ts';
import type { Project } from '../../shared/types.ts';
import { installations } from '../game/index.ts';
import { insert } from './create.ts';
import type { Blueprint } from './geometry.ts';
import { Grid } from './grid.ts';
import { parseSchematic } from './import.ts';
import { UserError } from './limits.ts';
import { findZone, parseMap } from './map-schema.ts';
import { read } from './queries.ts';
import { resolveBuild } from './resolve.ts';
import { schematic } from './schematic.ts';
import { initial } from './write.ts';

export { undo } from './history.ts';
export { duplicate, remove, rename } from './library.ts';
export { UserError } from './limits.ts';
export { list, read } from './queries.ts';

/**
 * Require the selected Java client before creating or exchanging projects.
 * @param version Base release from the launcher.
 * @returns The exact world version for Litematica.
 */
export function dataVersion(version: string): number {
   const found = installations().find((entry) => entry.id === version);
   if (!found)
      throw new UserError(
         'Instala la versión seleccionada desde Minecraft Launcher y vuelve a intentarlo.'
      );
   return found.dataVersion;
}

/**
 * Create a project with optional initial block placements.
 * @param name Project display name.
 * @param version Installed Java release.
 * @param seed Optional initial palette, sparse coordinates, entities and map.
 * @returns The new project summary.
 */
export function create(
   name: string,
   version: string,
   seed: Blueprint = { palette: [], blocks: [] }
): Project {
   dataVersion(version);
   const build = resolveBuild(version, initial(version, seed));
   return insert(name, version, {
      ...build,
      entities: seed.entities,
      map: seed.map && parseMap(seed.map),
   });
}

/**
 * Preserve exact imported states independently of any placement rules.
 * @param name Display name selected by the user.
 * @param version Installed release matching the schematic's world version.
 * @param bytes Gzipped Litematica file.
 * @returns The persisted summary.
 */
export function importLitematic(name: string, version: string, bytes: Buffer): Project {
   const seed = parseSchematic(bytes, dataVersion(version));
   const build = new Grid(seed, version).compact();
   return insert(name, version, { ...build, inputs: build.palette, entities: seed.entities });
}

/**
 * Export the latest stored geometry for the project's installed client.
 * @param id Project identifier.
 * @param zone Optional zone ID to export with the original project coordinates.
 * @returns A .litematic download.
 */
export function litematic(id: string, zone?: string): Buffer {
   const build = read(id);
   const selection = zone === undefined ? build : crop(build, findZone(build.map, zone));
   return schematic(selection, dataVersion(build.version));
}
