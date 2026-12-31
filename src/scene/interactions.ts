import type { InteractionEvent } from '../../shared/sounds.ts';
import type { createAudio } from './environment/audio.ts';
import { materialSound } from './environment/footsteps.ts';
import type { Block } from './space.ts';
import type { walker } from './navigation/walk.ts';
import type { World } from './world.ts';

type Action = {
   next?: string;
   event: InteractionEvent;
   passive?: boolean;
   pitch?: number;
   release?: { after: number; event: InteractionEvent };
};

/** Resolve an installed hardware sound family by material.
 * @param id Unqualified block identifier.
 * @param kind Door, trapdoor, fence gate or switch family.
 * @returns Java event prefix without the namespace.
 */
function hardware(id: string, kind: string) {
   if (id.includes('copper')) return 'copper_' + kind;
   if (/^(warped|crimson)_/.test(id)) return 'nether_wood_' + kind;
   if (/^(cherry|bamboo)_/.test(id)) return id.split('_')[0] + '_wood_' + kind;
   return kind === 'fence_gate' ? kind : 'wooden_' + kind;
}

/** Resolve a pressure plate depressed by the viewer, including weighted variants.
 * @param state Authored state under the walker's feet.
 * @returns Active variant and click family, or undefined for other and already active cells.
 */
export function pressure(state: string) {
   if (!state.includes('_pressure_plate[')) return;
   const id = state.split('[')[0].replace(/^minecraft:/, '');
   if (state.includes('power=0'))
      return {
         next: state.replace('power=0', 'power=1'),
         family: 'metal_pressure_plate',
      };
   if (!state.includes('powered=false')) return;
   return {
      next: state.replace('powered=false', 'powered=true'),
      family: id.endsWith('stone_pressure_plate')
         ? 'stone_pressure_plate'
         : hardware(id, 'pressure_plate'),
   };
}

/** Describe a use gesture without altering the authored placement or neighboring circuits.
 * @param state Complete canonical Java state including default properties.
 * @param slot Optional compartment targeted on the front of a chiseled bookshelf.
 * @returns A local state transition or a material tap for passive blocks.
 */
export function action(state: string, slot?: number): Action {
   if (state.startsWith('entity:')) return { event: `entity.${state.slice(7)}.ambient` };
   const id = state.split('[')[0].replace(/^minecraft:/, '');
   if (id.endsWith('copper_golem_statue')) {
      const poses = ['standing', 'sitting', 'running', 'star'];
      const pose = /copper_golem_pose=(\w+)/.exec(state)?.[1];
      const next = pose ? poses[(poses.indexOf(pose) + 1) % poses.length] : 'sitting';
      return {
         next: pose
            ? state.replace('copper_golem_pose=' + pose, 'copper_golem_pose=' + next)
            : state.includes('[')
              ? undefined
              : state + '[copper_golem_pose=' + next + ']',
         event: 'block.copper_golem_statue.hit',
      };
   }
   if (id === 'chiseled_bookshelf' && slot !== undefined) {
      const key = 'slot_' + slot + '_occupied=';
      const occupied = state.includes(key + 'true');
      return {
         next: state.replace(key + occupied, key + !occupied),
         event: occupied ? 'block.chiseled_bookshelf.pickup' : 'block.chiseled_bookshelf.insert',
      };
   }
   if (id.endsWith('_shelf') && state.includes('powered=')) {
      const active = state.includes('powered=true');
      return {
         next: state.replace('powered=' + active, 'powered=' + !active),
         event: active ? 'block.shelf.deactivate' : 'block.shelf.activate',
      };
   }

   const kind = /_(door|trapdoor|fence_gate)$/.exec(id)?.[1];
   if (kind && !id.startsWith('iron_') && state.includes('open=')) {
      const closed = state.includes('open=false');
      return {
         next: state.replace(/open=\w+/, 'open=' + closed),
         event: `block.${hardware(id, kind)}.${closed ? 'open' : 'close'}`,
      };
   }
   if (id === 'lever' && state.includes('powered=')) {
      const off = state.includes('powered=false');
      return {
         next: state.replace(/powered=\w+/, 'powered=' + off),
         event: 'block.lever.click',
         pitch: off ? 0.6 : 0.5,
      };
   }
   if (id === 'repeater' && state.includes('delay=')) {
      return {
         next: state.replace(
            /delay=(\d)/,
            (_, delay: string) => 'delay=' + ((Number(delay) % 4) + 1)
         ),
         event: 'block.comparator.click',
      };
   }
   if (id === 'comparator' && state.includes('mode=')) {
      const compare = state.includes('mode=compare');
      return {
         next: state.replace(/mode=\w+/, compare ? 'mode=subtract' : 'mode=compare'),
         event: 'block.comparator.click',
         pitch: compare ? 1 : 0.9,
      };
   }
   if (id === 'daylight_detector' && state.includes('inverted=')) {
      return {
         next: state.replace(/inverted=\w+/, 'inverted=' + state.includes('inverted=false')),
         event: 'block.lever.click',
      };
   }
   if (/(^|_)candle(_cake)?$/.test(id) && state.includes('lit=true')) {
      return { next: state.replace('lit=true', 'lit=false'), event: 'block.candle.extinguish' };
   }
   if (id.endsWith('_button') && state.includes('powered=false')) {
      const stone = id === 'stone_button' || id === 'polished_blackstone_button';
      const family = stone ? 'stone_button' : hardware(id, 'button');
      return {
         next: state.replace('powered=false', 'powered=true'),
         event: `block.${family}.click_on`,
         release: { after: stone ? 1000 : 1500, event: `block.${family}.click_off` },
      };
   }
   if (id === 'barrel' || id.endsWith('chest') || id.endsWith('shulker_box')) {
      const type = id.endsWith('shulker_box')
         ? 'shulker_box'
         : id === 'ender_chest' || id === 'barrel'
           ? id
           : 'chest';

      return {
         next: state.includes('open=false') ? state.replace('open=false', 'open=true') : undefined,
         event: `block.${type}.open`,
         release: { after: 800, event: `block.${type}.close` },
      };
   }
   if (id === 'decorated_pot') return { event: 'block.decorated_pot.insert_fail' };
   if (id === 'bell') return { event: 'block.bell.use' };
   if (id === 'note_block') {
      const instrument = /instrument=(\w+)/.exec(state)?.[1] ?? 'harp';
      const note = Number(/note=(\d+)/.exec(state)?.[1] ?? 12);
      return { event: `block.note_block.${instrument}`, pitch: 2 ** ((note - 12) / 12) };
   }
   return { event: `block.${materialSound(state)}.hit`, passive: true };
}

