import { Vector3 } from 'three';

import type { Model, Point } from '../../shared/types.ts';
import type { Atlas } from './atlas.ts';

export type Quad = {
   corners: Point[];
   uv: number[];
   tint: number;
   shade: number;
   smooth: boolean;
   light: number;
   side: number;
   flush: boolean;
   cull?: Point;
   translucent: boolean;
};

export type Shape = Omit<Model, 'faces'> & {
   faces: Quad[];
};

/** Identify the light sampling plane independently of the culling direction.
 * @param normal Unit vector pointing out of the quad.
 * @returns Side in west, east, down, up, north, south order, or -1 for tilted faces.
 */
function sideOf(normal: Vector3) {
   for (let axis = 0; axis < 3; axis++) {
      const value = normal.getComponent(axis);
      if (Math.abs(value) >= 0.99999) return 2 * axis + Number(value > 0);
   }
   return -1;
}

/**
 * Resolve atlas coordinates, sampling planes and display-space tints once per palette state.
 * @param models Version-specific geometry in local voxel coordinates.
 * @param atlas Packed texture locations and relative tile width.
 * @returns Reusable surface descriptions indexed by palette ID.
 */
export function bakePalette(models: Model[], atlas: Atlas) {
   const shapes: Shape[] = [];
   const edge = new Vector3();
   const origin = new Vector3();
   const normal = new Vector3();
   for (const model of models) {
      const faces: Quad[] = [];
      for (const face of model.faces) {
         const tile = atlas.tiles.get(face.texture);
         if (!tile) throw new Error('Falta una textura de bloque.');
         const [a, b, c] = face.vertices;
         origin.fromArray(a);
         edge.fromArray(c).sub(origin);
         normal.fromArray(b).sub(origin).cross(edge).normalize();
         const { x, y, z } = normal;
         const shade = x * x * 0.6 + z * z * 0.8 + y * y * (y < 0 ? 0.5 : 1);
         const side = sideOf(normal);
         const flush =
            side >= 0 &&
            face.vertices.every((point) => Math.abs(point[side >> 1] - (side & 1)) < 0.00001);
         const uv: number[] = [];
         for (const [u, v] of face.uv) {
            uv.push(tile.x + u * atlas.scale, tile.y + v * atlas.scale);
         }
         faces.push({
            corners: face.vertices,
            side,
            flush,
            uv,
            tint: face.tint ?? 0xffffff,
            shade: face.shade === false ? 1 : shade,
            smooth: side >= 0 && face.ambientOcclusion !== false && !model.emission,
            light: Math.max(model.emission, face.light ?? 0),
            cull: face.cull,
            translucent: tile.translucent,
         });
      }
      shapes.push({ ...model, faces });
   }
   return shapes;
}
