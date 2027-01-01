import { corners, normals, sides, type Side } from './faces.ts';
import type { Appearance } from './model-family.ts';
import type { Figure, Model, Point } from './types.ts';

export type ModelReference = { id: string; revision: number; selection?: Appearance };
type Region = { u: number; v: number; width: number; height: number };
export type WorkshopAsset = {
   model: ModelReference;
   name: string;
   size: Point;
   scale: number;
   emission: number;
   side: number;
   png: string;
   parts: { at: Point; size: Point; regions: Partial<Record<Side, Region>> }[];
};
export type WorkshopPalette = Record<string, WorkshopAsset>;

/** Identify one frozen appearance independently of placement angle.
 * @param model Published family revision and optional variant and state.
 * @param entity Whether the pivot is the feet instead of a block corner.
 * @returns A palette identifier distinct from installed resources.
 */
export function workshopKey(model: ModelReference, entity: boolean) {
   const { id, revision, selection } = model;
   return (
      (entity ? 'entity:' : '') +
      'workshop:' +
      [id, revision, selection?.variantId ?? '', selection?.stateId ?? ''].join('/') +
      '/'
   );
}

/** Resolve the shared palette key of a decorative figure.
 * @param figure Native species or a pinned workshop appearance.
 * @returns The key used for rendering and selection.
 */
export function figureKey(figure: Figure) {
   if ('model' in figure) return workshopKey(figure.model, true);
   const contents = 'item' in figure && figure.item ? '[item=' + figure.item + ']' : '';
   return 'entity:' + figure.id + contents;
}

/** Read the turn component of a validated workshop block key.
 * @param state Palette state with an optional clockwise rotation.
 * @returns Zero through three quarter turns.
 */
export function workshopTurns(state: string) {
   return Number(/\[turn=([1-3])\]$/.exec(state)?.[1] ?? 0);
}

/** Expand a frozen rest pose for both CPU inspection and the interactive scene.
 * @param state Workshop palette key with optional clockwise quarter turns.
 * @param asset Selected, validated geometry in canvas pixels.
 * @returns Textured faces in block units with full cube physics or a decorative feet pivot.
 */
export function workshopShape(state: string, asset: WorkshopAsset): Model {
   const [texture] = state.split('[');
   const turns = workshopTurns(state);
   const entity = texture.startsWith('entity:');
   const {
      size: [width, , depth],
      scale,
      side: atlas,
      emission,
   } = asset;
   const faces: Model['faces'] = [];
   /** Turn a local direction or centered offset about the vertical axis.
    * @param point Rest coordinates relative to the pivot.
    * @returns Rotated offset with exact axis alignment.
    */
   function turn([x, y, z]: Point): Point {
      for (let i = 0; i < turns; i++) [x, z] = [-z, x];
      return [x, y, z];
   }
   for (const { at, size, regions } of asset.parts) {
      const to: Point = [at[0] + size[0], at[1] + size[1], at[2] + size[2]];
      for (const side of sides) {
         const rect = regions[side];
         if (!rect) continue;
         const { u, v, width: w, height: h } = rect;
         const vertices = corners(side, at, to).map(([x, y, z]): Point => {
            const [dx, dy, dz] = turn([
               (x - width / 2) / scale,
               y / scale,
               (z - depth / 2) / scale,
            ]);
            return entity ? [dx, dy, dz] : [dx + 0.5, dy, dz + 0.5];
         });
         faces.push({
            texture,
            vertices,
            cull: entity ? undefined : turn(normals[side]),
            uv: [
               [u / atlas, v / atlas],
               [u / atlas, (v + h) / atlas],
               [(u + w) / atlas, (v + h) / atlas],
               [(u + w) / atlas, v / atlas],
            ],
         });
      }
   }
   return {
      faces,
      opaque: !entity,
      collision: entity ? [] : [[0, 0, 0, 1, 1, 1]],
      emission,
      filter: entity ? 0 : 15,
   };
}
