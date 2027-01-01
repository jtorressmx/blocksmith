import {
   Color,
   DoubleSide,
   Float32BufferAttribute,
   InstancedBufferAttribute,
   InstancedBufferGeometry,
   MathUtils,
   Mesh,
   type PerspectiveCamera,
   PlaneGeometry,
   Scene,
   ShaderMaterial,
   type Texture,
   Vector3,
} from 'three';

import { type Climate, dayMinutes, skyColors } from './climate.ts';
import { solarFragment, type solarUniforms } from '../rendering/shadows.ts';
import type { Space } from '../space.ts';

const colors = skyColors.map(([hour, palette]) => ({
   hour,
   palette: palette.map((color) => new Color(color)),
}));
const shade = { clear: 0, rain: 0.52, thunder: 0.82, snow: -0.1 };

/** Evaluate the viewer's sky colors and weather attenuation for a frame or still image.
 * @param minute Local time in minutes since midnight, below 1440.
 * @param weather Current precipitation preset.
 * @param intensity Weather strength from zero to one.
 * @param palette Reusable linear colors for zenith, horizon, floor and grid.
 * @returns Cloud tint weight and sky brightness.
 */
export function skyPalette(
   minute: number,
   weather: Climate['weather'],
   intensity: number,
   palette: Color[]
) {
   const hour = minute / 60;
   const index = colors.findIndex((phase) => phase.hour > hour);
   const from = colors[index - 1];
   const to = colors[index];
   const mix = MathUtils.smoothstep(hour, from.hour, to.hour);
   for (let i = 0; i < palette.length; i++)
      palette[i].lerpColors(from.palette[i], to.palette[i], mix);
   const cover = weather === 'clear' ? 0 : 0.5 + 0.5 * intensity;
   return { cover, brightness: 1 - shade[weather] * cover };
}

