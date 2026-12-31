import { PNG } from 'pngjs';

import type { TexturePattern, TextureSize } from '../../../shared/texture-patterns.ts';

/** RGB channels unpacked from a hex integer. */
interface RGB {
   r: number;
   g: number;
   b: number;
}

/** Options accepted by the procedural texture generator. */
export interface TextureOptions {
   pattern: TexturePattern;
   baseColor: number;
   accentColor?: number;
   size?: TextureSize;
   alpha?: number;
   noise?: number;
   seed?: number;
}

/** Options accepted by the texture layer compositor. */
export interface ComposeOptions {
   layers: ComposeLayer[];
   size?: TextureSize;
}

/** A single compositing layer with a blending mode. */
export interface ComposeLayer {
   texture: TextureOptions;
   blend: 'normal' | 'multiply' | 'screen' | 'overlay';
   opacity: number;
}

/** Face assignment for a 3D isometric block preview. */
export interface BlockFaces {
   top: TextureOptions;
   side: TextureOptions;
   front: TextureOptions;
}

/**
 * Unpack a 24-bit integer into separate red, green and blue channels.
 * @param hex Color encoded as 0xRRGGBB.
 * @returns Individual channel values in the 0–255 range.
 */
function unpackRgb(hex: number): RGB {
   return { r: (hex >> 16) & 0xff, g: (hex >> 8) & 0xff, b: hex & 0xff };
}

/**
 * Clamp an integer to the unsigned byte range.
 * @param value Source value.
 * @returns The same value bounded to 0–255.
 */
function clamp(value: number): number {
   return Math.min(255, Math.max(0, Math.round(value)));
}

/**
 * Advance a linear congruential generator by one step.
 * @param seed Previous state.
 * @returns Next pseudo-random state.
 */
function lcg(seed: number): number {
   return Math.imul(1664525, seed) + 1013904223;
}

/**
 * Linearly interpolate two channel values.
 * @param a First value.
 * @param b Second value.
 * @param t Blend factor in the 0–1 range.
 * @returns Interpolated byte.
 */
function lerp(a: number, b: number, t: number): number {
   return clamp(a + (b - a) * t);
}

/**
 * Generate a deterministic procedural texture as a raw RGBA buffer.
 * @param options Pattern, colors, size and noise parameters.
 * @returns RGBA pixel data, four bytes per pixel, row-major.
 */
export function generateRaw(options: TextureOptions): { data: Uint8ClampedArray; size: number } {
   const size = options.size ?? 16;
   const base = unpackRgb(options.baseColor);
   const accent = unpackRgb(options.accentColor ?? options.baseColor);
   const alpha = options.alpha ?? 255;
   const noiseFactor = options.noise ?? 0;
   const data = new Uint8ClampedArray(size * size * 4);
   let seed = options.seed ?? options.baseColor;
   for (const char of options.pattern) seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);

   for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
         seed = lcg(seed);
         const offset = (y * size + x) * 4;
         const t = patternValue(options.pattern, x, y, size, (seed >>> 24) / 255);
         const noiseShift = noiseFactor > 0 ? ((seed >>> 24) - 128) * noiseFactor : 0;
         data[offset] = clamp(lerp(base.r, accent.r, t) + noiseShift);
         data[offset + 1] = clamp(lerp(base.g, accent.g, t) + noiseShift);
         data[offset + 2] = clamp(lerp(base.b, accent.b, t) + noiseShift);
         data[offset + 3] = alpha;
      }
   }
   return { data, size };
}

/**
 * Compute the accent blend factor for a pixel according to the chosen pattern.
 * @param pattern Named fill rule.
 * @param x Column within the texture.
 * @param y Row within the texture.
 * @param size Texture side length.
 * @param sample Seeded value between zero and one for noise patterns.
 * @returns A value from 0 (pure base) to 1 (pure accent).
 */
