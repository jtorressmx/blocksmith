import { type PerspectiveCamera, Vector3 } from 'three';

import { effects } from '../../../shared/sounds.ts';
import type { sampler } from './samples.ts';
import type { Space } from '../space.ts';

const radius = 12;
const variants = { campfire: 6, furnace: 5, fire: 1, portal: 1, lava: 1, water: 1 };

type Source = keyof typeof variants;

/** Identify blocks that emit sound in their current state.
 * @param state Canonical Java block state, including properties.
 * @returns A sound family or undefined for quiet and unlit blocks.
 */
function source(state: string): Source | undefined {
   switch (state.split('[')[0].replace(/^minecraft:/, '')) {
      case 'water':
      case 'bubble_column':
         return 'water';
      case 'lava':
         return 'lava';
      case 'nether_portal':
         return 'portal';
      case 'fire':
      case 'soul_fire':
         return 'fire';
      case 'campfire':
      case 'soul_campfire':
         return state.includes('lit=false') || state.includes('waterlogged=true')
            ? undefined
            : 'campfire';
      case 'furnace':
      case 'blast_furnace':
      case 'smoker':
         return state.includes('lit=true') ? 'furnace' : undefined;
   }
}

/** Follow the nearest visible emitter per family, keeping the voice count independent of build size.
 * @param space Indexed build cells and bounds.
 * @param palette Block states in occupancy order.
 * @param samples Shared playback and decoding cache.
 * @param output Block volume channel.
 * @returns Listener updates and world replacement preserving active sound tracks.
 */
export function blockSounds(
   space: Space,
   palette: string[],
   samples: ReturnType<typeof sampler>,
   output: AudioNode
) {
   let families: (Source | undefined)[];
   const tracks = new Map<Source, ReturnType<typeof samples.repeat>>();
   const cell = new Vector3(Infinity, Infinity, Infinity);
   const nearest = new Map<Source, Vector3>();
   const point = new Vector3();
   const right = new Vector3();
   let layer = Infinity;

   /** Reindex sound sources and invalidate the listener cache after a geometry swap.
    * @param next Occupancy used by the next audio frame.
    * @param states Palette mapped to this occupancy.
    * @returns Nothing. Creates at most one recurring track per family over the view lifetime.
    */
   function replace(next: Space, states: string[]) {
      space = next;
      cell.setScalar(Infinity);
      families = states.map(source);
      for (const family of families) {
         if (!family || tracks.has(family)) continue;
         tracks.set(
            family,
            samples.repeat(
               effects[family],
               output,
               variants[family],
               (duration) => duration * (0.72 + Math.random() * 0.12)
            )
         );
      }
   }

   /** Scan only a bounded neighborhood when changing cells or clipping the build.
    * @param position Listener position in block coordinates.
    * @param maxY Top visible layer, inclusive.
    * @returns Nothing.
    */
   function locate(position: Vector3, maxY: number) {
      point.copy(position).floor();
      if (layer === maxY && cell.equals(point)) return;
      layer = maxY;
      cell.copy(point);
      nearest.clear();
      const { min, max } = space.bounds;
      const top = Math.min(maxY, max.y - 1, cell.y + radius);
      const south = Math.min(max.z - 1, cell.z + radius);
      const east = Math.min(max.x - 1, cell.x + radius);
      for (let y = Math.max(min.y, cell.y - radius); y <= top; y++) {
         for (let z = Math.max(min.z, cell.z - radius); z <= south; z++) {
            for (let x = Math.max(min.x, cell.x - radius); x <= east; x++) {
               const family = families[space.at(x, y, z)];
               if (!family) continue;
               point.set(x + 0.5, y + 0.5, z + 0.5);
               const old = nearest.get(family);
               if (!old) nearest.set(family, point.clone());
               else if (point.distanceToSquared(position) < old.distanceToSquared(position))
                  old.copy(point);
            }
         }
      }
   }

   /** Attenuate with distance and pan along the camera's horizontal axis.
    * @param camera Current viewpoint with updated world matrix.
    * @param maxY Top visible block layer or Infinity.
    * @param enabled Whether the user can hear block sounds.
    * @returns Nothing.
    */
   function update(camera: PerspectiveCamera, maxY: number, enabled: boolean) {
      if (!tracks.size) return;
      if (enabled) locate(camera.position, maxY);
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      for (const [family, track] of tracks) {
         const center = enabled && nearest.get(family);
         if (!center) {
            track(0);
            continue;
         }
         const offset = point.subVectors(center, camera.position);
         const distance = offset.length();
         const gain = Math.max(0, 1 - distance / radius) ** 2;
         const pan = offset.dot(right) / Math.max(2, distance);
         track(gain, pan * 0.85);
      }
   }

   replace(space, palette);
   return { update, replace };
}
