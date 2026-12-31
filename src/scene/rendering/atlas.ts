import { CanvasTexture, NearestFilter, NearestMipmapLinearFilter } from 'three';

import type { Model } from '../../../shared/types.ts';
import type { WorkshopPalette } from '../../../shared/workshop-placement.ts';

const pixels = 16;
const gutter = 4;
type Tile = { x: number; y: number; size: number; translucent: boolean };

/** Pack large sprites first, keeping existing tiles in order as a viewer palette grows.
 * @param models Resolved palette entries sharing the same atlas.
 * @param viewer Reserve rows and columns in the viewer without enlarging server renders.
 * @param previous Normalized tile positions in the viewer's previous atlas.
 * @param workshop Frozen texture sizes for local appearances.
 * @returns One slot per texture and a square canvas side, in pixels.
 */
export function layout(
   models: Model[],
   viewer = false,
   previous?: Map<string, Tile>,
   workshop?: WorkshopPalette
) {
   const tiles = new Map<string, Tile>();
   let area = 0;
   for (const model of models) {
      for (const { texture } of model.faces) {
         if (tiles.has(texture)) continue;
         const size = workshop?.[texture]?.side ?? (texture.startsWith('entity/') ? 64 : pixels);
         area += (size + 2 * gutter) ** 2;
         tiles.set(texture, { x: 0, y: 0, size, translucent: false });
      }
   }
   const stride = pixels + 2 * gutter;
   const columns = Math.ceil(Math.sqrt(area) / stride);
   const width = (viewer ? Math.max(8, Math.ceil(columns / 4) * 4) : Math.max(1, columns)) * stride;
   const entries = [...tiles].sort(([a, left], [b, right]) => {
      const first = previous?.get(a);
      const second = previous?.get(b);
      return (
         right.size - left.size ||
         (first?.y ?? 1) - (second?.y ?? 1) ||
         (first?.x ?? 1) - (second?.x ?? 1)
      );
   });
   let x = 0,
      y = 0,
      row = 0;
   for (const [, tile] of entries) {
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
   return { tiles, side: Math.max(width, y + row) };
}

/**
 * Decode an entity sheet or first square block frame, extending edges into its mip gutter.
 * @param context Shared atlas drawing context.
 * @param version Installed Java version.
 * @param key Texture name from the model.
 * @param tile Image-space tile origin and alpha classification.
 * @param signal Stops fetching or painting a superseded texture.
 * @param png Embedded square workshop sheet in base64, absent for native resources.
 * @returns A promise resolved after releasing the source bitmap.
 */
async function drawTile(
   context: CanvasRenderingContext2D,
   version: string,
   key: string,
   tile: Tile,
   signal?: AbortSignal,
   png?: string
) {
   let source: Blob;
   if (png) {
      source = new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], {
         type: 'image/png',
      });
   } else {
      const response = await fetch('/api/texture?' + new URLSearchParams({ version, key }), {
         signal,
      });
      if (!response.ok) throw new Error('No se pudo leer una textura de la instalación.');
      source = await response.blob();
   }
   const bitmap = await createImageBitmap(source);
   try {
      signal?.throwIfAborted();
      const { x, y, size } = tile;
      const stride = size + 2 * gutter;
      const side = Math.min(bitmap.width, bitmap.height);
      const sheet = key.startsWith('entity/');
      context.drawImage(
         bitmap,
         0,
         0,
         sheet ? bitmap.width : side,
         sheet ? bitmap.height : side,
         x,
         y,
         size,
         size
      );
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
 * Copy reusable tiles with their mip gutters and fetch only newly introduced textures.
 * @param version Java installation identifier.
 * @param models Resolved palette entries.
 * @param signal Cancels pending work when the draft is replaced or closed.
 * @param previous Decoded atlas from the same Java installation.
 * @param workshop Embedded sheets from the active snapshot.
 * @returns GPU texture, texels, normalized tile rectangles and guide resolution.
 */
export async function loadAtlas(
   version: string,
   models: Model[],
   signal?: AbortSignal,
   previous?: Atlas,
   workshop?: WorkshopPalette
) {
   signal?.throwIfAborted();
   const { tiles, side } = layout(models, true, previous?.tiles, workshop);
   const atlas = document.createElement('canvas');
   atlas.width = atlas.height = side;
   const context = atlas.getContext('2d', { willReadFrequently: true });
   if (!context) throw new Error('El navegador no pudo procesar las texturas.');
   context.imageSmoothingEnabled = false;
   const pending: Promise<void>[] = [];
   for (const [key, tile] of tiles) {
      const old = previous?.tiles.get(key);
      if (old && previous) {
         const span = tile.size + 2 * gutter;
         context.drawImage(
            previous.texture.image,
            Math.round(old.x * previous.side) - gutter,
            Math.round(old.y * previous.side) - gutter,
            span,
            span,
            tile.x - gutter,
            tile.y - gutter,
            span,
            span
         );
         continue;
      }
      pending.push(drawTile(context, version, key, tile, signal, workshop?.[key]?.png));
      if (pending.length === 8) await Promise.all(pending.splice(0));
   }
   await Promise.all(pending);
   signal?.throwIfAborted();
   const rgba = context.getImageData(0, 0, atlas.width, atlas.height).data;
   const texture = new CanvasTexture(atlas);
   texture.flipY = false;
   texture.magFilter = NearestFilter;
   texture.minFilter = NearestMipmapLinearFilter;
   return { texture, ...normalizeTiles(tiles, side, rgba) };
}

/** Classify partial alpha and convert pixel locations to normalized UVs in place.
 * @param tiles Pixel-space slots from layout.
 * @param side Square side length of the atlas in pixels.
 * @param rgba Row-major RGBA atlas pixels.
 * @returns Shared CPU texture sheet for the gallery, guide and MCP.
 */
export function normalizeTiles(tiles: Map<string, Tile>, side: number, rgba: Uint8ClampedArray) {
   for (const tile of tiles.values()) {
      for (let y = tile.y; y < tile.y + tile.size && !tile.translucent; y++) {
         for (let x = tile.x; x < tile.x + tile.size; x++) {
            const alpha = rgba[(y * side + x) * 4 + 3];
            if (alpha > 0 && alpha < 255) {
               tile.translucent = true;
               break;
            }
         }
      }
      tile.x /= side;
      tile.y /= side;
      tile.size /= side;
   }
   return { rgba, tiles, pixels, side };
}

export type Atlas = ReturnType<typeof normalizeTiles> & { texture: CanvasTexture };
