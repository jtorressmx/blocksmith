import type { Figure, Frame, Point } from './types.ts';

const angles: Record<Frame['facing'], [number, number]> = {
   south: [0, 0],
   west: [90, 0],
   north: [180, 0],
   east: [-90, 0],
   up: [0, -90],
   down: [0, 90],
};

/** Convert a mounted cell or a free-standing figure into a Java center and angles.
 * @param entity Frame with an outward normal or mob with a position at its feet.
 * @returns World coordinates and clockwise yaw and downward pitch in degrees.
 */
export function placement(entity: Figure) {
   if ('yaw' in entity) return { position: entity.position, yaw: entity.yaw, pitch: 0 };
   const [yaw, pitch] = angles[entity.facing];
   const [x, y, z] = entity.position;
   const inset = 7.5 / 16;
   const position: Point = [
      x + 0.5 + (Math.abs(yaw) === 90 ? Math.sign(yaw) * inset : 0),
      y + 0.5 + Math.sign(pitch) * inset,
      z + 0.5 + (pitch ? 0 : yaw === 180 ? inset : yaw === 0 ? -inset : 0),
   ];
   return { position, yaw, pitch };
}
