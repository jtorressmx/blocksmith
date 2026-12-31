import { MAX_COORD, MIN_COORD } from '../../shared/map.ts';
import { cellIndex, type Overworld } from '../../shared/overworld.ts';
import type { Point } from '../../shared/types.ts';
import type { Neighbor } from '../game/states/neighbors.ts';
import type { State } from '../game/states/state.ts';

export class UserError extends Error {}

export const MAX_BLOCKS = 250_000;
export const MAX_VOLUME = 16_777_216;
export { MAX_COORD, MIN_COORD };

/** Protect authored boundaries and the unbreakable floor, including fractional entity positions.
 * @param world Project base, absent for ordinary plans.
 * @param x East coordinate.
 * @param y Block or feet elevation.
 * @param z South coordinate.
 * @returns Nothing. Rejects writes outside the playable area.
 */
export function checkMapCell(world: Overworld | undefined, x: number, y: number, z: number) {
   if (!world?.biomeMap) return;
   if (y < -63 || y > 319 || cellIndex(world, Math.floor(x), Math.floor(y), Math.floor(z)) < 0)
      throw new UserError(
         'La posición [' +
            [x, y, z].join(', ') +
            '] sale del mapa. Usa el interior del contorno entre Y −63 y 319.'
      );
}

/**
 * Scope sparse lookups to a block, treating neighbors outside the signed range as air.
 * @param world States indexed by packed coordinates.
 * @param x East coordinate of the origin.
 * @param y Height of the origin.
 * @param z South coordinate of the origin.
 * @param terrain Optional lookup receiving absolute east, height and south coordinates.
 * @returns A lookup accepting relative east, height and south offsets.
 */
export function neighbors(
   world: Map<number, State>,
   x: number,
   y: number,
   z: number,
   terrain?: (x: number, y: number, z: number) => State | undefined
): Neighbor {
   return (dx, dy, dz) => {
      const a = x + dx,
         b = y + dy,
         c = z + dz;
      if (
         a < MIN_COORD ||
         a > MAX_COORD ||
         b < MIN_COORD ||
         b > MAX_COORD ||
         c < MIN_COORD ||
         c > MAX_COORD
      )
         return;
      return world.get(position(a, b, c)) ?? terrain?.(a, b, c);
   };
}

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
