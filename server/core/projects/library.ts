import type { ChunkPosition } from '../../../shared/overworld.ts';
import type { Project } from '../../../shared/types.ts';
import { chunkIndices, completeArea, readArea, setSelection } from '../../world/area.ts';
import { descriptions, resolveSave, savedWorlds } from '../../world/saves.ts';
import { packTerrain, readTerrain, terrainBytes } from '../../world/storage.ts';
import { insert, projectName } from './create.ts';
import { database, transaction } from './database.ts';
import { advance } from './history.ts';
import { UserError } from '../limits.ts';
import { project, stored } from './queries.ts';

/** Add saved columns inside the existing footprint without replacing terrain, edits or history.
 * @param id Project with a partial Overworld selection.
 * @param revision Observed project revision, checked again when publishing the terrain.
 * @param signal Optional cancellation during the read.
 * @param chunks Restrict the added columns to these absolute coordinates. Omit for all gaps.
 * @param save Optional exact label for a re-opened archive or renamed save.
 * @returns Updated project metadata, or the current revision if no new columns are saved.
 */
export async function loadSavedChunks(
   id: string,
   revision: number,
   signal?: AbortSignal,
   chunks?: ChunkPosition[],
   save?: string
): Promise<Project> {
   const current = project(id);
   if (current.revision !== revision)
      throw new UserError('El proyecto cambió. Vuelve a consultarlo antes de editar.');
   const { world, version } = current;
   if (!world?.save || !world.chunks)
      throw new UserError('Este proyecto no tiene chunks pendientes de una partida.');
   const included = chunkIndices(world, world.chunks);
   const wanted = chunkIndices(world, chunks);
   for (const i of included) wanted.delete(i);
   if (!wanted.size) return current;

   const base = readTerrain(id);
   if (base.sourceSeed === undefined || !base.biomes)
      throw new UserError('Faltan datos para verificar la partida original.');
   let label = save ?? world.save;
   if (!save && !savedWorlds(version).includes(label)) {
      const matches = descriptions(version).filter(
         (info) => info.name === world.save && info.seed === base.sourceSeed
      );
      if (matches.length !== 1)
         throw new UserError('No se pudo identificar la partida original. Vuelve a abrirla.');
      label = matches[0].save;
   }
   const source = resolveSave(version, label);
   if (source.info.seed !== base.sourceSeed)
      throw new UserError('La semilla de la partida no coincide con la del proyecto.');
   const disk = await readArea(source, world, signal, wanted);
   for (const i of disk.missing) wanted.delete(i);
   if (!wanted.size) return project(id);
   const area = completeArea(
      {
         cells: Buffer.from(base.cells.buffer, base.cells.byteOffset, base.cells.byteLength),
         states: base.states,
         placements: current.edition === 'bedrock' ? base.palette : undefined,
         biomes: base.biomes,
         missing: [...wanted],
      },
      disk,
      world
   );
   for (const i of wanted) included.add(i);
   setSelection(world, included);
   const data = packTerrain(
      version,
      area.cells,
      area.states,
      area.placements,
      area.biomes,
      base.sourceSeed,
      base.border,
      base.flat
   );
   signal?.throwIfAborted();
   return transaction(() => {
      advance(id, revision);
      database
         .prepare('UPDATE overworlds SET settings=?,data=? WHERE id=?')
         .run(JSON.stringify(world), data, id);
      return project(id);
   });
}

/**
 * Rename a project and signal a revision change to other clients.
 * @param id Existing project identifier.
 * @param name New display name.
 * @returns Refreshed project metadata.
 */
export function rename(id: string, name: string): Project {
   const clean = projectName(name);
   return transaction(() => {
      database
         .prepare('UPDATE projects SET name=?,updated=?,revision=revision+1 WHERE id=?')
         .run(clean, Date.now(), id);
      return project(id);
   });
}

/**
 * Fork the active build with its resolved map authorship and independent history.
 * @param id Existing project identifier.
 * @returns A new project with its own revision sequence.
 */
export function duplicate(id: string): Project {
   const original = stored(id);
   const name =
      'Copia de ' +
      original.name
         .slice(0, 71)
         .replace(/[\uD800-\uDBFF]$/, '')
         .trimEnd();
   return insert(
      name,
      original.version,
      original,
      original.world ? { world: original.world, data: terrainBytes(id) } : undefined
   );
}

/**
 * Explicitly release any protected terrain and delete its project and snapshots atomically.
 * @param id Identifier explicitly selected by the user.
 * @returns Nothing.
 */
export function remove(id: string): void {
   transaction(() => {
      database.prepare('DELETE FROM overworlds WHERE id=?').run(id);
      if (!database.prepare('DELETE FROM projects WHERE id=?').run(id).changes) {
         throw new UserError('El proyecto no existe.');
      }
   });
}

/** Discard a stopped workspace only if its observed revision has neither blocks nor terrain.
 * @param id Project selected by the caller.
 * @param revision Revision at which the caller stopped work.
 * @returns Whether the project and its history were removed.
 */
export function discardEmpty(id: string, revision: number): boolean {
   return Boolean(
      database
         .prepare(
            `DELETE FROM projects WHERE id=? AND revision=?
               AND NOT EXISTS (SELECT 1 FROM overworlds WHERE id=projects.id)
               AND (SELECT count FROM snapshots WHERE id=projects.id ORDER BY sequence DESC LIMIT 1)=0`
         )
         .run(id, revision).changes
   );
}
