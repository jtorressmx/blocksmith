import { Color, Vector3 } from 'three';

import type { Model, Point } from '../../shared/types.ts';
import type { Atlas } from './atlas.ts';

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
   faces: Quad[];
};

/**
 * Resolve atlas coordinates, linear colors and flat normals once per palette state.
 * @param models Version-specific geometry in local voxel coordinates.
 * @param atlas Packed texture layout.
 * @param atlas.tiles Normalized tile origins, widths and transparency by texture key.
 * @returns Reusable surface descriptions indexed by palette ID.
 */
export function bakePalette(models: Model[], atlas: Pick<Atlas, 'tiles'>) {
   const shapes: Shape[] = [];
   const edge = new Vector3();
   const origin = new Vector3();
   for (const model of models) {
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
            uv.push(tile.x + u * tile.size, tile.y + v * tile.size);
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
      shapes.push({ opaque: model.opaque, faces });
   }
   return shapes;
}
