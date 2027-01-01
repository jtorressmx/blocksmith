import { Vector3 } from 'three';

import type { Model, Point } from '../../../shared/types.ts';
import type { Atlas } from './atlas.ts';
import { localBoxes, offsetType } from './offset.ts';

export type Quad = {
   corners: Point[];
   uv: number[];
   tint: number;
   moving?: boolean;
   slot?: number;
   shade: number;
   smooth: boolean;
   light: number;
   side: number;
   flush: boolean;
   cull?: Point;
   translucent: boolean;
   fluid?: 'water' | 'lava';
};

export type Shape = Omit<Model, 'faces'> & {
   entity?: boolean;
   glass?: string;
   offset?: ReturnType<typeof offsetType>;
   faces: Quad[];
   liquid?: {
      type: 'water' | 'lava';
      level: number;
      height: number;
      surface: Quad[];
      submerged: Quad[];
   };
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
 * Resolve atlas coordinates, sampling planes and display-space tints once per palette state.
 * @param models Version-specific geometry in local voxel coordinates.
 * @param atlas Packed texture locations and individual relative tile sizes.
 * @param states Canonical block states in the same order as the models.
 * @returns Reusable surface descriptions indexed by palette ID.
 */
export function bakePalette(models: Model[], atlas: Pick<Atlas, 'tiles'>, states: string[]) {
   const shapes: Shape[] = [];
   const edge = new Vector3();
   const origin = new Vector3();
   const normal = new Vector3();
   for (const [index, model] of models.entries()) {
      const id = states[index].split('[')[0].replace(/^minecraft:/, '');
      const glass = /(?:^|_)glass(?:_pane)?$/.test(id) ? id : undefined;
      const faces: Quad[] = [];
      const water: Quad[] = [];
      let liquid: Shape['liquid'];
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
            uv.push(tile.x + u * tile.size, tile.y + v * tile.size);
         }
         const layer = face.fluid === 'waterlogged' ? water : faces;
         layer.push({
            corners: face.vertices,
            side,
            flush,
            uv,
            tint: face.tint ?? 0xffffff,
            moving: face.moving,
            slot: /^chiseled_bookshelf_(?:occupied|empty)$/.test(face.texture)
               ? Math.round(face.uv[0][0] * 3) + (face.uv[0][1] >= 0.5 ? 3 : 0)
               : undefined,
            shade: face.shade === false ? 1 : shade,
            smooth: side >= 0 && face.ambientOcclusion !== false && !model.emission,
            light: Math.max(model.emission, face.light ?? 0),
            cull:
               face.cull ?? (glass && flush && (side === 2 || side === 3) ? [0, y, 0] : undefined),
            translucent: tile.translucent,
            fluid: face.fluid === 'waterlogged' ? 'water' : face.fluid,
         });
      }
      const type = water.length ? 'water' : faces[0]?.fluid;
      if (type) {
         const surface = water.length ? [...faces, ...water] : faces;
         const open = surface.some((face) => face.fluid && face.cull?.[1] === 1);
         const submerged = open ? surface.map(submerge) : surface;
         const level = Number(/\blevel=(\d+)/.exec(states[index])?.[1] ?? 0);
         const height =
            surface.find((face) => face.fluid && face.cull?.[1] === 1)?.corners[0][1] ?? 0.5;
         liquid = { type, level, height, surface, submerged };
      }
      const offset = offsetType(states[index]);
      const collision = localBoxes(offset, model.collision);
      shapes.push({
         ...model,
         entity: states[index].startsWith('entity:'),
         glass,
         offset,
         collision,
         faces: faces.length ? faces : water,
         liquid,
      });
   }
   return shapes;
}
