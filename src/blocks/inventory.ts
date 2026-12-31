import { quantity } from '@shared/materials.ts';
import type { Build } from '@shared/types.ts';
import { blockLabel } from './blockNames.ts';
import { fold } from '@/app/workspace.ts';

const inventories = new WeakMap<Build, readonly [string, number][]>();

/** Match localized names and namespaced block IDs without changing the inventory order.
 * @param rows Material identifiers and counts, including generated parts in the guide.
 * @param titles Localized block names.
 * @param query User input, optionally containing spaces in place of underscores.
 * @returns Matching rows or the original list for an empty query.
 */
export function filterMaterials(
   rows: readonly [string, number][],
   titles: ReadonlyMap<string, string>,
   query: string
) {
   const term = fold(query);
   if (!term) return rows;
   const identifier = term.replaceAll(' ', '_');
   return rows.filter(
      ([id]) => id.includes(identifier) || fold(blockLabel(titles, id)).includes(term)
   );
}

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
