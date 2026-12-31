import { PNG } from 'pngjs';

import type { Face } from '../../../shared/types.ts';
import { index } from '../../game/resources/catalog.ts';
import { model } from '../../game/models/model.ts';
import { resources, type Resources } from '../../game/resources/resources.ts';
import { texture } from '../../game/resources/texture.ts';
import { UserError } from '../limits.ts';

const samples = new WeakMap<Resources, Map<string, string | undefined>>();

/**
 * Decode a bounded texture using the first square animation frame or the whole entity sheet.
 * @param version Installed Java release providing the pixels.
 * @param key Texture resolved from the local model.
 * @returns RGBA pixels, original row stride in pixels and visible frame dimensions.
 */
export function sprite(version: string, key: string) {
   const bytes = Buffer.from(texture(version, key));
   const area = bytes.length < 33 ? 0 : bytes.readUInt32BE(16) * bytes.readUInt32BE(20);
   if (!area || area > 1_048_576 || bytes[28] !== 0)
      throw new UserError('La textura de esta instalación no es compatible con la vista previa.');
   const { data, width, height } = PNG.sync.read(bytes);
   const square = Math.min(width, height);
   const entity = key.startsWith('entity/');
   return {
      data,
      stride: width,
      width: entity ? width : square,
      height: entity ? height : square,
   };
}

/**
 * Average one model face in sRGB, weighting by coverage and applying the viewer's biome tint.
 * @param version Installed Java release.
 * @param face Selected quad with normalized texture coordinates.
 * @returns A lowercase hex color, or undefined for a fully transparent crop.
 */
function average(version: string, face: Face): string | undefined {
   const { data, stride, width, height } = sprite(version, face.texture);
   const u = face.uv.map(([x]) => x * width);
   const v = face.uv.map(([, y]) => y * height);
   const x0 = Math.max(0, Math.floor(Math.min(...u)));
   const x1 = Math.min(width, Math.ceil(Math.max(...u)));
   const y0 = Math.max(0, Math.floor(Math.min(...v)));
   const y1 = Math.min(height, Math.ceil(Math.max(...v)));
   const rgb = [0, 0, 0];
   let total = 0;
   for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
         const i = (y * stride + x) * 4;
         const alpha = data[i + 3];
         total += alpha;
         for (let c = 0; c < 3; c++) rgb[c] += data[i + c] * alpha;
      }
   }
   if (!total) return;
   const tint = face.tint ?? 0xffffff;
   let result = '#';
   for (const [i, channel] of rgb.entries()) {
      const multiplier = ((tint >> (16 - i * 8)) & 255) / 255;
      result += Math.round((channel / total) * multiplier)
         .toString(16)
         .padStart(2, '0');
   }
   return result;
}

/**
 * Estimate a material's unlit appearance from a side or tinted top of its default model.
 * @param version Installed Java release, shared with the target build.
 * @param id Unqualified block ID without state overrides.
 * @returns Approximate #rrggbb, or undefined for unknown, invisible or unreadable materials.
 */
export function swatch(version: string, id: string): string | undefined {
   const assets = resources(version);
   if (!index(assets).has(id)) return;
   const cache = samples.get(assets) ?? new Map<string, string | undefined>();
   if (cache.has(id)) return cache.get(id);
   samples.set(assets, cache);
   let color: string | undefined;
   try {
      const faces = model(version, id).faces.filter(
         ({ fluid, uv }) =>
            fluid !== 'waterlogged' && uv[0][0] !== uv[2][0] && uv[0][1] !== uv[2][1]
      );
      const side = faces.find((face) => face.cull?.[1] === 0);
      const top = faces.find((face) => face.cull?.[1] === 1);
      const preferred = top?.tint !== undefined ? top : side;
      for (const face of new Set([preferred, side, top, faces[0]])) {
         if (!face) continue;
         color = average(version, face);
         if (color) break;
      }
   } catch {
      color = undefined;
   }
   cache.set(id, color);
   return color;
}
