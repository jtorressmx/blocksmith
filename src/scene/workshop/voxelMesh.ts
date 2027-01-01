import { Color, LinearSRGBColorSpace } from 'three';

import { surfacePaint } from '../../../shared/cuboids.ts';
import { corners, normals, sides } from '../../../shared/faces.ts';
import type { Grid, partition } from '../../../shared/model-parts.ts';
import { meshSurfaces } from '../rendering/geometry.ts';
import type { Shape } from '../rendering/palette.ts';
import type { Block } from '../space.ts';
import type { Surfaces } from '../rendering/visibility.ts';

export const whitePixel = { side: 1, rgba: new Uint8ClampedArray([255, 255, 255, 255]) };

/** Prepare one opaque cube with display-space colors and subtle directional shading.
 * @param hex Exact sRGB palette color for the top of the cube.
 * @returns Reusable outward quads in the same format as the construction renderer.
 */
function pigment(hex: string): Shape {
   const faces: Shape['faces'] = [];
   for (const side of sides) {
      const cull = normals[side];
      const axis = cull[0] ? 0 : cull[1] ? 1 : 2;
      const shade = cull[1] ? (cull[1] > 0 ? 1 : 0.62) : cull[0] ? 0.76 : 0.92;
      const color = new Color(hex).convertLinearToSRGB().multiplyScalar(shade);
      faces.push({
         corners: corners(side, [0, 0, 0], [1, 1, 1]),
         cull,
         side: 2 * axis + Number(cull[axis] > 0),
         tint: color.getHex(LinearSRGBColorSpace),
         uv: [0, 0, 0, 0, 0, 0, 0, 0],
         shade: 1,
         light: 0,
         smooth: false,
         flush: true,
         translucent: false,
      });
   }
   return { faces, opaque: true, collision: [], emission: 0, filter: 15 };
}

/** Compute one set of six shaded tints per palette entry for in-place color changes.
 * @param palette Effective appearance, after resolving overrides.
 * @returns Packed RGB indexed by six times the character code plus the face direction.
 */
export function faceTints(palette: Grid['palette']) {
   const tints = new Uint32Array(128 * 6);
   for (const [key, hex] of Object.entries(palette))
      for (const face of pigment(hex).faces) tints[key.charCodeAt(0) * 6 + face.side] = face.tint;
   return tints;
}

/** Batch visible faces by rigid owner, sampling textures separately on both sides of a joint.
 * @param frame Cell lookup, dimensions and resolved colors for a static appearance.
 * @param ownership Optional partition of the final volume into movable parts.
 * @returns Shared buffers for Three.js, thumbnail framing and the software renderer.
 */
export function voxelMeshes(frame: Grid, ownership?: ReturnType<typeof partition>) {
   const {
      at,
      palette,
      size: [width, height, depth],
   } = frame;
   const groups = new Map<string, Surfaces>();
   const sample = frame.cuboids && surfacePaint(frame.cuboids, frame.size);
   const shapes: Shape[] = [];
   for (const [key, hex] of Object.entries(palette)) shapes[key.charCodeAt(0)] = pigment(hex);
   for (let y = 0; y < height; y++)
      for (let z = 0; z < depth; z++)
         for (let x = 0; x < width; x++) {
            const key = at(x, y, z);
            if (!key) continue;
            const id = key.charCodeAt(0);
            const part = ownership?.owner(x, y, z) ?? '';
            let surfaces = groups.get(part);
            if (!surfaces) {
               surfaces = { shapes, owners: [], faces: [] };
               groups.set(part, surfaces);
            }
            let owner: Block | undefined;
            for (const [index, face] of shapes[id].faces.entries()) {
               const n = face.cull;
               if (
                  n &&
                  at(x + n[0], y + n[1], z + n[2]) &&
                  (!ownership || ownership.owner(x + n[0], y + n[1], z + n[2]) === part)
               )
                  continue;
               owner ??= [x, y, z, id];
               const color = sample?.(sides[index], x, y, z) || id;
               surfaces.owners.push(color === id ? owner : [x, y, z, color]);
               surfaces.faces.push(shapes[color].faces[index]);
            }
         }
   return [...groups].map(([id, surfaces]) => ({
      id,
      pigments: Uint16Array.from(
         surfaces.faces,
         (face, index) => surfaces.owners[index][3] * 6 + face.side
      ),
      ...meshSurfaces(surfaces),
   }));
}
