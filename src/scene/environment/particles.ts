import {
   Float32BufferAttribute,
   InstancedBufferAttribute,
   InstancedBufferGeometry,
   Mesh,
   ShaderMaterial,
   type Vector3,
} from 'three';

import type { Point } from '../../../shared/types.ts';
import type { Shape } from '../rendering/palette.ts';
import type { Block, Space } from '../space.ts';
import { inWater } from '../rendering/visibility.ts';
import type { World } from '../world.ts';

const capacity = 768;
const direction: Record<string, [number, number]> = {
   north: [0, -1],
   south: [0, 1],
   east: [1, 0],
   west: [-1, 0],
};
type Source = { leaf: boolean; chance: number; color: number; rise: number; offset: Point };
type Particle = {
   x: number;
   y: number;
   z: number;
   age: number;
   life: number;
   phase: number;
   speed: number;
   source: Source;
};

/** Classify a palette state once, honoring extinguished fires and version-specific foliage.
 * @param state Canonical block state.
 * @param shape Baked geometry providing the installed leaf tint.
 * @param modern Whether this release supports particles from ordinary leaves.
 * @returns Local particle origin, spawn probability, tint and smoke travel, or no emitter.
 */
function emitter(state: string, shape: Shape, modern: boolean): Source | undefined {
   const id = state.split('[')[0].replace(/^minecraft:/, '');
   if (id.endsWith('_leaves')) {
      const cherry = id === 'cherry_leaves',
         pale = id === 'pale_oak_leaves';
      if (id === 'spruce_leaves' || (!modern && !cherry && !pale)) return;
      const tint = shape.faces.find((face) => face.tint !== 0xffffff)?.tint;
      const color = cherry
         ? 0xffb7d5
         : pale
           ? 0xc3c8b8
           : id.startsWith('red_poplar')
             ? 0xcc5336
             : id.startsWith('orange_poplar')
               ? 0xef922c
               : id.startsWith('yellow_poplar')
                 ? 0xf8bc34
                 : (tint ?? 0x7fae47);
      return {
         leaf: true,
         chance: cherry ? 0.1 : pale ? 0.02 : 0.01,
         color,
         rise: 0,
         offset: [0.5, -0.025, 0.5],
      };
   }
   if (state.includes('lit=false') || state.includes('waterlogged=true')) return;
   const [dx, dz] = direction[/\bfacing=(\w+)/.exec(state)?.[1] ?? 'north'] ?? [0, 0];
   let offset: Point;
   let rise = 1,
      chance = 0.12;
   if (id.endsWith('campfire')) {
      offset = [0.5, 0.55, 0.5];
      rise = state.includes('signal_fire=true') ? 24 : 10;
      chance = 0.45;
   } else if (id === 'fire' || id === 'soul_fire') {
      offset = [0.5, 0.65, 0.5];
      rise = 2;
      chance = 0.32;
   } else if (id.endsWith('torch') && !id.includes('redstone')) {
      offset = id.includes('wall_') ? [0.5 - dx * 0.27, 0.92, 0.5 - dz * 0.27] : [0.5, 0.72, 0.5];
   } else if (state.includes('lit=true') && /(?:^|_)candle(?:_cake)?$/.test(id)) {
      offset = [0.5, id.endsWith('_cake') ? 0.94 : 0.52, 0.5];
      chance = 0.04;
   } else if (state.includes('lit=true') && ['furnace', 'blast_furnace', 'smoker'].includes(id)) {
      offset = id === 'smoker' ? [0.5, 1.1, 0.5] : [0.5 + dx * 0.54, 0.55, 0.5 + dz * 0.54];
   } else return;
   return { leaf: false, chance, color: rise > 2 ? 0xd5d0c9 : 0x777572, rise, offset };
}

/** Simulate falling leaves and smoke against live voxel collision shapes at twenty ticks per second.
 * @param space Current occupancy, including local door and water changes.
 * @param shapes State collision boxes and surface colors.
 * @param states Canonical names aligned to the shapes.
 * @param release Project release used for the leaf particle cutoff.
 * @param random Independent uniform samples in [0,1), called without arguments.
 * @returns The active particle list and a bounded time stepper.
 */
