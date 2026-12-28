import { CanvasTexture, NearestFilter, NearestMipmapLinearFilter, SRGBColorSpace } from 'three';

import type { Model } from '../../shared/types.ts';

const pixels = 16;
const gutter = 4;

type Tile = { x: number; y: number; size: number; translucent: boolean };

/**
 * Reserve padded slots for full entity sheets before the smaller square block frames.
 * @param models Palette meshes sharing the sheet.
 * @returns Sheet dimensions and unnormalized tile positions and sizes in pixels.
 */
export function layout(models: Model[]) {
   const tiles = new Map<string, Tile>();
   let area = 0;
   for (const model of models) {
      for (const { texture } of model.faces) {
         if (tiles.has(texture)) continue;
         const size = texture.startsWith('entity/') ? 64 : pixels;
         area += (size + 2 * gutter) ** 2;
         tiles.set(texture, { x: 0, y: 0, size, translucent: false });
      }
   }
   const stride = pixels + 2 * gutter;
   const width = Math.max(1, Math.ceil(Math.sqrt(area) / stride)) * stride;
   let x = 0;
   let y = 0;
   let row = 0;
   for (const tile of Array.from(tiles.values()).sort((a, b) => b.size - a.size)) {
      const span = tile.size + 2 * gutter;
      if (x + span > width) {
         x = 0;
         y += row;
         row = 0;
      }
      tile.x = x + gutter;
      tile.y = y + gutter;
      row = Math.max(row, span);
      x += span;
   }
   return { size: Math.max(width, y + row), tiles };
}

/**
 * Classify alpha and convert pixel origins and widths to normalized UV coordinates in place.
 * @param tiles Pixel-space locations from layout, consumed once.
 * @param size Sheet side length in pixels.
 * @param rgba Packed RGBA sheet pixels.
 * @returns Normalized palette layout and nominal block resolution for the guide.
 */
export function normalizeTiles(tiles: Map<string, Tile>, size: number, rgba: Uint8ClampedArray) {
   for (const tile of tiles.values()) {
      for (let y = tile.y; y < tile.y + tile.size && !tile.translucent; y++) {
         for (let x = tile.x; x < tile.x + tile.size; x++) {
            const alpha = rgba[(y * size + x) * 4 + 3];
            if (alpha > 0 && alpha < 255) {
               tile.translucent = true;
               break;
            }
         }
      }
      tile.x /= size;
      tile.y /= size;
      tile.size /= size;
   }
   return { tiles, pixels };
}

/**
 * Decode an entity sheet or first square block frame, extending edges into its mip gutter.
 * @param context Shared atlas drawing context.
 * @param version Installed Java version.
 * @param key Texture name from the model.
 * @param tile Destination rectangle.
 * @param tile.x Left content edge.
 * @param tile.y Top content edge.
 * @param tile.size Side length in pixels.
 * @param tile.translucent Reserved for classification after drawing.
 * @returns A promise resolved after releasing the source bitmap.
 */
async function drawTile(
   context: CanvasRenderingContext2D,
   version: string,
   key: string,
   tile: Tile
) {
   const response = await fetch('/api/texture?' + new URLSearchParams({ version, key }));
   if (!response.ok) throw new Error('No se pudo leer una textura de la instalación.');
   const bitmap = await createImageBitmap(await response.blob());
   try {
      const { x, y, size } = tile;
      const stride = size + 2 * gutter;
      const side = Math.min(bitmap.width, bitmap.height);
      context.drawImage(bitmap, 0, 0, side, side, x, y, size, size);
      const atlas = context.canvas;
      context.drawImage(atlas, x, y, 1, size, x - gutter, y, gutter, size);
      context.drawImage(atlas, x + size - 1, y, 1, size, x + size, y, gutter, size);
      context.drawImage(atlas, x - gutter, y, stride, 1, x - gutter, y - gutter, stride, gutter);
      context.drawImage(
         atlas,
         x - gutter,
         y + size - 1,
         stride,
         1,
         x - gutter,
         y + size,
         stride,
         gutter
      );
   } finally {
      bitmap.close();
   }
}

/**
 * Pack unique local textures into a shared nearest-filtered, mipmapped atlas.
 * @param version Java installation identifier.
 * @param models Resolved palette entries.
 * @returns The GPU texture, source texels, normalized tile rectangles and guide resolution.
 */
export async function loadAtlas(version: string, models: Model[]) {
   const { size, tiles } = layout(models);
   const atlas = document.createElement('canvas');
   atlas.width = atlas.height = size;
   const context = atlas.getContext('2d', { willReadFrequently: true });
   if (!context) throw new Error('El navegador no pudo procesar las texturas.');
   context.imageSmoothingEnabled = false;
   const pending: Promise<void>[] = [];
   for (const [key, tile] of tiles) {
      pending.push(drawTile(context, version, key, tile));
      if (pending.length === 8) await Promise.all(pending.splice(0));
   }
   await Promise.all(pending);
   const rgba = context.getImageData(0, 0, atlas.width, atlas.height).data;
   const texture = new CanvasTexture(atlas);
   texture.flipY = false;
   texture.colorSpace = SRGBColorSpace;
   texture.magFilter = NearestFilter;
   texture.minFilter = NearestMipmapLinearFilter;
   return { texture, rgba, ...normalizeTiles(tiles, size, rgba) };
}

export type Atlas = Awaited<ReturnType<typeof loadAtlas>>;
