import { type Layers, worldLayers } from '../../shared/layers.ts';
import { crop } from '../../shared/map.ts';
import type { Overworld } from '../../shared/overworld.ts';
import type { Project } from '../../shared/types.ts';
import { installation } from '../game/resources/installations.ts';
import { insert } from './projects/create.ts';
import type { Blueprint } from './geometry.ts';
import { Grid } from './grid.ts';
import { parseSchematic } from './schematics/import.ts';
import { UserError } from './limits.ts';
import { findZone, mapHeightWarnings, parseMap } from './editing/map-schema.ts';
import { agentPlaceIds } from './editing/maps.ts';
import { read } from './projects/queries.ts';
import { resolveBuild } from './editing/resolve.ts';
import { schematic } from './schematics/schematic.ts';
import { structure } from './schematics/structure.ts';
import { parseStructure } from './schematics/structure-import.ts';
import { initial } from './projects/write.ts';

export { undo } from './projects/history.ts';
export { duplicate, remove, rename } from './projects/library.ts';
export { UserError } from './limits.ts';
export { list, read } from './projects/queries.ts';

/**
 * Restrict Litematica exchange to Java projects.
 * @param version Selected installation key.
 * @returns The exact world version for Litematica.
 */
function dataVersion(version: string): number {
   const found = installation(version);
   if (found.edition !== 'java')
      throw new UserError('Litematica requiere Minecraft Java. Usa .mcstructure para Bedrock.');
   return found.dataVersion;
}

/**
 * Create a project in the selected release's Overworld.
 * @param name Project display name.
 * @param version Selected edition and release key.
 * @param seed Optional initial palette, sparse coordinates, entities and map.
 * @param author Trusted creator of places in the initial map.
 * @param terrain Optional generated terrain and compressed cells.
 * @returns The new project summary with inclusive world layers and any incompatible map heights.
 */
export function create(
   name: string,
   version: string,
   seed: Omit<Blueprint, 'map' | 'agentPlaces'> & { map?: unknown } = { palette: [], blocks: [] },
   author: 'app' | 'mcp' = 'app',
   terrain?: { world: Overworld; data: Uint8Array }
): Project & { layers: Layers; heightWarnings?: ReturnType<typeof mapHeightWarnings> } {
   const layers = worldLayers(installation(version));
   const { map: file, ...structure } = seed;
   const map = file === undefined ? undefined : parseMap(file);
   const build = resolveBuild(version, initial(version, { ...structure, layers }));
   const project = insert(
      name,
      version,
      {
         ...build,
         layers,
         entities: seed.entities,
         map,
         agentPlaces: map && agentPlaceIds(map, author),
      },
      terrain
   );
   return { ...project, layers, heightWarnings: map && mapHeightWarnings(map, layers) };
}

/**
 * Preserve exact imported states and any Blocksmith world reference.
 * @param name Display name selected by the user.
 * @param version Installed release matching the schematic's world version.
 * @param bytes Gzipped Litematica file.
 * @returns The persisted summary.
 */
export function importLitematic(name: string, version: string, bytes: Buffer): Project {
   const seed = parseSchematic(bytes, dataVersion(version));
   const build = new Grid(seed, version).compact();
   return insert(name, version, {
      ...build,
      inputs: build.palette,
      layers: seed.layers,
      entities: seed.entities,
   });
}

/** Read only the reviewed model snapshot, without composing the terrain layer.
 * @param id Project identifier.
 * @param revision Accepted revision, mandatory for terrain projects.
 * @returns Saved build if the review still matches.
 */
function reviewed(id: string, revision?: number) {
   const build = read(id);
   if (revision === undefined && build.world)
      throw new UserError('Indica la revisión del modelo que aprobó el jugador.');
   if (revision !== undefined && build.revision !== revision)
      throw new UserError('La construcción cambió. Revisa la nueva versión antes de exportar.');
   return build;
}

/**
 * Export the latest stored geometry for the project's installed client.
 * @param id Project identifier.
 * @param zone Optional zone ID to export with the original project coordinates.
 * @param revision Accepted revision, required for terrain projects.
 * @returns A .litematic download.
 */
export function litematic(id: string, zone?: string, revision?: number): Buffer {
   const build = reviewed(id, revision);
   const selection = zone === undefined ? build : crop(build, findZone(build.map, zone));
   return schematic(selection, dataVersion(build.version));
}

/** Import a Bedrock structure, inferring only properties absent from the file.
 * @param name New project name.
 * @param version Bedrock target key.
 * @param bytes Uploaded structure data.
 * @returns The persisted, validated project summary.
 */
export function importStructure(name: string, version: string, bytes: Buffer): Project {
   const seed = parseStructure(version, bytes);
   const build = new Grid(seed, version).compact(true);
   return insert(name, version, {
      ...resolveBuild(version, build),
      layers: seed.layers,
      entities: seed.entities,
   });
}

/** Export the current Bedrock geometry with an optional zone boundary.
 * @param id Project UUID.
 * @param zone Saved zone ID or undefined for the complete project.
 * @param revision Accepted revision, required for terrain projects.
 * @returns Bedrock .mcstructure bytes.
 */
export function mcstructure(id: string, zone?: string, revision?: number): Buffer {
   const build = reviewed(id, revision);
   return structure(zone === undefined ? build : crop(build, findZone(build.map, zone)));
}
