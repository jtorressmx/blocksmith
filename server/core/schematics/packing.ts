import type { Build } from '../../../shared/types.ts';
import { bounds } from '../geometry.ts';
import { volume } from '../limits.ts';

/**
 * Determine the bit width of an on-disk block index.
 * @param entries Palette size including air.
 * @returns Two or more bits per cell.
 */
export function bitWidth(entries: number): number {
   return Math.max(2, Math.ceil(Math.log2(entries)));
}

/**
 * Pack cells in YZX order using continuous, low-bit-first Litematica longs.
 * @param build Compact zero-based palette of non-air blocks and sparse placements.
 * @returns The region origin, positive dimensions and packed indices with air at zero.
 */
export function pack(build: Pick<Build, 'blocks' | 'palette'>) {
   const { min, size } = bounds(build.blocks);
   const width = bitWidth(build.palette.length + 1);
   const words = new BigUint64Array(Math.ceil((volume(size) * width) / 64));
   const [left, base, north] = min;
   for (const [x, y, z, index] of build.blocks) {
      const bit = (((y - base) * size[2] + (z - north)) * size[0] + x - left) * width;
      const slot = bit >>> 6;
      const shift = bit & 63;
      const value = BigInt(index + 1);
      words[slot] |= value << BigInt(shift);
      if (shift + width > 64) words[slot + 1] |= value >> BigInt(64 - shift);
   }
   return { min, size, words };
}
