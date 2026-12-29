import { quantity } from '../shared/materials.ts';
import type { Build } from '../shared/types.ts';

type Items = Map<string, number>;
type Inventory = {
   items: Items;
   layers: Map<number, Items>;
};

const inventories = new WeakMap<Build, Inventory>();

/** Index required items for the model and each occupied height in a single pass.
 * @param build Immutable snapshot of the current project or zone.
 * @returns Cached project totals and material quantities by Y coordinate.
 */
export function inventory(build: Build) {
   const cached = inventories.get(build);
   if (cached) return cached;
   const items = new Map<string, number>();
   const layers = new Map<number, Items>();
   const palette = build.palette.map((state) => ({
      name: state.split('[')[0],
      amount: quantity(state),
   }));
   for (const [, y, , index] of build.blocks) {
      let layer = layers.get(y);
      if (!layer) {
         layer = new Map();
         layers.set(y, layer);
      }
      const { name, amount } = palette[index];
      layer.set(name, (layer.get(name) ?? 0) + amount);
      if (amount) items.set(name, (items.get(name) ?? 0) + amount);
   }
   const result = { items, layers };
   inventories.set(build, result);
   return result;
}
