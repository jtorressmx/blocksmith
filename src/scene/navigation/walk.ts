import type { Vector3 } from 'three';

import { buildTarget, cellIndex, terrainWidth } from '../../../shared/overworld.ts';
import type { Point } from '../../../shared/types.ts';
import type { Footstep } from '../environment/footsteps.ts';
import { gait } from './gait.ts';
import { blockOffset } from '../rendering/offset.ts';
import type { Shape } from '../rendering/palette.ts';
import type { Block, Space } from '../space.ts';
import { inWater } from '../rendering/visibility.ts';
import { waterCurrent } from '../environment/water.ts';

const standing = { eye: 1.62, height: 1.8 };
const crouched = { eye: 1.27, height: 1.5 };
const radius = 0.3;
const stepHeight = 0.6;
const climbHeight = 1.0625;
const pistonOverhang = 0.25;
const barrierHeight = 1.5;

/**
 * Move a first-person camera with posture-dependent collisions, perimeter and safety floors.
 * @param position Camera eye position updated in place.
 * @param space Indexed project volume.
 * @param shapes Palette entries with their state-specific collision geometry.
 * @param onStep Receives the supporting palette index (-1 for water alone), force and water flag.
 * @returns Walk placement and time-based movement controls.
 */
export function walker(position: Vector3, space: Space, shapes: Shape[], onStep: Footstep) {
   let { terrain } = space;
   const view = gait();
   const support = { id: -1 };
   let feet = terrain.surface;
   let velocity = 0;
   let ceiling = Infinity;
   let posture = standing;
   const footing = { x: 0, y: 0, z: 0, supported: false };

   /** Check whether a proposed door or hatch pose leaves the walker enough space.
    * @param block Cell and target shape index.
    * @returns False if a visible collision prism would trap the current body.
    */
   function fits([x, y, z, id]: Block) {
      if (y > ceiling) return true;
      return !shapes[id].collision.some(
         ([x0, y0, z0, x1, y1, z1]) =>
            position.x + radius > x + x0 &&
            position.x - radius < x + x1 &&
            position.z + radius > z + z0 &&
            position.z - radius < z + z1 &&
            feet + posture.height > y + y0 &&
            feet < y + y1 - 0.0001
      );
   }

   /**
    * Test the full footprint against protected terrain and block collision boxes, including overhangs.
    * @param x Body center on X.
    * @param y Feet height.
    * @param z Body center on Z.
    * @param headroom Required clearance, defaulting to the current posture.
    * @param surface Optional result for the foot support probe.
    * @param surface.id Receives the highest supporting block's palette index.
    * @returns The highest intersecting surface in world coordinates, undefined in free space.
    */
   function contact(
      x: number,
      y: number,
      z: number,
      headroom = posture.height,
      surface?: { id: number }
   ) {
      let top: number | undefined;
      const world = space.buried?.world;
      if (world?.biomeMap && y < 320)
         for (let cx = Math.floor(x - radius); cx < x + radius; cx++)
            for (let cz = Math.floor(z - radius); cz < z + radius; cz++)
               if (cellIndex(world, cx, 0, cz) < 0) return 320;
      if (y < terrain.level(ceiling) - 0.0001) {
         for (let cx = Math.floor(x - radius); cx < x + radius; cx++) {
            for (let cz = Math.floor(z - radius); cz < z + radius; cz++) {
               const height = terrain.floor(cx, cz, ceiling);
               if (y < height - 0.0001 && (top === undefined || height > top)) top = height;
            }
         }
      }
      const range = radius + pistonOverhang;
      const limit = Math.min(ceiling, y + headroom + pistonOverhang);
      for (let cy = Math.ceil(y - barrierHeight); cy <= limit; cy++) {
         for (let cx = Math.floor(x - range); cx <= x + range; cx++) {
            for (let cz = Math.floor(z - range); cz <= z + range; cz++) {
               const id = space.at(cx, cy, cz);
               const shape = shapes[id];
               if (!shape?.collision.length) continue;
               const [dx, dy, dz] = blockOffset(shape.offset, cx, cz);
               for (const [x0, y0, z0, x1, y1, z1] of shape.collision) {
                  if (
                     x + radius > cx + dx + x0 &&
                     x - radius < cx + dx + x1 &&
                     z + radius > cz + dz + z0 &&
                     z - radius < cz + dz + z1 &&
                     y + headroom > cy + dy + y0 &&
                     y < cy + dy + y1 - 0.0001
                  ) {
                     const height = cy + dy + y1;
                     if (
                        top === undefined ||
                        height > top ||
                        (height === top && cx === Math.floor(x) && cz === Math.floor(z))
                     ) {
                        top = height;
                        if (surface) surface.id = id;
                     }
                  }
               }
            }
         }
      }
      return top;
   }

   /** Check clearance for the current or requested posture.
    * @param x Body center on X.
    * @param y Feet height.
    * @param z Body center on Z.
    * @param headroom Vertical clearance in blocks.
    * @returns Whether a solid overlaps the body.
    */
   function blocked(x: number, y: number, z: number, headroom = posture.height) {
      return contact(x, y, z, headroom) !== undefined;
   }

   /** Anchor the body to an unanimated eye position after placement or flight. No inputs.
    * @returns Nothing.
    */
   function stand() {
      velocity = 0;
      posture = standing;
      feet = position.y - standing.eye;
      view.reset(standing.eye);
   }

   /**
    * Start at an interior waypoint, the fixed biome spawn or the nearest regular entrance.
    * @param grounded Whether to search for a walkable entrance.
    * @param at Optional target voxel in absolute coordinates.
    * @returns Nothing.
    */
   function place(grounded = true, at?: Point) {
      const { min, max } = space.visibleBounds(ceiling);
      const ground = terrain.level(ceiling);
      const start = ground > max.y ? min.y : Math.min(max.y - 1, Math.max(min.y, ground));
      const center = (min.x + max.x) / 2;
      position.set(center, ground + standing.eye, max.z + 3);
      const map = space.buried?.world;
      if (at && (!map?.biomeMap || cellIndex(map, at[0], 0, at[2]) >= 0)) {
         const [x, y, z] = at;
         let top = y;
         let obstruction = contact(x + 0.5, top, z + 0.5, standing.height);
         while (obstruction !== undefined && obstruction > top) {
            top = obstruction;
            obstruction = contact(x + 0.5, top, z + 0.5, standing.height);
         }
         position.set(x + 0.5, top + standing.eye, z + 0.5);
         stand();
         return;
      }
      if (space.buried) {
         const { world } = space.buried;
         const width = terrainWidth(world);
         const [cx, cz] = buildTarget(world);
         const highest = Math.min(max.y - 1, ceiling);
         if (
            grounded &&
            world.biomeMap &&
            world.biomeMap.spawnY <= highest + 1 &&
            !blocked(cx + 0.5, world.biomeMap.spawnY, cz + 0.5)
         ) {
            position.set(cx + 0.5, world.biomeMap.spawnY + standing.eye, cz + 0.5);
            stand();
            return;
         }
         position.set(cx + 0.5, highest + 8 + standing.eye, cz + 0.5);
         if (grounded) {
            let best = Infinity;
            for (let z = world.z; z < world.z + width; z++)
               for (let x = world.x; x < world.x + width; x++) {
                  const distance = (x - cx) ** 2 + (z - cz) ** 2;
                  if (distance >= best) continue;
                  for (let y = highest; y >= min.y; y--) {
                     const shape = shapes[space.at(x, y, z)];
                     if (!shape || (!shape.collision.length && !shape.liquid)) continue;
                     const water = shape.liquid?.type === 'water';
                     const score = distance + (water ? width * width : 0);
                     if (
                        score < best &&
                        (water || (shape.opaque && shape.collision.length)) &&
                        !blocked(x + 0.5, y + 1, z + 0.5) &&
                        !blocked(x + 0.5, y + 1, z - 0.5)
                     ) {
                        best = score;
                        position.set(x + 0.5, y + 1 + standing.eye, z + 0.5);
                     }
                     break;
                  }
               }
         }
         stand();
         return;
      }
      if (!grounded) {
         if (!space.regions.length) {
            const distance = Math.max(24, Math.min(64, (max.x - min.x) / 2));
            position.z = max.z + distance;
            position.y =
               start + standing.eye + Math.min(48, (position.z - (min.z + max.z) / 2) * 0.4);
            return;
         }
         const height = max.y - start;
         position.y = start + standing.eye + Math.max(1, height * 0.4);
         return;
      }
      let best = Infinity;
      for (const region of space.regions) {
         if (region.top < start - 1 || region.bottom > Math.min(start + 3, ceiling)) continue;
         for (const [x, y, z, id] of region.cells) {
            if (y < start - 1 || y > start + 3 || y > ceiling || !shapes[id].collision.length)
               continue;
            const terrace = shapes[space.at(x, y, z - 1)]?.collision.length;
            if (!terrace && ground === start) continue;
            const distance = (x + 0.5 - center) ** 2 + (max.z - 1 - z) ** 2 + (y - start) ** 2;
            if (distance >= best) continue;
            const top = contact(x + 0.5, y, z + 0.5, 1);
            if (top === undefined || top > y + 1 || blocked(x + 0.5, top, z + 0.5)) continue;
            best = distance;
            position.set(x + 0.5, top + standing.eye, z + 0.5);
         }
      }
      stand();
   }

   /**
    * Keep collisions aligned with the active model slice.
    * @param maxY Top visible layer.
    * @returns Nothing.
    */
   function layer(maxY: number) {
      ceiling = maxY;
   }

   /** Retain stance and momentum while the next step resolves new support or obstructions.
    * @param next Indexed replacement geometry and terrain.
    * @param palette Resolved shapes matching the new space.
    * @returns Nothing.
    */
   function replace(next: Space, palette: Shape[]) {
      space = next;
      terrain = next.terrain;
      shapes = palette;
   }

   /** Look ahead along the approach, leaving low steps and stairs to the walking solver.
    * @param delta Horizontal displacement for this frame.
    * @param seconds Frame duration used to estimate the distance traveled during ascent.
    * @returns Whether the first obstacle requires a jump and has clearance above it.
    */
   function needsJump(delta: Vector3, seconds: number) {
      const distance = delta.length();
      if (!distance || seconds <= 0 || posture !== standing) return false;
      const reach = Math.min(1.35, (distance / seconds) * 0.18);
      const samples = Math.ceil(reach / radius);
      for (let i = 0; i <= samples; i++) {
         const scale = (reach * i) / (samples * distance);
         const x = position.x + delta.x * scale;
         const z = position.z + delta.z * scale;
         const obstacle = contact(x, feet, z);
         if (obstacle !== undefined) {
            return (
               obstacle > feet + stepHeight &&
               obstacle <= feet + climbHeight &&
               !blocked(x, feet + climbHeight, z)
            );
         }
         if (blocked(x, feet, z, standing.height + climbHeight) || !blocked(x, feet - 0.005, z))
            return false;
      }
      return false;
   }

   /**
    * Resolve stance, current drift and floor contact, emitting footfalls on solid ground or water.
    * @param delta Horizontal displacement in blocks.
    * @param seconds Elapsed time bounded by the frame scheduler.
    * @param jump Whether a jump was requested from rest.
    * @param crouch Whether to stay low even with room to stand.
    * @param reduced Whether to suppress secondary camera movement.
    * @param autoJump Whether to jump over reachable obstacles while walking or running.
    * @param physics Whether to apply drag and downstream drift.
    * @param ascend Whether the swim-up key is held.
    * @returns Whether gravity or the camera needs another frame.
    */
   function move(
      delta: Vector3,
      seconds: number,
      jump: boolean,
      crouch: boolean,
      reduced: boolean,
      autoJump: boolean,
      physics: boolean,
      ascend: boolean
   ) {
      if (crouch) posture = crouched;
      else if (posture === crouched && !blocked(position.x, feet, position.z, standing.height))
         posture = standing;
      if (blocked(position.x, feet, position.z)) place();
      const grounded = blocked(position.x, feet - 0.005, position.z);
      const wet = inWater(space, shapes, position.x, feet + 0.15, position.z, ceiling);
      const takeoff = grounded && !wet && (jump || (autoJump && needsJump(delta, seconds)));
      if (takeoff) velocity = 7.05;
      const { x, z } = position;
      const current = wet && physics ? waterCurrent(space, shapes, x, feet + 0.15, z) : undefined;
      const previous = feet;
      for (const axis of ['x', 'z'] as const) {
         const step = current
            ? delta[axis] * 0.5 + current[axis === 'x' ? 0 : 1] * 1.4 * seconds
            : delta[axis];
         if (!step) continue;
         const before = position[axis];
         position[axis] += step;
         const obstacle = contact(position.x, feet, position.z);
         if (obstacle !== undefined) {
            if (
               grounded &&
               !takeoff &&
               obstacle <= previous + stepHeight &&
               !blocked(position.x, obstacle, position.z)
            )
               feet = obstacle;
            else position[axis] = before;
         }
      }
      const rise = feet - previous;
      const swimming = inWater(space, shapes, position.x, feet + 0.15, position.z, ceiling);
      const next = swimming
         ? jump || ascend
            ? 3
            : crouch
              ? -2
              : inWater(space, shapes, position.x, feet + 1.15, position.z, ceiling)
                ? 2
                : 0
         : Math.max(-15, velocity - 18 * seconds);
      let step = (velocity + next) * 0.5 * seconds;
      velocity = next;
      let impact = 0;
      if (blocked(position.x, feet + step, position.z)) {
         if (velocity < -1.5) impact = -velocity;
         for (let i = 0; i < 12; i++) {
            step /= 2;
            if (!blocked(position.x, feet + step, position.z)) feet += step;
         }
         velocity = 0;
      } else {
         feet += step;
      }
      feet = Math.max(terrain.floor(Math.floor(position.x), Math.floor(position.z), ceiling), feet);
      support.id = -1;
      const supported =
         contact(position.x, feet - 0.005, position.z, posture.height, support) !== undefined;
      footing.x = Math.floor(position.x);
      footing.y = feet;
      footing.z = Math.floor(position.z);
      footing.supported = supported;
      const pose = view.update({
         seconds,
         eye: posture.eye,
         rise,
         distance: Math.hypot(position.x - x, position.z - z),
         grounded: supported,
         takeoff,
         impact,
         low: posture === crouched,
         reduced,
      });
      if (pose.footfall && supported) {
         const wet = inWater(space, shapes, position.x, feet + 0.05, position.z, ceiling);
         if (support.id >= 0 || wet) onStep(support.id, pose.footfall, wet);
      }
      const clipped =
         pose.height + 0.05 > posture.height &&
         blocked(position.x, feet, position.z, pose.height + 0.05);
      position.y = feet + (clipped ? posture.height - 0.05 : pose.height);
      return (
         !supported ||
         velocity !== 0 ||
         pose.active ||
         (!!current && (position.x !== x || position.z !== z))
      );
   }

   return { place, stand, layer, replace, move, fits, footing };
}