export function particleField(
   space: Space,
   shapes: Shape[],
   states: string[],
   release: string,
   random = Math.random
) {
   const modern = !/^1\.(?:1[0-9]|20|21(?:\.[0-4])?)$/.test(release);
   const sources = states.map((state, i) => emitter(state, shapes[i], modern));
   const groups: Block[][] = [];
   if (sources.some(Boolean))
      for (const region of space.regions) {
         const cells = region.cells.filter((cell) => sources[cell[3]]);
         if (cells.length) groups.push(cells);
      }
   const particles: Particle[] = [];
   let time = 0;
   let cut = Infinity;

   /** Test a particle center against collisions, water and the local preview floor.
    * @param x Continuous east coordinate.
    * @param y Continuous height.
    * @param z Continuous south coordinate.
    * @returns True when the particle has hit a visible obstacle.
    */
   function blocked(x: number, y: number, z: number) {
      const a = Math.floor(x),
         b = Math.floor(y),
         c = Math.floor(z);
      if (y < space.terrain.floor(a, c) || inWater(space, shapes, x, y, z, cut)) return true;
      return shapes[space.at(a, b, c)]?.collision.some(
         ([x0, y0, z0, x1, y1, z1]) =>
            x - a >= x0 && x - a < x1 && y - b >= y0 && y - b < y1 && z - c >= z0 && z - c < z1
      );
   }

   /** Sample exposed emitters near the camera and integrate one fixed tick.
    * @param eye Camera position in world units.
    * @returns Whether a nearby emitter can produce another particle.
    */
   function tick(eye: Vector3) {
      let nearby = false;
      for (const cells of groups) {
         const [cx, cy, cz] = cells[0];
         if (Math.abs(cx - eye.x) > 48 || Math.abs(cz - eye.z) > 48 || Math.abs(cy - eye.y) > 48)
            continue;
         for (const [x, y, z] of cells) {
            if (y > cut || (x - eye.x) ** 2 + (y - eye.y) ** 2 + (z - eye.z) ** 2 > 1024) continue;
            const index = space.at(x, y, z);
            const source = sources[index];
            if (
               !source ||
               (source.leaf && (y <= space.terrain.floor(x, z) || space.at(x, y - 1, z) >= 0))
            )
               continue;
            nearby = true;
            const { leaf, chance, offset } = source;
            if (particles.length >= capacity || random() >= chance * (leaf ? 0.1 : 1)) continue;
            const rise =
               source.rise === 10 &&
               !states[index].includes('signal_fire=') &&
               states[space.at(x, y - 1, z)]?.startsWith('minecraft:hay_block')
                  ? 24
                  : source.rise;
            const spread = leaf ? 0.92 : rise >= 2 ? 0.55 : 0.025;
            const px = x + offset[0] + (random() - 0.5) * spread,
               py = y + offset[1],
               pz = z + offset[2] + (random() - 0.5) * spread;
            if (blocked(px, py, pz)) continue;
            const life = leaf
               ? 300
               : Math.round((rise > 2 ? (rise === 24 ? 280 : 100) : 22) * (0.85 + random() * 0.3));
            particles.push({
               x: px,
               y: py,
               z: pz,
               age: 0,
               life,
               phase: random() * Math.PI * 2,
               speed: leaf ? -0.008 : rise / life,
               source,
            });
         }
      }
      for (let i = particles.length - 1; i >= 0; i--) {
         const p = particles[i];
         const angle = p.phase + p.age * 0.08;
         const drift = p.source.leaf ? 0.017 : 0.004;
         p.x += Math.cos(angle) * drift;
         p.z += Math.sin(angle * 0.73) * drift;
         if (p.source.leaf) p.speed = Math.max(-0.075, p.speed - 0.0009);
         p.y += p.speed;
         p.age++;
         if (p.age >= p.life || (Number.isFinite(cut) && p.y >= cut + 1) || blocked(p.x, p.y, p.z))
            particles.splice(i, 1);
      }
      return nearby;
   }

   /** Advance active particles, discarding old trails when clipping or disabling the effect.
    * @param eye Camera position in blocks.
    * @param elapsed Seconds since the previous visible frame.
    * @param maxY Inclusive highest layer, or infinity for the complete structure.
    * @param enabled Whether motion is enabled.
    * @returns Whether another frame is needed.
    */
   function advance(eye: Vector3, elapsed: number, maxY: number, enabled: boolean) {
      if (!groups.length) return false;
      if (!enabled || cut !== maxY) {
         particles.length = 0;
         time = 0;
         cut = maxY;
         if (!enabled) return false;
      }
      time += Math.min(0.25, elapsed);
      let nearby = true;
      while (time >= 0.05) {
         time -= 0.05;
         nearby = tick(eye);
      }
      return nearby || particles.length > 0;
   }
   return { particles, advance };
}

