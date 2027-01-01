import type { Point } from '../../../shared/types.ts';
import type { Blueprint } from '../geometry.ts';
import { MAX_BLOCKS, UserError, volume } from '../limits.ts';
import { bitWidth } from './packing.ts';

/**
 * Recover one index from a continuous bit stream of big-endian longs.
 * @param bytes BlockStates payload.
 * @param bit Starting bit within the logical low-first stream.
 * @param width Palette bit width, below 32 bits.
 * @returns The unsigned index.
 */
function indexAt(bytes: Buffer, bit: number, width: number): number {
   const word = bit >>> 5;
   const shift = bit & 31;
   let value = bytes.readUInt32BE((word ^ 1) * 4) >>> shift;
   if (shift + width > 32) value |= bytes.readUInt32BE(((word + 1) ^ 1) * 4) << (32 - shift);
   return value & ((1 << width) - 1);
}

/**
 * Append a region in storage order, preserving reversed selection corners.
 * @param result Accumulated sparse blocks and palette.
 * @param position Signed position of the selection's first corner.
 * @param size Signed inclusive dimensions.
 * @param palette Canonical state names in file order, including air.
 * @param bytes Contiguous array of NBT longs.
 * @returns Nothing.
 */
export function unpack(
   result: Blueprint,
   position: Point,
   size: Point,
   palette: string[],
   bytes: Buffer
): void {
   const [dx, dy, dz] = size;
   const sx = Math.abs(dx);
   const sy = Math.abs(dy);
   const sz = Math.abs(dz);
   const [left, base, north] = position;
   const x0 = left + Math.min(dx + 1, 0);
   const y0 = base + Math.min(dy + 1, 0);
   const z0 = north + Math.min(dz + 1, 0);
   const width = bitWidth(palette.length);
   const total = volume([sx, sy, sz]);
   if (bytes.length !== Math.ceil((total * width) / 64) * 8)
      throw new UserError('La región contiene datos de bloques incompletos.');
   const offset = result.palette.length;
   for (const state of palette) result.palette.push(state);
   let bit = 0;
   for (let y = y0; y < y0 + sy; y++) {
      for (let z = z0; z < z0 + sz; z++) {
         for (let x = x0; x < x0 + sx; x++, bit += width) {
            const index = indexAt(bytes, bit, width);
            const state = palette[index];
            if (!state) throw new UserError('La región referencia un bloque ausente de la paleta.');
            if (
               state === 'minecraft:air' ||
               state === 'minecraft:cave_air' ||
               state === 'minecraft:void_air'
            )
               continue;
            if (result.blocks.length >= MAX_BLOCKS)
               throw new UserError('El archivo supera los 250 000 bloques.');
            result.blocks.push([x, y, z, offset + index]);
         }
      }
   }
}
