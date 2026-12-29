import { quantity } from '../../shared/materials.ts';
import type { Build, Zone } from '../../shared/types.ts';

export type Level = { cells: Map<number, number>; counts: Map<string, number> };

/** Compact a signed pair of validated block coordinates.
 * @param x Easting within the project.
 * @param z Southing within the project.
 * @returns Collision-free horizontal cell key.
 */
export function address(x: number, z: number) {
   return z * 65536 + x;
}

/** Recover signed world coordinates from a packed layer cell.
 * @param key Address returned by the layer index.
 * @returns The horizontal position of that cell.
 */
export function position(key: number) {
   const x = (key << 16) >> 16;
   return { x, z: (key - x) / 65536 };
}

/** Group occupied levels and required items, keeping generated parts available as filters.
 * @param build Non-empty project snapshot.
 * @returns Ascending occupied heights, horizontal bounds and each layer's palette references.
 */
export function sections(build: Build) {
   const levels = new Map<number, Level>();
   let left = Infinity,
      top = Infinity;
   const names = build.palette.map((state) => state.split('[')[0]);
   const items = build.palette.map(quantity);
   for (const [x, y, z, index] of build.blocks) {
      left = Math.min(left, x);
      top = Math.min(top, z);
      let level = levels.get(y);
      if (!level) {
         level = { cells: new Map(), counts: new Map() };
         levels.set(y, level);
      }
      level.cells.set(address(x, z), index);
      const name = names[index];
      level.counts.set(name, (level.counts.get(name) ?? 0) + items[index]);
   }
   const heights = Array.from(levels.keys()).sort((a, b) => a - b);
   return { levels, heights, left, top, names, width: build.size[0], depth: build.size[2] };
}

/** Keep zone progress through unrelated edits and invalidate it on local block changes.
 * @param build Current selection with its compact palette.
 * @param zone Active zone, omitted for the original whole-project guide.
 * @returns The original guide revision or a checksum of the selected bounds and occupied states.
 */
export function guideVersion(build: Build, zone?: Zone) {
   if (!zone) return build.guideRevision ?? build.snapshot;
   let value = 0;
   for (const state of build.palette) {
      for (const char of state) value = Math.imul(value, 31) + char.charCodeAt(0);
   }
   for (const block of build.blocks) for (const n of block) value = Math.imul(value ^ n, 16777619);
   return [...zone.from, ...zone.to, value].join(',');
}

/** Restore only valid completion markers for the active snapshot.
 * @param key Versioned project storage key.
 * @param levels Existing heights.
 * @param revision Current project revision or zone content checksum.
 * @returns Checked heights, empty if preferences are unavailable.
 */
export function progress(key: string, levels: Map<number, Level>, revision: number | string) {
   const active = new Set<number>();
   try {
      const stored: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (
         stored &&
         typeof stored === 'object' &&
         'revision' in stored &&
         stored.revision === revision &&
         'heights' in stored &&
         Array.isArray(stored.heights)
      )
         for (const height of stored.heights)
            if (typeof height === 'number' && levels.has(height)) active.add(height);
   } catch {
      return active;
   }
   return active;
}
