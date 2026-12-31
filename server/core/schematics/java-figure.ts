import { placement } from '../../../shared/frames.ts';
import { type Entity, facings, type Point } from '../../../shared/types.ts';
import type { Compound } from './nbt.ts';

/** Encode a figure in region-local coordinates with the target version's hanging anchor.
 * @param entity Validated mob or mounted decoration.
 * @param min Minimum occupied coordinates of the saved region.
 * @param dataVersion Target world version.
 * @returns One compound for the region's entity list.
 */
export function javaFigure(entity: Entity, min: Point, dataVersion: number): Compound {
   const { position, yaw, pitch } = placement(entity);
   const result: Compound = {
      id: 'minecraft:' + entity.id,
      Pos: new Float64Array(position.map((value, axis) => value - min[axis])),
      Rotation: new Float32Array([yaw, pitch]),
   };
   if ('facing' in entity) {
      result.Facing = new Int8Array([facings.indexOf(entity.facing)]);
      if (entity.item) {
         result.Item = {
            id: 'minecraft:' + entity.item,
            ...(dataVersion >= 3837 ? { count: 1 } : { Count: new Int8Array([1]) }),
         };
      }
      if (entity.rotation !== undefined) result.ItemRotation = new Int8Array([entity.rotation]);
      const [TileX, TileY, TileZ] = entity.position.map((value, axis) => value - min[axis]);
      if (dataVersion >= 4325) result.block_pos = new Uint32Array([TileX, TileY, TileZ]);
      else Object.assign(result, { TileX, TileY, TileZ });
   }
   return result;
}
