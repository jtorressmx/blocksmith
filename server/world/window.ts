import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { type Overworld, terrainWidth, voidAir } from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import type { Area } from './area.ts';
import type { Save } from './saves.ts';

type Window = { world: Overworld; area: Area; revision: string; root: string };
let last: Window | undefined;
let expiry: NodeJS.Timeout | undefined;

/** Check the live files backing the previous window before reusing any saved blocks.
 * @param source Verified save directory and edition.
 * @param world Aligned window whose files must still match.
 * @returns Revision covering metadata, Anvil regions or the active LevelDB files.
 */
async function revision(source: Save, world: Overworld) {
   const paths = [join(source.root, 'level.dat'), source.directory];
   if (source.info.edition === 'bedrock') {
      for (const name of (await readdir(source.directory)).sort()) {
         if (/^(?:CURRENT|MANIFEST-\d+|\d+\.log)$/.test(name))
            paths.push(join(source.directory, name));
      }
   } else {
      const end = terrainWidth(world) - 1;
      for (let z = world.z >> 9; z <= (world.z + end) >> 9; z++)
         for (let x = world.x >> 9; x <= (world.x + end) >> 9; x++)
            paths.push(join(source.directory, 'r.' + x + '.' + z + '.mca'));
   }
   const stamps = await Promise.all(
      paths.map(async (path) => {
         const stat = await lstat(path, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') throw error;
         });
         return stat ? [path, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') : path;
      })
   );
   return stamps.join('|');
}

/** Identify the overlapping chunks and remove only those from the upcoming disk request.
 * @param source Current save, with a private root per uploaded archive.
 * @param world Destination window for the preview or project.
 * @param requested Selected row-major indices. Mutated to retain only uncached chunks.
 * @param preview Whether this read should replace the last preview.
 * @returns An asynchronous merger receiving the new disk data and returning a fresh window.
 */
export async function reuseWindow(
   source: Save,
   world: Overworld,
   requested: Set<number>,
   preview: boolean
) {
   const previous = last?.root === source.root ? last : undefined;
   const stamp = preview ? await revision(source, world) : undefined;
   const prior = previous && (await revision(source, previous.world));
   const cached = previous && prior === previous.revision ? previous : undefined;
   const overlap = new Map<number, number>();
   const width = terrainWidth(world),
      side = width / 16;
   if (cached) {
      const oldSide = terrainWidth(cached.world) / 16;
      for (const i of requested) {
         const x = (world.x - cached.world.x) / 16 + (i % side);
         const z = (world.z - cached.world.z) / 16 + Math.floor(i / side);
         if (x < 0 || x >= oldSide || z < 0 || z >= oldSide) continue;
         overlap.set(i, z * oldSide + x);
         requested.delete(i);
      }
   }
   return async (data: Area) => {
      if (cached && overlap.size) {
         copyColumns(data, world, cached.area, cached.world, overlap);
         data.missing.sort((a, b) => a - b);
      }
      if (
         (stamp && stamp !== (await revision(source, world))) ||
         (!stamp &&
            cached &&
            overlap.size &&
            cached.revision !== (await revision(source, cached.world)))
      )
         throw new UserError('La partida cambió durante la lectura. Vuelve a elegir la zona.');
      if (stamp) {
         last = { world, area: data, root: source.root, revision: stamp };
         clearTimeout(expiry);
         expiry = setTimeout(() => {
            last = undefined;
         }, 60000).unref();
      }
      return data;
   };
}

/** Remap only the requested columns, keeping exact air states, native palettes and biomes.
 * @param data Destination containing any fresh disk reads.
 * @param world Destination layout.
 * @param old Source with a separate palette.
 * @param origin Layout of the source.
 * @param overlap Map of destination indices to source indices.
 * @returns Nothing. Mutates the destination only.
 */
