import { materialSound, type soundscape } from './sound.ts';
import type { Block } from './space.ts';
import type { World } from './world.ts';

type Action = { next?: string; event: string; pitch?: number };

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

/** Describe a use gesture without altering the authored placement or neighboring circuits.
 * @param state Complete canonical Java state including default properties.
 * @returns A local state transition or a material tap for passive blocks.
 */
export function action(state: string): Action {
   const id = state.split('[')[0].replace(/^minecraft:/, '');
   const kind = /_(door|trapdoor|fence_gate)$/.exec(id)?.[1];
   if (kind && !id.startsWith('iron_') && state.includes('open=')) {
      const closed = state.includes('open=false');
      return {
         next: state.replace(/open=\w+/, 'open=' + closed),
         event: 'block.' + hardware(id, kind) + (closed ? '.open' : '.close'),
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
   if (id === 'bell') return { event: 'block.bell.use' };
   if (id === 'note_block') {
      const instrument = /instrument=(\w+)/.exec(state)?.[1] ?? 'harp';
      const note = Number(/note=(\d+)/.exec(state)?.[1] ?? 12);
      return { event: 'block.note_block.' + instrument, pitch: 2 ** ((note - 12) / 12) };
   }
   return { event: 'block.' + materialSound(state) + '.hit' };
}

/** Bind local state transitions to the rendered world.
 * @param world Scene owning the temporary block index.
 * @param audio Viewer effect player.
 * @param refresh Requests a new navigation and selection pass with no arguments.
 * @returns Block use handler receiving a visible cell.
 */
export function interactions(
   world: World,
   audio: ReturnType<typeof soundscape>,
   refresh: () => void
) {
   const { states, indices, space } = world;

   /** Apply a variant and synchronize the matching half of a door across layer cuts.
    * @param block Current hit tuple.
    * @returns Nothing.
    */
   function interact(block: Block) {
      const [x, y, z, index] = block;
      const state = states[index];
      const { next, event, pitch } = action(state);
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
         world.chunks.change(changes);
      }
      void audio.play(event, event.endsWith('.hit') ? 0.35 : 0.6, pitch);
      refresh();
   }

   return { interact };
}
