import { ShaderMaterial, type Texture } from 'three';

const vertexShader = `
   attribute vec3 lighting;
   uniform sampler2D lightTable;
   uniform bool unlit;
   varying vec2 tile;
   varying vec3 multiplier;

   /** Combine biome tint, face shading and both light levels per vertex. No inputs.
    * @returns Nothing. Writes the clip position and interpolated surface attributes.
    */
   void main() {
      tile = uv;
      multiplier = color;
      if (!unlit) {
         vec2 samplePoint = (lighting.xy + 8.0) / 256.0;
         multiplier *= texture2D(lightTable, samplePoint).rgb * (lighting.z / 255.0);
      }
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
   }
`;

const fragmentShader = `
   uniform sampler2D atlas;
   uniform float cutoff;
   varying vec2 tile;
   varying vec3 multiplier;

   /** Apply lighting directly to the original display-space texels. No inputs.
    * @returns Nothing. Writes a shaded texel or discards an empty pixel.
    */
   void main() {
      vec4 texel = texture2D(atlas, tile);
      if (texel.a < cutoff) discard;
      gl_FragColor = vec4(texel.rgb * multiplier, texel.a);
   }
`;

/** Create a shared material pass for the chunk meshes.
 * @param atlas Packed, unconverted block textures.
 * @param table Display-space light colors indexed by block and sky levels.
 * @param blend Whether the pass retains partial transparency instead of testing alpha.
 * @param unlit Shared switch for the original texture view.
 * @param unlit.value Whether to bypass the light table and face shading.
 * @returns A material that borrows both textures.
 */
export function blockMaterial(
   atlas: Texture,
   table: Texture,
   blend: boolean,
   unlit: { value: boolean }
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
      },
   });
}
