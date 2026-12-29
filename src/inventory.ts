import { quantity } from '../shared/materials.ts';
import type { Build } from '../shared/types.ts';

/** Undefined shows the entire build, 'layers' lists occupied heights, a number selects one Y. */
export type InventoryScope = 'layers' | number | undefined;

type Layer = { count: number; items: Map<string, number> };
type Inventory = {
   items: Map<string, number>;
   layers: Map<number, Layer>;
   heights: number[];
};

const inventories = new WeakMap<Build, Inventory>();

/** Index block totals and required items together without retaining a second copy of each voxel.
 * @param build Immutable snapshot of the current project or zone.
 * @returns Shared project totals, occupied heights in construction order and exact layer breakdowns.
 */
export function inventory(build: Build) {
   const cached = inventories.get(build);
   if (cached) return cached;
   const items = new Map<string, number>();
   const layers = new Map<number, Layer>();
   const palette = build.palette.map((state) => ({
      name: state.split('[')[0],
      amount: quantity(state),
   }));
   for (const [, y, , index] of build.blocks) {
      let layer = layers.get(y);
      if (!layer) {
         layer = { count: 0, items: new Map() };
         layers.set(y, layer);
      }
      const { name, amount } = palette[index];
      layer.count++;
      layer.items.set(name, (layer.items.get(name) ?? 0) + amount);
      if (amount) items.set(name, (items.get(name) ?? 0) + amount);
   }
   const result = { items, layers, heights: [...layers.keys()].sort((a, b) => a - b) };
   inventories.set(build, result);
   return result;
}
