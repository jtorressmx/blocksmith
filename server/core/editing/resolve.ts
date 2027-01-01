import { distance } from '../../game/states/distance.ts';
import { fixture, orientFixture } from '../../game/models/fixtures.ts';
import { joins, stairShape } from '../../game/states/joins.ts';
import type { Neighbor } from '../../game/states/neighbors.ts';
import { directional, orientation } from '../../game/states/orientation.ts';
import { resources } from '../../game/resources/resources.ts';
import { formatState, parse, type State } from '../../game/states/state.ts';
import { surfaceIds, surfaces } from '../../game/models/surfaces.ts';
import { tracks } from '../../game/states/tracks.ts';
import { wiring } from '../../game/states/wiring.ts';
import type { groundFor } from '../../world/storage.ts';
import type { Blueprint } from '../geometry.ts';
import { neighbors, position } from '../limits.ts';

type Block = Blueprint['blocks'][number];

/**
 * Apply derived properties only where the local installation and the original instruction allow it.
 * @param state Initial block with defaults and explicit properties.
 * @param changes Proposed neighbor-dependent properties.
 * @param cache Equivalent results for the same placement and rule in this build.
 * @returns A state suitable for both further support checks and export.
 */
function derive(state: State, changes: State['fields'], cache: Map<string, State>): State {
   let key = '';
   const accepted: State['fields'] = {};
   for (const property in changes) {
      const value = changes[property];
      if (
         value === state.fields[property] ||
         Object.hasOwn(state.explicit, property) ||
         !state.entry.info.properties[property]?.includes(value)
      )
         continue;
      key += property + '=' + value + ',';
      accepted[property] = value;
   }
   if (!key) return state;
   const known = cache.get(key);
   if (known) return known;
   const fields = { ...state.fields, ...accepted };
   const canonical = formatState(state.entry.info.id, fields);
   const resolved = { ...state, fields, canonical };
   cache.set(key, resolved);
   return resolved;
}

/**
 * Recover default connections from original snapshots, retaining non-default custom layouts.
 * @param state Fully specified state from a snapshot without placement instructions.
 * @returns Placement properties with untouched connection groups eligible for recomputation.
 */
function legacyInput(state: State): string {
   const { id, entry, fields } = state;
   let keys: string[] = [];
   if (id.endsWith('_stairs') || id === 'rail' || id.endsWith('_rail')) keys = ['shape'];
   else if (id.endsWith('_fence_gate')) keys = ['in_wall'];
   else if (/_(?:wall|fence|pane|bars)$/.test(id)) keys = ['north', 'east', 'south', 'west', 'up'];
   else if (['redstone_wire', 'tripwire', 'tripwire_hook'].includes(id))
      keys = ['north', 'east', 'south', 'west', 'attached'];
   else if (id === 'scaffolding') keys = ['distance', 'bottom'];
   else if (id.endsWith('_leaves')) keys = ['distance'];
   else if (id === 'chest' || id === 'trapped_chest') keys = ['type'];
   else if (surfaceIds.has(id))
      keys = ['north', 'east', 'south', 'west', 'up', 'down', 'snowy', 'signal_fire', 'thickness'];
   if (keys.some((key) => fields[key] !== entry.info.defaults[key])) return state.canonical;
   const explicit = { ...fields };
   for (const key of keys) delete explicit[key];
   return formatState(entry.info.id, explicit);
}

/**
 * Resolve a complete sparse placement batch before publishing any derived state.
 * @param version Exact installed client ID.
 * @param seed Isolated grid with a palette of placement instructions.
 * @param legacy Recover the original format's unmodified default connections.
 * @param ground Optional terrain contributing adjacent blocks to placement rules.
 * @returns Compact snapshot including authored properties for future edits.
 */
export function resolveBuild(
   version: string,
   seed: Blueprint,
   legacy = false,
   ground?: ReturnType<typeof groundFor>
): Blueprint {
   if (!seed.blocks.length) return { palette: [], inputs: [], blocks: [] };
   const assets = resources(version);
   const source = legacy
      ? seed.palette.map((key) => legacyInput(parse(assets, key)))
      : seed.palette;
   const states = source.map((key) => parse(assets, key, seed.workshop));
   const caches = states.map(() => new Map<string, State>());
   const world = new Map<number, State>();
   const fronts: Block[] = [];
   const stairs: Block[] = [];
   const rails: Block[] = [];
   const wires: Block[] = [];
   const links: Block[] = [];
   const walls: Block[] = [];
   const plants: Block[] = [];
   const fixtures: Block[] = [];
   const distances: Block[] = [];
   for (const block of seed.blocks) {
      const [x, y, z, index] = block;
      const state = states[index];
      world.set(position(x, y, z), state);
      if (directional(state)) fronts.push(block);
      if (state.id.endsWith('_stairs')) stairs.push(block);
      else if (state.id === 'rail' || state.id.endsWith('_rail')) rails.push(block);
      else if (['redstone_wire', 'tripwire', 'tripwire_hook'].includes(state.id)) wires.push(block);
      else if (state.id.endsWith('_wall')) walls.push(block);
      else if (/_(?:pane|bars|fence|fence_gate)$/.test(state.id)) links.push(block);
      else if (surfaceIds.has(state.id)) plants.push(block);
      else if (fixture(state.id)) fixtures.push(block);
      else if (state.id === 'scaffolding' || state.id.endsWith('_leaves')) distances.push(block);
   }

   /**
    * Resolve one family after its dependencies, treating out-of-range neighbors as air.
    * @param cells Placements in dependency order.
    * @param rule Receives the placement and a lookup by relative east, height and south offsets.
    * @returns Whether any position changed since the preceding pass.
    */
   function update(cells: Block[], rule: (state: State, near: Neighbor) => State['fields']) {
      let changed = false;
      for (const [x, y, z, index] of cells) {
         const state = states[index];
         const key = position(x, y, z);
         const current = world.get(key) ?? state;
         const next = rule(current, neighbors(world, x, y, z, ground?.state));
         const result = derive(state, { ...current.fields, ...next }, caches[index]);
         if (world.get(key) === result) continue;
         world.set(key, result);
         changed = true;
      }
      return changed;
   }

   update(fronts, orientation);
   update(stairs, (state, near) => ({ shape: stairShape(state, near) }));
   update(
      fixtures.sort((a, b) => a[1] - b[1] || a[0] - b[0] || a[2] - b[2]),
      orientFixture
   );
   update(rails, tracks);
   update(wires, wiring);
   update(links, joins);
   update(
      walls.sort((a, b) => b[1] - a[1]),
      joins
   );
   update(
      plants.sort((a, b) => b[1] - a[1]),
      surfaces
   );
   distances.sort((a, b) => a[1] - b[1]);
   for (let step = 0; step < 7 && distances.length; step++) if (!update(distances, distance)) break;
   const palette: string[] = [];
   const inputs: string[] = [];
   const keys = new Map<State, number>();
   const blocks: Block[] = [];
   for (const [x, y, z, origin] of seed.blocks) {
      const state = world.get(position(x, y, z)) ?? states[origin];
      let index = keys.get(state);
      if (index === undefined) {
         index = keys.size;
         keys.set(state, index);
         palette.push(state.canonical);
         inputs.push(source[origin]);
      }
      blocks.push([x, y, z, index]);
   }
   return { palette, inputs, blocks };
}
