import { normals } from './faces.ts';
import { directions, offsets, opposite, sturdy, type Neighbor } from '../states/neighbors.ts';
import { sides } from './shapes.ts';
import type { State } from '../states/state.ts';

const snow = new Set(['snow', 'snow_block', 'powder_snow']);
const coatings = new Set(['glow_lichen', 'sculk_vein', 'resin_clump', 'vine']);
const plants = new Set([
   'red_mushroom_block',
   'brown_mushroom_block',
   'mushroom_stem',
   'chorus_plant',
]);
const spikes = new Set(['pointed_dripstone', 'sulfur_spike', 'icicle']);
const soils = new Set(['grass_block', 'podzol', 'mycelium']);
const fires = new Set(['campfire', 'soul_campfire']);
const stems = new Map([
   ['attached_melon_stem', 'melon'],
   ['attached_pumpkin_stem', 'pumpkin'],
]);

export const surfaceIds: ReadonlySet<string> = new Set([
   ...coatings,
   ...plants,
   ...spikes,
   ...soils,
   ...fires,
   ...stems.keys(),
   'bamboo',
   'big_dripleaf_stem',
   'mangrove_propagule',
   'pale_hanging_moss',
   'pale_moss_carpet',
]);

/**
 * Attach surface growth to supporting faces and continue hanging vine strands from above.
 * @param id Unqualified coating or vine ID.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @returns Supported directions, omitting the floor for vines.
 */
function coating(id: string, near: Neighbor): Record<string, string> {
   const above = near(0, 1, 0);
   const fields: Record<string, string> = { up: String(sturdy(above, 'down')) };
   if (id !== 'vine') fields.down = String(sturdy(near(0, -1, 0), 'up'));
   for (const side of directions) {
      const [x, z] = offsets[side];
      const hanging = id === 'vine' && above?.id === 'vine' && above.fields[side] === 'true';
      fields[side] = String(hanging || sturdy(near(x, 0, z), opposite(side)));
   }
   return fields;
}

/**
 * Join chorus branches and expose the outer skin of adjacent mushroom blocks.
 * @param id Unqualified plant, cap or stem ID.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @returns Six boolean face properties in Java command form.
 */
function plantFaces(id: string, near: Neighbor): Record<string, string> {
   const fields: Record<string, string> = {};
   for (const side of sides) {
      const neighbor = near(...normals[side])?.id;
      fields[side] = String(
         id === 'chorus_plant'
            ? neighbor === id ||
                 neighbor === 'chorus_flower' ||
                 (side === 'down' && neighbor === 'end_stone')
            : neighbor !== id
      );
   }
   return fields;
}

/**
 * Taper spikes toward the free end and join opposing points unless a tip is requested.
 * @param state Pointed dripstone or sulfur spike with its placement overrides.
 * @param near Lookup receiving relative X, Y and Z coordinates in a top-down pass.
 * @returns Vertical direction and thickness for this section of the column.
 */
function spike(state: State, near: Neighbor): Record<string, string> {
   const above = near(0, 1, 0);
   const below = near(0, -1, 0);
   const hanging =
      (above?.id === state.id && above.fields.vertical_direction === 'down') ||
      (sturdy(above, 'down') && !sturdy(below, 'up'));
   const direction = state.explicit.vertical_direction ?? (hanging ? 'down' : 'up');
   const down = direction === 'down';
   const next = down ? below : above;
   const previous = down ? above : below;
   const second = near(0, down ? -2 : 2, 0);
   const fields = { vertical_direction: direction, thickness: 'tip' };
   if (next?.id !== state.id) return fields;
   /**
    * Check whether a spike continues in this direction, accounting for pending sections below.
    * @param candidate Neighbor toward the tip, absent for air.
    * @returns Whether it will be part of the same spike.
    */
   function continues(candidate: State | undefined): boolean {
      if (candidate?.id !== state.id) return false;
      return down
         ? candidate.explicit.vertical_direction !== 'up'
         : candidate.fields.vertical_direction === 'up';
   }
   if (!continues(next)) {
      if (next.explicit.thickness !== 'tip') fields.thickness = 'tip_merge';
   } else if (!continues(second)) fields.thickness = 'frustum';
   else
      fields.thickness =
         previous?.id === state.id && previous.fields.vertical_direction === direction
            ? 'middle'
            : 'base';
   return fields;
}

/**
 * Estimate bamboo maturity from nearby sections of the same stalk.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @returns Stalk width and leaves for a crown of up to three blocks.
 */
function bamboo(near: Neighbor): Record<string, string> {
   let above = 0;
   let below = 0;
   while (above < 3 && near(0, above + 1, 0)?.id === 'bamboo') above++;
   while (below < 4 && near(0, -below - 1, 0)?.id === 'bamboo') below++;
   const height = above + below + 1;
   const crown = height >= 5 ? 3 : Math.min(2, height - 1);
   return {
      age: height >= 4 ? '1' : '0',
      leaves: above >= crown ? 'none' : above === crown - 1 ? 'small' : 'large',
   };
}

/**
 * Bind pale moss to walls without inventing the optional second carpet block.
 * @param state Carpet with an optional explicit base or upper placement.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @returns Carpet base and low or extended side growth.
 */
function carpet(state: State, near: Neighbor): Record<string, string> {
   const above = near(0, 1, 0);
   const below = near(0, -1, 0);
   const bottom = state.explicit.bottom ?? String(below?.id !== state.id);
   const fields: Record<string, string> = { bottom };
   for (const side of directions) {
      const [x, z] = offsets[side];
      const face = opposite(side);
      const base =
         bottom === 'true' ||
         (below?.id === state.id &&
            below.explicit[side] !== 'none' &&
            sturdy(near(x, -1, z), face));
      const taller =
         above?.id === state.id && above.fields.bottom === 'false' && above.fields[side] !== 'none';
      fields[side] = !base || !sturdy(near(x, 0, z), face) ? 'none' : taller ? 'tall' : 'low';
   }
   return fields;
}

/**
 * Resolve local terrain and plant properties from the top of the build downward.
 * @param state Current block with placement overrides.
 * @param near Lookup receiving relative X, Y and Z coordinates.
 * @returns Derived fields without growing or replacing any blocks.
 */
export function surfaces(state: State, near: Neighbor): Record<string, string> {
   const { id } = state;
   if (coatings.has(id)) return coating(id, near);
   if (plants.has(id)) return plantFaces(id, near);
   if (spikes.has(id)) return spike(state, near);
   if (id === 'bamboo') return bamboo(near);
   if (id === 'pale_moss_carpet') return carpet(state, near);
   if (id === 'pale_hanging_moss') return { tip: String(near(0, -1, 0)?.id !== id) };
   if (id === 'mangrove_propagule')
      return { hanging: String(near(0, 1, 0)?.id === 'mangrove_leaves') };
   if (soils.has(id)) {
      const top = near(0, 1, 0);
      return { snowy: String(!!top && snow.has(top.id)) };
   }
   if (fires.has(id)) {
      return { signal_fire: String(near(0, -1, 0)?.id === 'hay_block') };
   }
   if (id === 'big_dripleaf_stem') {
      const top = near(0, 1, 0);
      if (top?.id === 'big_dripleaf' || top?.id === id) return { facing: top.fields.facing };
   }
   const fruit = stems.get(id);
   if (fruit) {
      for (const side of directions) {
         const [x, z] = offsets[side];
         if (near(x, 0, z)?.id === fruit) return { facing: side };
      }
   }
   return {};
}
