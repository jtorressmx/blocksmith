import { readFileSync } from 'node:fs';

import { unzipSync } from 'fflate';
import { PNG } from 'pngjs';
import type { z } from 'zod';

import { type Side, sides } from '../../../shared/faces.ts';
import type { ModelFamily } from '../../../shared/model-family.ts';
import type { VoxelDesign } from '../../../shared/voxels.ts';
import { UserError } from '../limits.ts';
import { currentSpace } from '../projects/database.ts';
import { clients } from '../../game/resources/installations.ts';
import type { materialRole } from './art-direction.ts';
import { blockTextures } from './block-mod.ts';

/** Measure painted pixels, consecutive borders and repeat joins in the first square frame.
 * @param image Local reference or unshaded sample with at least one square frame.
 * @returns Luma, color density, edge discontinuity and perimeter contrast in sRGB units.
 */
export function textureMetrics(image: PNG) {
   const { width: w, data } = image;
   const colors = new Set<number>();
   let sum = 0,
      squared = 0,
      count = 0,
      chroma = 0,
      rim = 0,
      inside = 0,
      border = 0,
      inner = 0,
      join = 0,
      joins = 0;
   const values: number[] = [];
   for (let i = 0; i < w * w; i++) {
      const p = i * 4;
      if (!data[p + 3]) continue;
      const r = data[p],
         g = data[p + 1],
         b = data[p + 2];
      const value = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      colors.add(data.readUInt32BE(p));
      values[i] = value;
      chroma += Math.max(r, g, b) - Math.min(r, g, b);
      count++;
      sum += value;
      squared += value * value;
      if (i < w || i >= w * (w - 1) || i % w === 0 || i % w === w - 1) {
         rim += value;
         border++;
      } else {
         inside += value;
         inner++;
      }
   }
   if (!count) throw new UserError('La imagen no tiene píxeles visibles.');
   for (let i = 0; i < w; i++) {
      for (const [a, b] of [
         [i, w * (w - 1) + i],
         [w * i, w * i + w - 1],
      ]) {
         if (values[a] === undefined || values[b] === undefined) continue;
         join += Math.abs(values[a] - values[b]);
         joins++;
      }
   }
   return {
      colors: colors.size,
      coverage: Math.round((100 * count) / (w * w)),
      luma: Math.round(sum / count),
      contrast: Math.round(Math.sqrt(Math.max(0, squared / count - (sum / count) ** 2))),
      chroma: Math.round(chroma / count),
      frame: border && inner ? Math.round(Math.abs(rim / border - inside / inner)) : null,
      seam: joins ? Math.round(join / joins) : null,
   };
}

/** Compare local base-game texture statistics without exposing artwork or accepting paths.
 * @param kind Texture directory in the selected Java release.
 * @param ids Validated unqualified texture names.
 * @returns First-frame measurements and exact missing names.
 */
export function vanillaReference(kind: 'item' | 'block', ids: string[]) {
   const space = currentSpace();
   if (!space?.target.startsWith('fabric:'))
      throw new UserError('Se necesita un proyecto de Java para comparar texturas locales.');
   const client = clients().find((c) => c.installation.id === space.version);
   if (!client) throw new UserError('Falta la instalación local de Java ' + space.version + '.');
   const paths = ids.map((id) => 'assets/minecraft/textures/' + kind + '/' + id + '.png');
   const files = unzipSync(readFileSync(client.file), {
      filter: (e) => paths.includes(e.name) && e.originalSize <= 65536,
   });
   const entries = paths.map((path, i) => {
      const id = ids[i];
      if (!files[path]) return { id, available: false };
      const png = Buffer.from(files[path]);
      if (
         png.length < 33 ||
         png.readUInt32BE(16) !== 16 ||
         png.readUInt32BE(20) < 16 ||
         png.readUInt32BE(20) > 1024
      )
         return { id, available: false };
      return { id, available: true, ...textureMetrics(PNG.sync.read(png)) };
   });
   return { version: space.version, kind, entries };
}

/** Resolve a whole solid block using exactly the pixels used for export.
 * @param design Selected geometry including palette overrides.
 * @returns Six outward faces or undefined for a non-cube.
 */
function cube(design: VoxelDesign) {
   if (!('cuboids' in design) || design.cuboids.length !== 1 || design.size.some((n) => n !== 16))
      return;
   const box = design.cuboids[0];
   if (box.size.some((n) => n !== 16)) return;
   return blockTextures(box, design.palette);
}

/** Copy native pixels at integer magnification, preserving transparency.
 * @param output Sheet to update.
 * @param tile Source image.
 * @param x Left edge in pixels.
 * @param y Upper edge in pixels.
 * @param scale Integer zoom factor.
 * @returns Nothing.
 */