/** Draw the particle simulation in one transparent, camera-facing pass.
 * @param world Active scene owning the shared light table.
 * @param release Project release.
 * @returns Frame updater and GPU resource disposer.
 */
export function ambientParticles(world: World, release: string) {
   const field = particleField(world.space, world.shapes, world.states, release);
   const geometry = new InstancedBufferGeometry();
   const center = new InstancedBufferAttribute(new Float32Array(4 * capacity), 4);
   const tint = new InstancedBufferAttribute(new Float32Array(4 * capacity), 4);
   const rotation = new InstancedBufferAttribute(new Float32Array(capacity), 1);
   geometry.setAttribute(
      'position',
      new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)
   );
   geometry.setIndex([0, 1, 2, 0, 2, 3]);
   geometry.setAttribute('particle', center);
   geometry.setAttribute('tint', tint);
   geometry.setAttribute('angle', rotation);
   const material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { lightTable: { value: world.chunks.table.texture }, unlit: world.chunks.unlit },
      vertexShader: `
         attribute vec4 particle;
         attribute vec4 tint;
         attribute float angle;
         varying vec2 local;
         varying vec4 pigment;
         /** Position and rotate each particle in camera space. No inputs.
          * @returns Nothing. Writes clip coordinates and fragment attributes.
          */
         void main(){
            vec4 eye=modelViewMatrix*vec4(particle.xyz,1.);
            local=position.xy;
            pigment=tint;
            float c=cos(angle), s=sin(angle);
            eye.xy+=mat2(c,s,-s,c)*local*particle.w;
            gl_Position=projectionMatrix*eye;
         }`,
      fragmentShader: `
         uniform sampler2D lightTable;
         uniform bool unlit;
         varying vec2 local;
         varying vec4 pigment;
         /** Shade a pixelated leaf or a fading puff. No inputs.
          * @returns Nothing. Writes one display-space texel or discards empty space.
          */
         void main(){
            vec2 p=(floor(local*5.)+.5)/5.;
            bool leaf=pigment.a<0.;
            float d=leaf?abs(p.x*1.45)+abs(p.y):length(p);
            if(d>1.) discard;
            vec3 color=pigment.rgb*(leaf && p.x<0. ? .78:1.);
            if(!unlit)color*=texelFetch(lightTable,ivec2(leaf?0:6,15),0).rgb;
            gl_FragColor=vec4(color,abs(pigment.a)*(leaf?1.:1.-.6*d));
         }`,
   });
   const mesh = new Mesh(geometry, material);
   mesh.frustumCulled = false;
   mesh.visible = false;
   world.scene.add(mesh);

   /** Upload only live instances after advancing the fixed clock.
    * @param eye Viewer position in blocks.
    * @param seconds Active elapsed seconds.
    * @param cut Highest visible layer.
    * @param enabled Whether to animate ambient particles.
    * @returns Whether the scene should continue rendering.
    */
   function update(eye: Vector3, seconds: number, cut: number, enabled: boolean) {
      const playing = field.advance(eye, seconds, cut, enabled);
      const count = field.particles.length;
      mesh.visible = count > 0;
      geometry.instanceCount = count;
      if (!count) return playing;
      for (const [i, p] of field.particles.entries()) {
         const { leaf, color, rise } = p.source;
         const age = p.age / p.life;
         const size = leaf ? 0.092 : rise > 2 ? 0.18 + 0.36 * age : 0.04 + 0.11 * age;
         const opacity = Math.min(1, (1 - age) * 5);
         center.setXYZW(i, p.x, p.y, p.z, size);
         rotation.setX(i, p.phase + p.age * (leaf ? 0.062 : 0.008));
         tint.setXYZW(
            i,
            (color >> 16) / 255,
            ((color >> 8) & 255) / 255,
            (color & 255) / 255,
            opacity * (leaf ? -1 : 0.54)
         );
      }
      for (const attribute of [center, rotation, tint]) {
         attribute.clearUpdateRanges();
         attribute.addUpdateRange(0, count * attribute.itemSize);
         attribute.needsUpdate = true;
      }
      return playing;
   }
   /** Release the instance buffers and shader while retaining the shared light table. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      world.scene.remove(mesh);
      geometry.dispose();
      material.dispose();
   }
   return { update, dispose };
}