function copyColumns(
   data: Area,
   world: Overworld,
   old: Area,
   origin: Overworld,
   overlap: Map<number, number>
) {
   const width = terrainWidth(world),
      side = width / 16;
   const oldWidth = terrainWidth(origin);
   const ids = new Map(data.states.map((state, i) => [state, i + 1]));
   const palette = new Uint16Array(old.states.length + 1);
   const missing = new Set(old.missing);
   const samples = data.placements ? 1 : 24;
   for (const [i, j] of overlap) {
      if (missing.has(j)) {
         data.missing.push(i);
         continue;
      }
      const start = 16 * ((i % side) + Math.floor(i / side) * width);
      const from = 16 * ((j % (oldWidth / 16)) + Math.floor(j / (oldWidth / 16)) * oldWidth);
      for (let y = 0; y < 384; y++) {
         for (let z = 0; z < 16; z++) {
            const row = from + (y * oldWidth + z) * oldWidth;
            const dst = start + (y * width + z) * width;
            for (let x = 0; x < 16; x++) {
               const id = old.cells.readUInt16LE((row + x) * 2);
               if (!id) continue;
               if (id < voidAir && !palette[id]) {
                  const state = old.states[id - 1];
                  let target = ids.get(state);
                  if (!target) {
                     target = data.states.push(state);
                     if (target >= voidAir) throw new RangeError();
                     data.placements?.push(old.placements?.[id - 1] ?? state);
                     ids.set(state, target);
                  }
                  palette[id] = target;
               }
               data.cells.writeUInt16LE(id >= voidAir ? id : palette[id], (dst + x) * 2);
            }
         }
      }
      for (let k = 0; k < samples; k++) data.biomes[i * samples + k] = old.biomes[j * samples + k];
   }
}

let prepared: { key: string; world: Overworld; area: Area; indices: Set<number> } | undefined;

/** Identify the vanilla or flat generator without using the player's world name.
 * @param source Current versioned Overworld metadata.
 * @returns Identity for the fixed generator in this process.
 */
function generatorKey(source: Save) {
   return JSON.stringify([source.info.edition, source.info.seed, source.flat]);
}

/** Keep one bounded generated area in memory, exposing only engine-written columns.
 * @param source Save whose generator produced the terrain.
 * @param world Origin and side of this completed selection.
 * @param area Read-only merged snapshot.
 * @param indices Generated chunks only. Never contains saved player columns.
 * @returns Nothing.
 */
export function retainGenerated(source: Save, world: Overworld, area: Area, indices: Set<number>) {
   prepared = { key: generatorKey(source), world, area, indices };
}

/** Fill only gaps that overlap the last generation, always preferring saved data.
 * @param source Current generator identity.
 * @param world Destination layout.
 * @param disk Native reads and missing indices for the destination.
 * @returns A completed or partial area and the reused indices, without changing the disk cache.
 */
export function reuseGenerated(source: Save, world: Overworld, disk: Area) {
   const entry = prepared;
   const used = new Map<number, number>();
   if (!entry || entry.key !== generatorKey(source) || !source.info.canGenerate)
      return { area: disk, used };
   const side = terrainWidth(world) / 16,
      oldSide = terrainWidth(entry.world) / 16;
   for (const index of disk.missing) {
      const x = (world.x - entry.world.x) / 16 + (index % side);
      const z = (world.z - entry.world.z) / 16 + Math.floor(index / side);
      const old = z * oldSide + x;
      if (x >= 0 && x < oldSide && z >= 0 && z < oldSide && entry.indices.has(old))
         used.set(index, old);
   }
   if (!used.size) return { area: disk, used };
   const area: Area = {
      cells: Buffer.from(disk.cells),
      states: disk.states.slice(),
      placements: disk.placements?.slice(),
      biomes: disk.biomes.slice(),
      missing: disk.missing.filter((i) => !used.has(i)),
      border:
         side === oldSide && world.x === entry.world.x && world.z === entry.world.z
            ? entry.area.border
            : undefined,
   };
   copyColumns(area, world, entry.area, entry.world, used);
   return { area, used };
}
