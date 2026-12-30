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
         const old = cached.area;
         const oldWidth = terrainWidth(cached.world);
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
            for (let k = 0; k < samples; k++)
               data.biomes[i * samples + k] = old.biomes[j * samples + k];
         }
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
