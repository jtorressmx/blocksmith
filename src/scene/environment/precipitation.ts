import {
   DataTexture,
   Float32BufferAttribute,
   FloatType,
   InstancedBufferAttribute,
   InstancedBufferGeometry,
   Mesh,
   type PerspectiveCamera,
   RedFormat,
   type Scene,
   ShaderMaterial,
   type Texture,
   Vector2,
   Vector3,
} from 'three';

import type { Climate } from './climate.ts';
import type { Space } from '../space.ts';

export const storms = {
   rain: { count: 8400, velocity: new Vector3(0.9, -11, 0.2) },
   thunder: { count: 14000, velocity: new Vector3(4, -16, -1) },
   snow: { count: 7200, velocity: new Vector3(0.4, -1.6, 0.1) },
};
const tile = 64;
const stride = 16;
const radius = (tile - stride) / 2;

const vertexShader = `
   attribute vec4 seed;
   uniform float elapsed;
   uniform vec3 velocity;
   uniform bool snow;
   uniform sampler2D roof;
   uniform vec2 origin;
   varying float opacity;
   varying vec2 corner;
   const float radius = ${radius.toFixed(1)};
   /** Place each exposed particle from its instance seed and elapsed time. Takes no arguments.
    * @returns Nothing. Writes clip position, opacity and quad coordinates.
    */
   void main() {
      vec3 travel = velocity * elapsed * (0.8 + 0.4 * seed.w);
      if (snow) travel.x += 0.42 * sin(seed.z * 32.0 + elapsed * (0.8 + seed.w));
      vec3 offset = mod(seed.xyz * 2.0 * radius + travel - cameraPosition, 2.0 * radius) - radius;
      vec3 point = cameraPosition + offset;
      float distanceToEye = length(offset);
      float floorY = texelFetch(roof, ivec2(point.xz - origin), 0).r;
      if (point.y < floorY || distanceToEye >= radius) {
         gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
         return;
      }
      opacity = smoothstep(1.5, 5.0, distanceToEye)
              * (1.0 - smoothstep(radius * 0.65, radius, distanceToEye));
      corner = position.xy;
      vec4 eye = viewMatrix * vec4(point, 1.0);
      float angle = seed.x * 6.28 + elapsed * (seed.y - 0.5);
      vec2 up = snow ? vec2(sin(angle), cos(angle)) : -(mat3(viewMatrix) * normalize(velocity)).xy;
      vec2 right = vec2(up.y, -up.x);
      float scale = min(1.0, -eye.z / 8.0) * (0.65 + 0.7 * seed.w);
      vec2 extent = (snow ? vec2(0.034) : vec2(0.008, 0.16)) * scale;
      eye.xy += right * corner.x * extent.x + up * corner.y * extent.y;
      gl_Position = projectionMatrix * eye;
   }
`;
const fragmentShader = `
   uniform bool snow;
   uniform sampler2D lightTable;
   varying float opacity;
   varying vec2 corner;
   /** Shade exposed precipitation with the current open-sky light. Takes no arguments.
    * @returns Nothing. Writes the lit particle and opacity or discards an empty corner.
    */
   void main() {
      if (snow && min(abs(corner.x), abs(corner.y)) > 0.4) discard;
      gl_FragColor = snow ? vec4(0.95, 0.98, 1.0, opacity * 0.88)
                          : vec4(0.32, 0.58, 1.0, opacity * (0.44 - 0.2 * corner.y));
      #include <colorspace_fragment>
      gl_FragColor.rgb *= texelFetch(lightTable, ivec2(0, 15), 0).rgb;
   }
`;

/** Render one repeating volume of world-anchored rain or snow around the viewer.
 * @param scene Main viewport scene receiving the transparent particle pass.
 * @param space Occupied cells used to shelter columns below the visible roof.
 * @param table Borrowed lightmap with the current daylight and brightness settings.
 * @returns Per-frame weather controls, roof coverage and resource cleanup.
 */