function patternValue(
   pattern: TexturePattern,
   x: number,
   y: number,
   size: number,
   sample: number
): number {
   switch (pattern) {
      case 'solid':
         return 0;
      case 'bricks': {
         const row = y % 4 === 0;
         const col = (x + (y & 4 ? 4 : 0)) % 8 === 0;
         return row || col ? 1 : 0;
      }
      case 'planks': {
         const joint = y % 4 === 0 || (x + (y & 4 ? 0 : 8)) % 16 === 0;
         return joint ? 1 : 0;
      }
      case 'checkerboard':
         return (Math.floor(x / 4) + Math.floor(y / 4)) % 2 ? 1 : 0;
      case 'stripes_h':
         return y % 4 < 2 ? 0 : 1;
      case 'stripes_v':
         return x % 4 < 2 ? 0 : 1;
      case 'grid':
         return x % 4 === 0 || y % 4 === 0 ? 1 : 0;
      case 'diagonal':
         return (x + y) % 4 < 2 ? 0 : 1;
      case 'noise':
         return sample;
      case 'gradient_v':
         return y / (size - 1);
      case 'gradient_h':
         return x / (size - 1);
      case 'border':
         return x === 0 || y === 0 || x === size - 1 || y === size - 1 ? 1 : 0;
      case 'diamond': {
         const cx = Math.abs(x - size / 2 + 0.5);
         const cy = Math.abs(y - size / 2 + 0.5);
         return cx + cy < size / 3 ? 0 : 1;
      }
      case 'hexagonal': {
         const hx = x % 8;
         const hy = y % 8;
         const even = hy < 4;
         const ox = even ? hx : (hx + 4) % 8;
         return ox === 0 || hy % 4 === 0 ? 1 : 0;
      }
      case 'cobblestone': {
         const cx = (x + ((y >> 2) & 1 ? 3 : 0)) % 7;
         const cy = y % 5;
         return cx === 0 || cy === 0 ? 1 : 0;
      }
      case 'tiles': {
         const tx = x % 8;
         const ty = y % 8;
         return tx === 0 || ty === 0 ? 1 : tx === 7 || ty === 7 ? 0.3 : 0;
      }
   }
}

/**
 * Encode a procedural texture as a PNG buffer ready for transport or display.
 * @param options Pattern, colors, size and noise parameters.
 * @returns Lossless PNG bytes.
 */
export function generateTexture(options: TextureOptions): Buffer {
   const { data, size } = generateRaw(options);
   const image = new PNG({ width: size, height: size });
   Buffer.from(data.buffer, data.byteOffset, data.byteLength).copy(image.data);
   return PNG.sync.write(image);
}

/**
 * Blend a source channel onto a destination channel using a named operator.
 * @param dst Existing pixel value.
 * @param src Incoming pixel value.
 * @param mode Compositing operation.
 * @returns Blended byte value.
 */
function blendChannel(dst: number, src: number, mode: ComposeLayer['blend']): number {
   const a = dst / 255;
   const b = src / 255;
   switch (mode) {
      case 'normal':
         return src;
      case 'multiply':
         return clamp(a * b * 255);
      case 'screen':
         return clamp((1 - (1 - a) * (1 - b)) * 255);
      case 'overlay':
         return clamp((a < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b)) * 255);
   }
}

/**
 * Composite multiple procedural layers into a single texture.
 * @param options Ordered layer stack with blend modes and opacities.
 * @returns Flattened PNG bytes.
 */
export function composeTexture(options: ComposeOptions): Buffer {
   const size = options.size ?? 16;
   const result = new Uint8ClampedArray(size * size * 4);

   for (const layer of options.layers) {
      const { data } = generateRaw({ ...layer.texture, size });
      const opacity = Math.min(1, Math.max(0, layer.opacity));

      for (let i = 0; i < result.length; i += 4) {
         const alpha = (data[i + 3] / 255) * opacity;
         if (!alpha) continue;
         const backdrop = result[i + 3] / 255;
         const combined = alpha + backdrop * (1 - alpha);
         for (let c = 0; c < 3; c++) {
            const source = data[i + c];
            const destination = result[i + c];
            const blended = blendChannel(destination, source, layer.blend);
            const color = (1 - backdrop) * source + backdrop * blended;
            result[i + c] = clamp(
               (alpha * color + (1 - alpha) * backdrop * destination) / combined
            );
         }
         result[i + 3] = clamp(combined * 255);
      }
   }

   const image = new PNG({ width: size, height: size });
   Buffer.from(result.buffer, result.byteOffset, result.byteLength).copy(image.data);
   return PNG.sync.write(image);
}

