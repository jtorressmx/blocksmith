import { ShaderMaterial, type Texture } from 'three';

import { solarFragment, type solarUniforms } from './shadows.ts';

const vertexShader = `
   attribute vec3 lighting;
   attribute float placed;
   uniform float glow;
   varying float highlight;
   uniform sampler2D lightTable;
   uniform bool unlit;
   uniform bool blockLight;
   varying vec2 tile;
   varying vec3 multiplier;
   varying vec3 point;

   /** Combine biome tint, face shading and the selected light channels per vertex. No inputs.
    * @returns Nothing. Writes the clip position and interpolated surface attributes.
    */
   void main() {
      tile = uv;
      point = (modelMatrix * vec4(position, 1.0)).xyz;
      highlight = placed * glow;
      multiplier = color;
      if (!unlit) {
         vec2 levels = vec2(blockLight ? lighting.x : 0.0, lighting.y);
         vec2 samplePoint = (levels + 8.0) / 256.0;
         multiplier *= texture2D(lightTable, samplePoint).rgb * (lighting.z / 255.0);
      }
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
   }
`;

const fragmentShader = `
   uniform sampler2D atlas;
   uniform float cutoff;
   varying float highlight;
   varying vec2 tile;
   varying vec3 multiplier;
   varying vec3 point;
   ${solarFragment}

   /** Apply lighting directly to the original display-space texels. No inputs.
    * @returns Nothing. Writes a shaded texel or discards an empty pixel.
    */
   void main() {
      vec4 texel = texture2D(atlas, tile);
      if (texel.a < cutoff) discard;
      vec3 color = mix(texel.rgb * multiplier * (1.0 - shadowAt(point)), vec3(1.0, 0.96, 0.78), 0.34 * highlight);
      gl_FragColor = vec4(color, texel.a);
   }
`;

/** Create a shared material pass for the chunk meshes.
 * @param atlas Packed, unconverted block textures.
 * @param table Display-space light colors indexed by block and sky levels.
 * @param blend Whether the pass retains partial transparency instead of testing alpha.
 * @param unlit Shared switch for the original texture view.
 * @param unlit.value Whether to bypass the light table and face shading.
 * @param blockLight Shared switch for emitted light.
 * @param blockLight.value Whether to sample the baked block level alongside skylight.
 * @param glow Shared highlight for one accepted live batch.
 * @param glow.value Remaining highlight intensity from zero to one.
 * @param solar Active world shadow projection, dormant for noninteractive renders.
 * @returns A material that borrows both textures.
 */
export function blockMaterial(
   atlas: Texture,
   table: Texture,
   blend: boolean,
   unlit: { value: boolean },
   blockLight: { value: boolean },
   glow: { value: number },
   solar: ReturnType<typeof solarUniforms>
) {
   return new ShaderMaterial({
      vertexShader,
      fragmentShader,
      vertexColors: true,
      transparent: blend,
      depthWrite: !blend,
      uniforms: {
         atlas: { value: atlas },
         lightTable: { value: table },
         cutoff: { value: blend ? 0.001 : 0.45 },
         unlit,
         blockLight,
         glow,
         ...solar,
      },
   });
}
