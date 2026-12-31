import type { box } from '../../../shared/map.ts';

export const profiles = [
   'arch_x',
   'arch_z',
   'arch_fill_x',
   'arch_fill_z',
   'gable_x',
   'gable_z',
   'gable_fill_x',
   'gable_fill_z',
   'dome',
] as const;

export const profileGuide =
   ' Arch and gable trace connected roofs from low eaves to high crown or ridge. _x spans X and extrudes along Z, _z spans Z and extrudes along X. Use one slice for an arch, several for a barrel vault. The _fill_ variants include the area beneath, e.g. carve a wall with arch_fill_x and air, then add arch_x at the same corners. Dome is a hollow upper ellipsoid matching a ring below.';

/**
 * Measure squared distance along one normalized axis, centering even spans on both middle cells.
 * @param delta Twice the distance in blocks from the geometric center.
 * @param diameter Inclusive axis length in blocks.
 * @returns The axis contribution to the ellipse or ellipsoid equation.
 */
export function distance(delta: number, diameter: number): number {
   const center = diameter % 2 === 0 ? 1 : 0;
   return (delta * delta - center) / (diameter * diameter - center);
}

/**
 * Trace a roof with face-connected steps, optionally including the infill under its profile.
 * @param mode Shape and span axis in the local frame.
 * @param area Inclusive bounds before translation or rotation.
 * @param x Local eastward position.
 * @param y Local height.
 * @param z Local southward position.
 * @returns Whether this cell belongs to the selected roof or solid section.
 */
export function profile(
   mode: (typeof profiles)[number],
   area: ReturnType<typeof box>,
   x: number,
   y: number,
   z: number
): boolean {
   const { x0, x1, y0, y1, z0, z1 } = area;
   const alongZ = mode.endsWith('_z');
   const width = alongZ ? z1 - z0 + 1 : x1 - x0 + 1;
   const delta = Math.abs(alongZ ? 2 * z - z0 - z1 : 2 * x - x0 - x1);
   const filled = mode.includes('_fill_');
   const rise = y1 - y0;
   const height = y - y0;
   if (mode.startsWith('gable')) {
      const run = Math.floor((width - 1) / 2);
      if (!run) return true;
      const inset = (width - 1 - delta) / 2;
      const top = Math.round((inset * rise) / run);
      return height <= top && (filled || height >= Math.round(((inset - 1) * rise) / run));
   }

   const diameter = 2 * rise + 1;
   const depth = z1 - z0 + 1;
   const dz = Math.abs(2 * z - z0 - z1);
   const radius = distance(delta, width) + (mode === 'dome' ? distance(dz, depth) : 0);
   if (radius + distance(2 * height, diameter) > 1) return false;
   if (filled || y === y1) return true;
   const outside = distance(delta + 2, width) + (mode === 'dome' ? distance(dz + 2, depth) : 0);
   return outside + distance(2 * (height + 1), diameter) > 1;
}
