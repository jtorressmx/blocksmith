import {
   DepthTexture,
   LessEqualCompare,
   LinearFilter,
   MathUtils,
   Matrix4,
   MeshDepthMaterial,
   OrthographicCamera,
   RedFormat,
   Vector3,
   type WebGLRenderer,
   WebGLRenderTarget,
} from 'three';

import type { Climate } from '../environment/climate.ts';
import type { Graphics } from '../display.ts';
import type { World } from '../world.ts';

export const casterLayer = 1;

/** Share the solar projection across opaque blocks, glass and the grid. No inputs.
 * @returns Dormant uniforms for a single world, including previews with no shadow pass.
 */
export function solarUniforms() {
   const solarDepth: { value: DepthTexture | null } = { value: null };
   return {
      solarDepth,
      solarMatrix: { value: new Matrix4() },
      solarStrength: { value: 0 },
   };
}

export const solarFragment = `
   uniform highp sampler2DShadow solarDepth;
   uniform mat4 solarMatrix;
   uniform float solarStrength;

   /** Soften the projected silhouette with depth comparisons across adjacent texels.
    * @param point World-space receiver position.
    * @returns Fraction of daylight blocked at this fragment.
    */
   float shadowAt(vec3 point) {
      if (solarStrength <= 0.0) return 0.0;
      vec3 uv = (solarMatrix * vec4(point, 1.0)).xyz * 0.5 + 0.5;
      if (any(lessThan(uv.xy, vec2(0.0))) || any(greaterThan(uv.xy, vec2(1.0)))) return 0.0;
      uv.z = min(uv.z, 1.0);
      vec2 d = 0.5 / vec2(textureSize(solarDepth, 0));
      float light = texture(solarDepth, uv + vec3( d.x,  d.y, 0.0))
                  + texture(solarDepth, uv + vec3(-d.x,  d.y, 0.0))
                  + texture(solarDepth, uv + vec3( d.x, -d.y, 0.0))
                  + texture(solarDepth, uv + vec3(-d.x, -d.y, 0.0));
      return solarStrength * (1.0 - 0.25 * light);
   }
`;

/** Cache one sun-facing depth map independently of camera motion.
 * @param renderer Interactive renderer shared by successive project views.
 * @returns A shadow update pass, cache invalidation and resource cleanup.
 */
export function solarShadows(renderer: WebGLRenderer) {
   const camera = new OrthographicCamera();
   camera.layers.set(casterLayer);
   const center = new Vector3();
   const span = new Vector3();
   const material = new MeshDepthMaterial({
      alphaTest: 0.45,
      colorWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 4,
   });
   let target: WebGLRenderTarget | undefined;
   let owner: ReturnType<typeof solarUniforms> | undefined;
   let time = -1;

   /** Release the active allocation and detach its previous receiver. No inputs.
    * @returns Nothing. The next daylight frame recreates the map on demand.
    */
   function clear() {
      if (owner) {
         owner.solarDepth.value = null;
         owner.solarStrength.value = 0;
         owner = undefined;
      }
      target?.dispose();
      target = undefined;
      material.map = null;
   }

   /** Track daylight in whole minutes and rebuild only for new geometry or light direction.
    * @param world Active terrain and receiver uniforms.
    * @param graphics Shadow resolution and maximum attenuation.
    * @param climate Current weather, intensity and local time.
    * @returns Nothing. Night, raw textures and disabled shadows need no shadow buffer.
    */
   function update(world: World, graphics: Graphics, climate: Climate) {
      const { shadows: size, strength } = graphics;
      const { minute, weather, intensity } = climate;
      const { shadows, unlit } = world.chunks;
      const solar = shadows.uniforms;
      const angle = ((minute - 720) * Math.PI) / 720;
      const altitude = Math.cos(angle);
      const sun = MathUtils.smoothstep(altitude, 0, 0.35);
      if (!size || !strength || !sun || unlit.value || !world.chunks.root.children.length) {
         clear();
         return;
      }
      if (target && target.width !== size) clear();
      if (!target) {
         const depth = new DepthTexture(size, size);
         depth.compareFunction = LessEqualCompare;
         depth.minFilter = depth.magFilter = LinearFilter;
         target = new WebGLRenderTarget(size, size, { depthTexture: depth, format: RedFormat });
      }
      const cover = weather === 'clear' ? 0 : 0.5 + 0.5 * intensity;
      solar.solarStrength.value =
         strength * sun * (1 - cover * (weather === 'thunder' ? 0.95 : 0.75));
      if (owner === solar && time === minute && !shadows.dirty) return;
      if (owner && owner !== solar) {
         owner.solarDepth.value = null;
         owner.solarStrength.value = 0;
      }
      const radius = 1 + world.bounds.getSize(span).length() / 2;
      world.bounds.getCenter(center);
      camera.position
         .set(-Math.sin(angle), altitude, 0.55)
         .setLength(radius + 1)
         .add(center);
      camera.lookAt(center);
      camera.left = camera.bottom = -radius;
      camera.right = camera.top = radius;
      camera.far = 2 * radius + 2;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      solar.solarMatrix.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      solar.solarDepth.value = target.depthTexture;
      material.map = world.atlas.texture;
      const previous = world.scene.overrideMaterial;
      try {
         world.scene.overrideMaterial = material;
         renderer.setRenderTarget(target);
         renderer.render(world.scene, camera);
      } finally {
         renderer.setRenderTarget(null);
         world.scene.overrideMaterial = previous;
      }
      owner = solar;
      time = minute;
      shadows.dirty = false;
   }

   /** Free shadow resources when the viewer closes. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      clear();
      material.dispose();
   }

   return { update, clear, dispose };
}