const skyVertex = `
   varying vec3 direction;
   void main() {
      vec3 eye = vec3(position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0);
      direction = transpose(mat3(viewMatrix)) * eye;
      gl_Position = vec4(position.xy, 1.0, 1.0);
   }
`;
const skyFragment = `
   #ifdef ZONE_CONTEXT
      uniform sampler2D surroundings;
      uniform float isolation;
      uniform float pixelRatio;

      /** Filter the exterior alone to preserve the selected geometry's edges. No inputs.
       * @returns Premultiplied surroundings at this screen pixel.
       */
      vec4 softExterior() {
         vec2 pixel = 1.0 / vec2(textureSize(surroundings, 0));
         vec2 uv = gl_FragCoord.xy * pixel;
         vec2 stepSize = pixel * isolation * pixelRatio * 1.45;
         vec4 sum = vec4(0.0);
         for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
               float weight = (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
               sum += texture2D(surroundings, uv + vec2(x, y) * stepSize) * weight;
            }
         }
         return sum / 16.0;
      }
   #endif
   uniform vec3 zenith;
   uniform vec3 haze;
   uniform vec3 floorColor;
   uniform float lift;
   uniform float overcast;
   uniform float brightness;
   uniform float coverage;
   uniform float drift;
   uniform float stars;
   varying vec3 direction;

   /** Hash a sky cell without storing a texture.
    * @param cell Integer cell coordinates.
    * @returns A stable value in [0, 1).
    */
   float randomCell(vec2 cell) {
      vec3 p = fract(cell.xyx * vec3(0.1031, 0.11369, 0.13787));
      p += dot(p, p.yzx + 19.19);
      return fract((p.x + p.y) * p.z);
   }

   /** Project sparse stars across the sky.
    * @param ray Unit direction above the horizon.
    * @returns Star coverage at this fragment.
    */
   float starField(vec3 ray) {
      vec2 uv = ray.xz * 92.0 / (1.0 + ray.y);
      vec2 cell = floor(uv);
      float seed = randomCell(cell);
      vec2 center = 0.2 + 0.6 * vec2(randomCell(cell + 1.0), randomCell(cell + 2.0));
      vec2 delta = abs(fract(uv) - center);
      float radius = 0.035 + seed * 0.065;
      return step(0.94, seed) * (1.0 - smoothstep(radius * 0.4, radius, max(delta.x, delta.y)));
   }

   /** Sample a repeating field of stepped cloud shapes.
    * @param point Position on the cloud plane before drift.
    * @returns Density for comparison with the cloud cover threshold.
    */
   float cloudField(vec2 point) {
      vec2 uv = floor(point + vec2(drift, 0.0)) * 0.25;
      vec2 cell = floor(uv);
      vec2 f = fract(uv);
      float a = randomCell(mod(cell, 32.0));
      float b = randomCell(mod(cell + vec2(1.0, 0.0), 32.0));
      float c = randomCell(mod(cell + vec2(0.0, 1.0), 32.0));
      float d = randomCell(mod(cell + 1.0, 32.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
   }

   /** Combine the sky layers for the interpolated direction. Takes no arguments.
    * @returns Nothing. Writes the opaque backdrop color.
    */
   void main() {
      vec3 ray = normalize(direction);
      ray.y += lift;
      float altitude = ray.y;
      vec3 sky = mix(haze, zenith, smoothstep(0.0, 0.36, altitude));
      sky = mix(sky, floorColor, smoothstep(0.0, 0.48, -altitude));
      if (altitude > 0.0) {
         float fade = smoothstep(0.025, 0.17, altitude);
         if (stars > 0.0) sky += stars * fade * starField(normalize(ray)) * vec3(0.66, 0.8, 1.0);
         if (coverage > 0.0 && fade > 0.0) {
            vec2 point = ray.xz * 6.0 / altitude;
            float base = cloudField(point);
            float rim = cloudField(point * 1.045);
            float mask = step(1.0 - coverage, max(base, rim));
            float side = step(1.0 - coverage, rim) * (1.0 - step(1.0 - coverage, base));
            vec3 cloud = haze * (1.07 + 0.3 * base + 0.36 * side);
            sky = mix(sky, cloud, mask * fade * 0.76);
         }
      }
      float grey = dot(sky, vec3(0.21, 0.72, 0.07));
      vec3 tint = grey * vec3(0.76, 0.88, 1.0);
      gl_FragColor = vec4(mix(sky, tint, overcast) * brightness, 1.0);
      #include <colorspace_fragment>
      #ifdef ZONE_CONTEXT
         vec4 outside = softExterior();
         float opacity = mix(1.0, 0.17, isolation);
         gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - opacity * outside.a) + opacity * outside.rgb;
      #endif
   }
`;
const gridVertex = `
   attribute vec4 edges;
   attribute float ground;
   uniform float level;
   varying vec3 point;
   /** Fit a grid strip to its columns and visible floor. No inputs.
    * @returns Nothing. Writes the world point and its projected position.
    */
   void main() {
      point.xz = mix(edges.xy, edges.zw, position.xy);
      point.y = min(ground, level) - 0.01;
      gl_Position = projectionMatrix * viewMatrix * vec4(point, 1.0);
   }
`;
const gridFragment = `
   ${solarFragment}
   uniform vec3 ink;
   uniform float lift;
   uniform float radius;
   uniform vec3 origin;
   varying vec3 point;
   float grid(vec2 coord) {
      vec2 width = max(fwidth(coord), vec2(0.0001));
      vec2 line = abs(fract(coord - 0.5) - 0.5) / width;
      return (1.0 - min(min(line.x, line.y), 1.0)) * (1.0 - smoothstep(0.18, 0.5, max(width.x, width.y)));
   }
   /** Fade the grid near its boundary and the horizon. Takes no arguments.
    * @returns Nothing. Writes the grid color and opacity.
    */
   void main() {
      float fade = 1.0 - smoothstep(0.35, 1.0, length(point.xz - origin.xz) / radius);
      float elevation = abs(normalize(point - cameraPosition).y);
      fade *= smoothstep(-0.025, 0.1, elevation - lift);
      float strength = grid(point.xz) * 0.18 + grid(point.xz / 8.0) * 0.12;
      float shaded = shadowAt(point);
      gl_FragColor = vec4(ink * (1.0 - shaded), fade * min(1.0, strength + shaded));
      #include <colorspace_fragment>
   }
`;

/** Merge equal-height columns and untouched rows into strips beneath the project.
 * @param terrain Sparse floor heights, shared with walking and precipitation.
 * @param terrain.surface Unmodified ground elevation.
 * @param terrain.rows Subsurface heights grouped by south and east coordinates.
 * @param center Center of the visible grid in world coordinates.
 * @param radius Half the grid width and depth.
 * @returns One instanced draw with no grid lines across basement openings.
 */
function gridGeometry({ surface, rows }: Space['terrain'], center: Vector3, radius: number) {
   const geometry = new InstancedBufferGeometry();
   geometry.setAttribute(
      'position',
      new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)
   );
   geometry.setIndex([0, 1, 2, 0, 2, 3]);
   const edges: number[] = [];
   const heights: number[] = [];
   const left = center.x - radius;
   const right = center.x + radius;
   let north = center.z - radius;

   /** Append a nonempty horizontal rectangle.
    * @param x0 West edge.
    * @param z0 North edge.
    * @param x1 East edge.
    * @param z1 South edge.
    * @param y Floor height before slicing.
    * @returns Nothing.
    */
   function strip(x0: number, z0: number, x1: number, z1: number, y: number) {
      if (x1 <= x0 || z1 <= z0) return;
      edges.push(x0, z0, x1, z1);
      heights.push(y);
   }

   for (const [z, row] of [...rows].sort(([a], [b]) => a - b)) {
      strip(left, north, right, z, surface);
      let west = left;
      const columns = [...row.keys()].sort((a, b) => a - b);
      for (let i = 0; i < columns.length; i++) {
         const x = columns[i];
         const y = row.get(x) ?? surface;
         strip(west, z, x, z + 1, surface);
         west = x + 1;
         while (columns[i + 1] === west && row.get(west) === y) {
            west++;
            i++;
         }
         strip(x, z, west, z + 1, y);
      }
      strip(west, z, right, z + 1, surface);
      north = z + 1;
   }
   strip(left, north, right, center.z + radius, surface);
   geometry.setAttribute('edges', new InstancedBufferAttribute(new Float32Array(edges), 4));
   geometry.setAttribute('ground', new InstancedBufferAttribute(new Float32Array(heights), 1));
   geometry.instanceCount = heights.length;
   return geometry;
}