/** Bind local state transitions to the rendered world.
 * @param world Scene owning the temporary block index.
 * @param audio Viewer effect player.
 * @param refresh Requests a new navigation and selection pass with no arguments.
 * @returns Block use handler receiving a visible cell.
 */
export function interactions(
   world: World,
   audio: Pick<ReturnType<typeof createAudio>, 'play'>,
   refresh: () => void
) {
   const { states, indices, space } = world;
   const pending = new Map<string, number>();

   let pressed: { block: Block; family: string } | undefined;

   /** Depress a visible plate while standing on it and release it when moving away.
    * @param foot Ground contact from the latest walking step, absent in other modes.
    * @param maxY Highest visible solid layer.
    * @returns Nothing.
    */
   function walk(foot: ReturnType<typeof walker>['footing'] | undefined, maxY: number) {
      const y = foot ? Math.round(foot.y) : Infinity;
      const onFloor = foot?.supported && y <= maxY && Math.abs(y - foot.y) < 0.005;
      const changes: Block[] = [];
      if (
         pressed &&
         (!onFloor ||
            foot.x !== pressed.block[0] ||
            y !== pressed.block[1] ||
            foot.z !== pressed.block[2])
      ) {
         changes.push(pressed.block);
         audio.play(`block.${pressed.family}.click_off`);
         pressed = undefined;
      }
      if (onFloor && !pressed) {
         const index = space.at(foot.x, y, foot.z);
         const plate = index >= 0 ? pressure(states[index]) : undefined;
         const target = plate && indices.get(plate.next);
         if (plate && target !== undefined) {
            pressed = { block: [foot.x, y, foot.z, index], family: plate.family };
            changes.push([foot.x, y, foot.z, target]);
            audio.play(`block.${plate.family}.click_on`);
         }
      }
      if (changes.length) world.chunks.change(changes);
   }

   /** Apply a variant and synchronize the matching half of a door across layer cuts.
    * @param block Current hit tuple.
    * @param fits Optional check receiving each proposed cell and its new collision shape.
    * @param slot Hit compartment on a chiseled bookshelf, when present.
    * @returns Nothing.
    */
   function interact(block: Block, fits?: (block: Block) => boolean, slot?: number) {
      const [x, y, z, index] = block;
      const state = states[index];
      if (state.startsWith('entity:workshop:')) return;
      const frame = world.useFrame(index);
      if (frame) {
         audio.play(frame);
         refresh();
         return;
      }
      const key = [x, y, z].join(',');
      if (pending.has(key)) return;
      const { next, event, passive, pitch, release } = action(state, slot);
      const id = next && indices.get(next);
      if (typeof id === 'number') {
         const changes: Block[] = [[x, y, z, id]];
         if (state.includes('_door[')) {
            const upper = state.includes('half=upper');
            const otherY = y + (upper ? -1 : 1);
            const other = states[space.at(x, otherY, z)];
            const partner = state.replace(/half=\w+/, upper ? 'half=lower' : 'half=upper');
            if (other === partner) {
               const target = indices.get(
                  states[id].replace(/half=\w+/, upper ? 'half=lower' : 'half=upper')
               );
               if (target !== undefined) changes.push([x, otherY, z, target]);
            }
         }
         if (fits && !changes.every(fits)) {
            audio.play(`block.${materialSound(state)}.hit`, 0.35);
            refresh();
            return;
         }
         world.chunks.change(changes);
      }
      if (release) {
         const timer = window.setTimeout(() => {
            pending.delete(key);
            if (id !== undefined && space.at(x, y, z) === id) world.chunks.change([block]);
            audio.play(release.event);
            refresh();
         }, release.after);
         pending.set(key, timer);
      }
      audio.play(event, passive ? 0.35 : 0.6, pitch);
      refresh();
   }

   /** Cancel scheduled releases when discarding the scene. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
   }

   return { interact, walk, dispose };
}
