export const mapRadius = 8;
export const mapLimit = mapRadius * 16 - 1;
export const biomeTypes = [
   'snowy_plains',
   'ice_spikes',
   'frozen_peaks',
   'snowy_taiga',
   'plains',
   'forest',
   'taiga',
   'birch_forest',
   'jungle',
   'meadow',
   'savanna',
   'swamp',
   'desert',
   'badlands',
   'stony_peaks',
   'mushroom_fields',
] as const;
export type Biome = (typeof biomeTypes)[number];
export type XZ = [number, number];
export type BiomeMap = {
   biome: Biome;
   outline: XZ[];
   columns: number;
   spawnY: number;
};

const masks = new WeakMap<XZ[], Uint8Array>();
export const playable = 1;
export const perimeter = 2;

/** Rasterize block centers inside a simple polygon, reserving an exterior ring including corners.
 * @param outline Immutable XZ vertices on grid lines, bounded by mapLimit.
 * @param width Even side of the centered storage square including a one-block margin.
 * @returns Shared row-major mask with zero outside, playable cells and perimeter cells.
 */
export function biomeMask(outline: XZ[], width: number) {
   const known = masks.get(outline);
   if (known?.length === width * width) return known;
   const mask = new Uint8Array(width * width);
   const half = width / 2;
   for (let row = 0; row < width; row++) {
      const z = row - half + 0.5;
      const edges: number[] = [];
      for (let i = 0; i < outline.length; i++) {
         const [x0, z0] = outline[i],
            [x1, z1] = outline[(i + 1) % outline.length];
         if (z0 > z !== z1 > z)
            edges.push(Math.ceil(x0 + ((z - z0) * (x1 - x0)) / (z1 - z0) - 0.5) + half);
      }
      edges.sort((a, b) => a - b);
      for (let i = 0; i < edges.length; i += 2)
         mask.fill(playable, row * width + edges[i], row * width + edges[i + 1]);
   }
   for (let i = 0; i < mask.length; i++) {
      if (mask[i] !== playable) continue;
      for (let offset = i - width; offset <= i + width; offset += width)
         for (let j = offset - 1; j <= offset + 1; j++) mask[j] ||= perimeter;
   }
   masks.set(outline, mask);
   return mask;
}