/**
 * Shade the sky behind opaque geometry and add a fading grid matching the walking surface.
 * @param scene Main viewport scene.
 * @param space Project bounds and sparse terrain used to position the grid.
 * @param solar Shared daylight shadow projection from the active world.
 * @param surroundings Rendered exterior, composited once behind the active zone.
 * @returns Sky animation, grid visibility, layer and GPU cleanup controls.
 */
export function environment(
   scene: Scene,
   space: Space,
   solar: ReturnType<typeof solarUniforms>,
   surroundings?: Texture
) {
   const { bounds, terrain } = space;
   const palette = colors[0].palette.map(() => new Color());
   const [zenith, haze, floorColor, ink] = palette;
   const uniforms = {
      surroundings: { value: surroundings },
      isolation: { value: 0 },
      pixelRatio: { value: 1 },
      zenith: { value: zenith },
      haze: { value: haze },
      floorColor: { value: floorColor },
      lift: { value: 0 },
      overcast: { value: 0 },
      brightness: { value: 1 },
      coverage: { value: 0 },
      drift: { value: 0 },
      stars: { value: 0 },
   };
   const sky = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
         defines: surroundings ? { ZONE_CONTEXT: 1 } : {},
         vertexShader: skyVertex,
         fragmentShader: skyFragment,
         uniforms,
         depthWrite: false,
      })
   );
   sky.frustumCulled = false;
   sky.renderOrder = 1;
   const center = bounds.getCenter(new Vector3());
   const radius = Math.max(32, bounds.getSize(new Vector3()).length() * 2.5);
   const level = { value: terrain.surface };
   const plane = new Mesh(
      gridGeometry(terrain, center, radius),
      new ShaderMaterial({
         vertexShader: gridVertex,
         fragmentShader: gridFragment,
         uniforms: {
            level,
            ...solar,
            ink: { value: ink },
            lift: uniforms.lift,
            radius: { value: radius },
            origin: { value: center },
         },
         side: DoubleSide,
         depthWrite: false,
         transparent: true,
         forceSinglePass: true,
      })
   );
   plane.frustumCulled = false;
   scene.add(sky, plane);

   /** Move the exposed grid down for underground cuts.
    * @param maxY Inclusive visible layer or Infinity for the full model.
    * @returns Nothing.
    */
   function layer(maxY: number) {
      level.value = terrain.level(maxY);
   }

   /** Blend the backdrop and grid without modifying materials or lights on the model.
    * @param camera Updated camera used to keep the horizon visible in a downward orbit.
    * @param orbitWeight Horizon lift fraction from zero in first person to one in orbit.
    * @param minute Fractional minutes since midnight in the repeating day.
    * @param climate Current weather and intensity settings.
    * @returns Nothing.
    */
   function update(
      camera: PerspectiveCamera,
      orbitWeight: number,
      minute: number,
      climate: Climate
   ) {
      const hour = minute / 60;
      const { weather, intensity } = climate;
      const { cover, brightness } = skyPalette(minute, weather, intensity, palette);
      uniforms.lift.value =
         orbitWeight * MathUtils.clamp(camera.matrixWorld.elements[9] * 0.8, 0, 0.4);
      uniforms.overcast.value = cover;
      uniforms.brightness.value = brightness;
      uniforms.coverage.value = climate.clouds;
      uniforms.drift.value = (minute / dayMinutes) * 128;
      uniforms.stars.value = MathUtils.smoothstep(Math.abs(hour - 12), 5.5, 7.5) * (1 - cover);
   }

   /**
    * Release static backdrop resources. Takes no inputs.
    * @returns Nothing.
    */
   function dispose() {
      scene.remove(sky, plane);
      sky.geometry.dispose();
      sky.material.dispose();
      plane.geometry.dispose();
      plane.material.dispose();
   }

   /** Fade the exterior once per zone, retaining it on subsequent camera moves.
    * @param progress Smoothed journey fraction, one with reduced motion.
    * @param ratio Rendered pixels per CSS pixel.
    * @returns Nothing.
    */
   function isolate(progress: number, ratio: number) {
      uniforms.isolation.value = Math.max(uniforms.isolation.value, progress);
      uniforms.pixelRatio.value = ratio;
   }

   return { plane, update, layer, isolate, dispose };
}