export function precipitation(scene: Scene, space: Space, table: Texture) {
   const heights = new Float32Array(tile * tile);
   const roof = new DataTexture(heights, tile, tile, RedFormat, FloatType);
   const origin = new Vector2();
   let layer: number | undefined;
   const uniforms = {
      lightTable: { value: table },
      roof: { value: roof },
      origin: { value: origin },
      velocity: { value: new Vector3() },
      elapsed: { value: 0 },
      snow: { value: false },
   };
   const geometry = new InstancedBufferGeometry();
   geometry.setAttribute(
      'position',
      new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)
   );
   geometry.setIndex([0, 1, 2, 0, 2, 3]);
   const particles = new Mesh(
      geometry,
      new ShaderMaterial({
         vertexShader,
         fragmentShader,
         uniforms,
         transparent: true,
         depthWrite: false,
      })
   );
   particles.frustumCulled = false;
   particles.visible = false;
   scene.add(particles);

   /** Refresh terrain and visible roofs only at tile boundaries or after a cut.
    * @param position Current camera location in block coordinates.
    * @param maxY Highest visible block coordinate, inclusive.
    * @returns Nothing.
    */
   function shelter(position: Vector3, maxY: number) {
      const left = Math.floor(position.x / stride) * stride - radius;
      const back = Math.floor(position.z / stride) * stride - radius;
      if (origin.x === left && origin.y === back && layer === maxY) return;
      origin.set(left, back);
      layer = maxY;
      heights.fill(space.terrain.level(maxY));
      for (let v = 0; v < tile; v++) {
         if (!space.terrain.rows.has(back + v)) continue;
         for (let u = 0; u < tile; u++)
            heights[v * tile + u] = space.terrain.floor(left + u, back + v, maxY);
      }
      for (const region of space.regions) {
         if (region.bottom > maxY) continue;
         for (const [x, y, z] of region.cells) {
            const u = x - left;
            const v = z - back;
            if (u < 0 || u >= tile || v < 0 || v >= tile || y > maxY) continue;
            const index = v * tile + u;
            heights[index] = Math.max(heights[index], y + 1);
         }
      }
      roof.needsUpdate = true;
   }

   /** Advance particles without changing model geometry or lighting.
    * @param camera Current view used to position the height map.
    * @param climate Current weather, particle density and motion preference.
    * @param seconds Elapsed simulation seconds.
    * @param maxY Highest visible block coordinate, inclusive, or Infinity for the full build.
    * @returns Whether precipitation needs another frame.
    */
   function update(camera: PerspectiveCamera, climate: Climate, seconds: number, maxY: number) {
      const { weather, intensity, animate } = climate;
      if (weather === 'clear' || intensity === 0) {
         particles.visible = false;
         return false;
      }
      if (!geometry.hasAttribute('seed')) {
         const seeds = Float32Array.from({ length: storms.thunder.count * 4 }, Math.random);
         geometry.setAttribute('seed', new InstancedBufferAttribute(seeds, 4));
      }
      shelter(camera.position, maxY);
      const storm = storms[weather];
      particles.visible = true;
      geometry.instanceCount = Math.round(storm.count * intensity);
      uniforms.velocity.value.copy(storm.velocity);
      uniforms.snow.value = weather === 'snow';
      if (animate) uniforms.elapsed.value += seconds;
      return animate;
   }

   /** Detach the particle pass and release all its GPU resources. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      scene.remove(particles);
      geometry.dispose();
      particles.material.dispose();
      roof.dispose();
   }

   /** Read the same roof used for the precipitation pass.
    * @param position Camera location after a weather update.
    * @param maxY Highest visible block or Infinity for the full model.
    * @returns Whether a visible block shelters this position.
    */
   function sheltered(position: Vector3, maxY: number) {
      if (!space.bounds.containsPoint(position) || position.y >= maxY + 1) return false;
      shelter(position, maxY);
      const u = Math.floor(position.x) - origin.x;
      const v = Math.floor(position.z) - origin.y;
      return heights[v * tile + u] > position.y;
   }

   return { update, sheltered, dispose };
}
