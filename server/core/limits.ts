import type { Point } from '../../shared/types.ts';

export class UserError extends Error {}

export const MAX_BLOCKS = 250_000;
export const MAX_VOLUME = 16_777_216;
export const MIN_COORD = -32_768;
export const MAX_COORD = 32_767;

/**
 * Validate and count all cells in an axis-aligned schematic.
 * @param size Positive X, Y and Z lengths.
 * @returns The bounded volume, including air.
 */
export function volume(size: Point): number {
   const [x, y, z] = size;
   const total = x * y * z;
   if (x < 1 || y < 1 || z < 1 || total > MAX_VOLUME) {
      throw new UserError('El volumen debe contener entre 1 y 16 777 216 posiciones.');
   }
   return total;
}

/**
 * Combine three signed 16-bit coordinates without allocating a string.
 * @param x Eastward position.
 * @param y Height.
 * @param z Southward position.
 * @returns A unique exactly representable 48-bit integer.
 */
export function position(x: number, y: number, z: number): number {
   if (
      !Number.isInteger(x) ||
      x < MIN_COORD ||
      x > MAX_COORD ||
      !Number.isInteger(y) ||
      y < MIN_COORD ||
      y > MAX_COORD ||
      !Number.isInteger(z) ||
      z < MIN_COORD ||
      z > MAX_COORD
   ) {
      throw new UserError('Cada coordenada debe ser un entero entre −32768 y 32767.');
   }
   return (y * 65536 + z) * 65536 + x;
}
