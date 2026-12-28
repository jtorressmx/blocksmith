import { Color, Vector3 } from 'three';

import type { Model, Point } from '../../shared/types.ts';
import type { Atlas } from './atlas.ts';
import { localBoxes, offsetType } from './offset.ts';

export type Quad = {
   corners: Point[];
   normal: Vector3;
   uv: number[];
   rgb: Color;
   cull?: Point;
   translucent: boolean;
};

export type Shape = {
   opaque: boolean;
   offset?: ReturnType<typeof offsetType>;
   collision: Model['collision'];
   faces: Quad[];
};

/**
 * Resolve atlas coordinates, linear colors and flat normals once per palette state.
 * @param models Version-specific geometry in local voxel coordinates.
 * @param atlas Packed texture locations and relative tile width.
 * @param states Canonical block states in the same order as the models.
 * @returns Reusable surface descriptions indexed by palette ID.
 */
export function bakePalette(models: Model[], atlas: Atlas, states: string[]) {
   const shapes: Shape[] = [];
   const edge = new Vector3();
   const origin = new Vector3();
   for (const [index, model] of models.entries()) {
      const faces: Quad[] = [];
      for (const face of model.faces) {
         const tile = atlas.tiles.get(face.texture);
         if (!tile) throw new Error('Falta una textura de bloque.');
         const [a, b, c] = face.vertices;
         origin.fromArray(a);
         edge.fromArray(c).sub(origin);
         const normal = new Vector3().fromArray(b).sub(origin).cross(edge).normalize();
         const uv: number[] = [];
         for (const [u, v] of face.uv) {
            uv.push(tile.x + u * atlas.scale, tile.y + v * atlas.scale);
         }
         faces.push({
            corners: face.vertices,
            normal,
            uv,
            rgb: new Color(face.tint ?? 0xffffff),
            cull: face.cull,
            translucent: tile.translucent,
         });
      }
      const offset = offsetType(states[index]);
      const collision = localBoxes(offset, model.collision);
      shapes.push({ opaque: model.opaque, offset, collision, faces });
   }
   return shapes;
}
