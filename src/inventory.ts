import { quantity } from '../shared/materials.ts';
import type { Build } from '../shared/types.ts';

const inventories = new WeakMap<Build, readonly [string, number][]>();

/** Count required items across the entire project or selected zone.
 * @param build Immutable snapshot shared by the panel and the materials page.
 * @returns Cached material identifiers and positive quantities in descending order.
 */
export function inventory(build: Build) {
   const cached = inventories.get(build);
   if (cached) return cached;
   const items = new Map<string, number>();
   const palette = build.palette.map((state) => ({
      name: state.split('[')[0],
      amount: quantity(state),
   }));
   for (const [, , , index] of build.blocks) {
      const { name, amount } = palette[index];
      if (amount) items.set(name, (items.get(name) ?? 0) + amount);
   }
   const result = [...items].sort((a, b) => b[1] - a[1]);
   inventories.set(build, result);
   return result;
}