/**
 * Rasterize a 3D isometric block preview with per-face procedural textures.
 *
 * The output is a 48x48 pixel isometric projection with distinct top, front and
 * side faces. Each face samples from a 16x16 source texture, applying a fixed
 * brightness multiplier to suggest directional lighting.
 *
 * @param faces Texture configuration for top, side and front faces.
 * @returns A PNG buffer encoding the isometric preview.
 */
export function renderBlockPreview(faces: BlockFaces): Buffer {
   const outputSize = 48;
   const tileSize = 16;
   const image = new PNG({ width: outputSize, height: outputSize });

   const topRaw = generateRaw({ ...faces.top, size: tileSize });
   const sideRaw = generateRaw({ ...faces.side, size: tileSize });
   const frontRaw = generateRaw({ ...faces.front, size: tileSize });

   // Brightness multipliers for each face to simulate directional light.
   const topBrightness = 1.0;
   const frontBrightness = 0.8;
   const sideBrightness = 0.6;

   // Clear to transparent.
   image.data.fill(0);

   const cx = outputSize / 2;

   for (let py = 0; py < outputSize; py++) {
      for (let px = 0; px < outputSize; px++) {
         const face = isometricFace(px, py, cx);
         if (!face) continue;

         let raw: { data: Uint8ClampedArray; size: number };
         let brightness: number;
         switch (face.face) {
            case 'top':
               raw = topRaw;
               brightness = topBrightness;
               break;
            case 'front':
               raw = frontRaw;
               brightness = frontBrightness;
               break;
            case 'side':
               raw = sideRaw;
               brightness = sideBrightness;
               break;
         }

         const tx = Math.min(tileSize - 1, Math.max(0, Math.floor(face.u * tileSize)));
         const ty = Math.min(tileSize - 1, Math.max(0, Math.floor(face.v * tileSize)));
         const srcOffset = (ty * raw.size + tx) * 4;
         const dstOffset = (py * outputSize + px) * 4;

         image.data[dstOffset] = clamp(raw.data[srcOffset] * brightness);
         image.data[dstOffset + 1] = clamp(raw.data[srcOffset + 1] * brightness);
         image.data[dstOffset + 2] = clamp(raw.data[srcOffset + 2] * brightness);
         image.data[dstOffset + 3] = raw.data[srcOffset + 3];
      }
   }

   return PNG.sync.write(image);
}

/** Identify the visible face and map a pixel center to its local UV coordinates.
 * @param px Horizontal pixel position.
 * @param py Vertical pixel position.
 * @param cx Horizontal center of the 48-pixel projection.
 * @returns Selected face and normalized UV coordinates, or undefined outside the cube.
 */
function isometricFace(
   px: number,
   py: number,
   cx: number
): { face: 'top' | 'front' | 'side'; u: number; v: number } | undefined {
   const x = (px + 0.5 - cx) / 22;
   if (Math.abs(x) >= 1) return;
   const y = py + 0.5 - 2;
   const top = y / 11;
   const u = (top - x) / 2;
   const v = (top + x) / 2;
   if (u >= 0 && u < 1 && v >= 0 && v < 1) return { face: 'top', u, v };

   const depth = (y - (2 - Math.abs(x)) * 11) / 21;
   if (depth < 0 || depth >= 1) return;
   return x < 0 ? { face: 'front', u: 1 + x, v: depth } : { face: 'side', u: x, v: depth };
}
