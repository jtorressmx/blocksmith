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
   fluid?: 'water' | 'lava';
};

export type Shape = {
   opaque: boolean;
   offset?: ReturnType<typeof offsetType>;
   collision: Model['collision'];
   faces: Quad[];
   liquid?: { type: 'water' | 'lava'; surface: Quad[]; submerged: Quad[] };
};

/** Extend the walls of a submerged fluid column to meet the next cell.
 * @param face Solid or liquid quad in the exposed version of the column.
 * @returns A full-height side or the original face for all other surfaces.
 */
function submerge(face: Quad): Quad {
   if (!face.fluid || face.cull?.[1] !== 0) return face;
   const top = Math.max(face.corners[0][1], face.corners[1][1]);
   const corners: Point[] = [];
   for (const [x, y, z] of face.corners) corners.push([x, y === top ? 1 : y, z]);
   return { ...face, corners };
}

/**
 * Resolve atlas coordinates, linear colors and flat normals once per palette state.
 * @param models Version-specific geometry in local voxel coordinates.
 * @param atlas Packed texture locations and individual relative tile sizes.
 * @param states Canonical block states in the same order as the models.
 * @returns Reusable surface descriptions indexed by palette ID.
 */
export function bakePalette(models: Model[], atlas: Atlas, states: string[]) {
   const shapes: Shape[] = [];
   const edge = new Vector3();
   const origin = new Vector3();
   for (const [index, model] of models.entries()) {
      const faces: Quad[] = [];
      const water: Quad[] = [];
      let liquid: Shape['liquid'];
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
         const layer = face.fluid === 'waterlogged' ? water : faces;
         layer.push({
            corners: face.vertices,
            normal,
            uv,
            rgb: new Color(face.tint ?? 0xffffff),
            cull: face.cull,
            translucent: tile.translucent,
            fluid: face.fluid === 'waterlogged' ? 'water' : face.fluid,
         });
      }
      const type = water.length ? 'water' : faces[0]?.fluid;
      if (type) {
         const surface = water.length ? [...faces, ...water] : faces;
         const open = surface.some((face) => face.fluid && face.cull?.[1] === 1);
         const submerged = open ? surface.map(submerge) : surface;
         liquid = { type, surface, submerged };
      }
      const offset = offsetType(states[index]);
      const collision = localBoxes(offset, model.collision);
      shapes.push({
         opaque: model.opaque,
         offset,
         collision,
         faces: faces.length ? faces : water,
         liquid,
      });
   }
   return shapes;
}
