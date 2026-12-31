import type { Face } from '../../../shared/types.ts';
import type { State } from '../states/state.ts';

const commonSources = new Map<string, number>([
   ['torch', 14],
   ['wall_torch', 14],
   ['copper_torch', 14],
   ['copper_wall_torch', 14],
   ['soul_torch', 10],
   ['soul_wall_torch', 10],
   ['redstone_torch', 7],
   ['redstone_wall_torch', 7],
   ['soul_lantern', 10],
   ['soul_campfire', 10],
   ['soul_fire', 10],
   ['campfire', 15],
   ['fire', 15],
   ['lava', 15],
   ['lava_cauldron', 15],
   ['beacon', 15],
   ['conduit', 15],
   ['glowstone', 15],
   ['shroomlight', 15],
   ['end_rod', 14],
   ['nether_portal', 11],
   ['crying_obsidian', 10],
   ['magma_block', 3],
   ['sculk_catalyst', 6],
   ['amethyst_cluster', 5],
   ['large_amethyst_bud', 4],
   ['medium_amethyst_bud', 2],
   ['small_amethyst_bud', 1],
   ['firefly_bush', 2],
]);

/** Measure the solid portions of shape-dependent light barriers after block rotation.
 * @param id Bare block name, used to exclude cutouts such as glass and trapdoors.
 * @param faces Transformed faces in unit block coordinates.
 * @returns Four quadrant bits per side in west, east, down, up, north, south order.
 */
export function lightMask(id: string, faces: Face[]) {
   if (
      !id.endsWith('_slab') &&
      !id.endsWith('_stairs') &&
      !['snow', 'farmland', 'dirt_path', 'grass_path'].includes(id)
   )
      return 0;
   let mask = 0;
   for (const { cull, vertices } of faces) {
      if (!cull) continue;
      const axis = cull[0] ? 0 : cull[1] ? 1 : 2;
      const side = 2 * axis + Number(cull[axis] > 0);
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      const [a, , b] = vertices;
      for (let quadrant = 0; quadrant < 4; quadrant++) {
         const left = (quadrant & 1) / 2;
         const bottom = (quadrant >> 1) / 2;
         if (
            Math.min(a[u], b[u]) <= left &&
            Math.max(a[u], b[u]) >= left + 0.5 &&
            Math.min(a[v], b[v]) <= bottom &&
            Math.max(a[v], b[v]) >= bottom + 0.5
         )
            mask |= 1 << (side * 4 + quadrant);
      }
   }
   return mask;
}

/** Resolve emission from the effective state before consulting default-state metadata.
 * @param state Validated Java state, including all known default properties.
 * @returns Block light from zero to fifteen, including invisible sources.
 */
export function emission({ id, fields, entry }: State): number {
   if (fields.lit === 'false') return 0;
   if (id === 'light') return Number(fields.level ?? 15);
   if (id === 'respawn_anchor') return Math.floor((15 * Number(fields.charges ?? 0)) / 4);
   if (id === 'sea_pickle')
      return fields.waterlogged === 'false' ? 0 : 3 * (1 + Number(fields.pickles ?? 1));
   if (fields.berries === 'true') return 14;
   if (id === 'glow_lichen') {
      return ['north', 'south', 'west', 'east', 'up', 'down'].some(
         (side) => fields[side] === 'true'
      )
         ? 7
         : 0;
   }
   if (id === 'vault') return fields.vault_state === 'inactive' ? 6 : 12;
   if (id === 'trial_spawner') {
      switch (fields.trial_spawner_state) {
         case 'waiting_for_players':
            return 4;
         case 'active':
         case 'waiting_for_reward_ejection':
         case 'ejecting_reward':
            return 8;
         default:
            return 0;
      }
   }
   if (fields.lit === 'true') {
      if (id === 'furnace' || id === 'blast_furnace' || id === 'smoker') return 13;
      if (id.endsWith('redstone_ore')) return 9;
      if (id === 'redstone_lamp') return 15;
      if (id.endsWith('candle') || id.endsWith('candle_cake'))
         return 3 * Number(fields.candles ?? 1);
      if (id.endsWith('copper_bulb')) {
         if (id.includes('oxidized')) return 4;
         if (id.includes('weathered')) return 8;
         if (id.includes('exposed')) return 12;
         return 15;
      }
   }
   if (entry.emission !== undefined) return entry.emission;
   return commonSources.get(id) ?? (id.endsWith('lantern') || id.endsWith('_froglight') ? 15 : 0);
}