export function stamp(output: PNG, tile: PNG, x: number, y: number, scale: number) {
   for (let v = 0; v < tile.height * scale; v++)
      for (let u = 0; u < tile.width * scale; u++) {
         const color = tile.data.readUInt32BE(
            4 * (Math.floor(v / scale) * tile.width + Math.floor(u / scale))
         );
         if (color & 255) output.data.writeUInt32BE(color, 4 * ((y + v) * output.width + x + u));
      }
}

type Role = z.infer<typeof materialRole>;
export type Sample = { name: string; family: ModelFamily; design: VoxelDesign; plannedRole?: Role };

/** Evaluate a block before repetition with data from the actual face, not the sketch.
 * @param faces Six exported textures of one complete cube.
 * @param name Model label.
 * @param side Visible direction of the test surface.
 * @param planned Intended family usage.
 * @param role Optional intended use for comparison against the project.
 * @returns Encoded faces, selected tile and advisory measurements.
 */
function measure(
   faces: Record<Side, Uint8Array>,
   name: string,
   side: Side,
   planned?: Role,
   role?: Role
) {
   const tile = PNG.sync.read(Buffer.from(faces[side]));
   const stats = textureMetrics(tile);
   const intended = role ?? planned;
   const issues: string[] = [];
   const uniqueFaces = new Set(sides.map((s) => Buffer.from(faces[s]).toString('base64'))).size;
   if (role && planned && role !== planned)
      issues.push('El uso propuesto difiere de la familia ' + planned + '.');
   if (!intended || ['terrain', 'building', 'paving', 'structural'].includes(intended)) {
      if (stats.contrast >= 45)
         issues.push(
            'Contraste alto para repetición. Comprueba si el dibujo domina la superficie.'
         );
      if ((stats.frame ?? 0) >= 25)
         issues.push(
            'Borde marcado. Revisa la cuadrícula antes de usarlo como superficie continua.'
         );
      if ((stats.seam ?? 0) >= 35)
         issues.push('Los bordes opuestos cambian bruscamente al repetirse.');
      if (stats.chroma > 80)
         issues.push('Comprueba la intensidad del color junto a materiales neutros.');
   }
   if (
      uniqueFaces === 1 &&
      intended &&
      ['structural', 'interactive', 'ornament'].includes(intended)
   )
      issues.push('Todas las caras son idénticas. Comprueba frente, soporte y extremos.');
   return { tile, faces, report: { name, role: intended, uniqueFaces, ...stats, issues } };
}

/** Review distinct top and front artwork even when a client skips a tiled preview.
 * @param design Effective appearance being inspected.
 * @param role Planned use, if present.
 * @returns Deduplicated surface warnings for full cubes only.
 */
export function materialFeedback(design: VoxelDesign, role?: Role) {
   const faces = cube(design);
   if (!faces) return [];
   const issues = measure(faces, '', 'up', role).report.issues;
   if (!Buffer.from(faces.up).equals(faces.south))
      issues.push(...measure(faces, '', 'south', role).report.issues);
   return [...new Set(issues)];
}

/** Draw neighboring blocks, repeated surfaces and all six faces.
 * @param samples One primary model followed by up to three neighboring materials.
 * @param side Surface used for both repeat tests.
 * @param role Proposed use of the primary model only.
 * @returns PNG sheet and ordered quantitative comparisons.
 */
export function tiling(samples: Sample[], side: Side, role?: z.infer<typeof materialRole>) {
   const tiles = samples.map((s, i) => {
      const faces = cube(s.design);
      if (!faces)
         throw new UserError(
            '«' + s.name + '» requiere un cubo sólido de 16 × 16 × 16 para probar superficies.'
         );
      return measure(faces, s.name, side, s.plannedRole, i === 0 ? role : undefined);
   });
   const first = tiles[0];
   const alternate = side === 'up' ? 'south' : 'up';
   const second = PNG.sync.read(Buffer.from(first.faces[alternate]));
   const sheet = new PNG({ width: 788, height: 528 });
   for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
         stamp(sheet, first.tile, x * 48, y * 48, 3);
         const pick =
            tiles.length === 1
               ? 0
               : (x * 13 + y * 7 + x * y * 3) % 11 < 6
                 ? 0
                 : 1 + ((x * 5 + y * 3) % (tiles.length - 1));
         stamp(sheet, tiles.length === 1 ? second : tiles[pick].tile, 400 + x * 48, y * 48, 3);
      }
   for (const [i, s] of sides.entries())
      stamp(sheet, PNG.sync.read(Buffer.from(first.faces[s])), i * 132, 400, 8);
   return {
      image: PNG.sync.write(sheet),
      report: {
         side,
         panels: ['8x8', tiles.length === 1 ? alternate : 'mixed 8x8', sides],
         samples: tiles.map((t) => t.report),
      },
   };
}
