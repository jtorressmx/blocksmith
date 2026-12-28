import { CanvasTexture, NearestFilter, NearestMipmapLinearFilter, SRGBColorSpace } from 'three';

import type { Model } from '../../shared/types.ts';

const pixels = 16;
const gutter = 4;
const stride = pixels + 2 * gutter;

type Tile = { x: number; y: number; translucent: boolean };

/**
 * Decode the first square frame of a local texture, extending edges into its mip gutter.
 * @param context Shared atlas drawing context.
 * @param version Installed Java version.
 * @param key Texture name from the model.
 * @param tile Image-space tile origin and alpha classification.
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
      const { x, y } = tile;
      const side = Math.min(bitmap.width, bitmap.height);
      context.drawImage(bitmap, 0, 0, side, side, x, y, pixels, pixels);
      const atlas = context.canvas;
      context.drawImage(atlas, x, y, 1, pixels, x - gutter, y, gutter, pixels);
      context.drawImage(atlas, x + pixels - 1, y, 1, pixels, x + pixels, y, gutter, pixels);
      context.drawImage(atlas, x - gutter, y, stride, 1, x - gutter, y - gutter, stride, gutter);
      context.drawImage(
         atlas,
         x - gutter,
         y + pixels - 1,
         stride,
         1,
         x - gutter,
         y + pixels,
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
 * @param models Resolved face lists for the scene or guide.
 * @returns The GPU texture, source texels, tile locations and normalized tile width.
 */
export async function loadAtlas(version: string, models: Pick<Model, 'faces'>[]) {
   const keys = new Set<string>();
   for (const model of models) for (const face of model.faces) keys.add(face.texture);
   const columns = Math.max(1, Math.ceil(Math.sqrt(keys.size)));
   const atlas = document.createElement('canvas');
   atlas.width = atlas.height = columns * stride;
   const context = atlas.getContext('2d', { willReadFrequently: true });
   if (!context) throw new Error('El navegador no pudo procesar las texturas.');
   context.imageSmoothingEnabled = false;
   const tiles = new Map<string, Tile>();
   const pending: Promise<void>[] = [];
   for (const key of keys) {
      const tile = {
         x: (tiles.size % columns) * stride + gutter,
         y: Math.floor(tiles.size / columns) * stride + gutter,
         translucent: false,
      };
      tiles.set(key, tile);
      pending.push(drawTile(context, version, key, tile));
      if (pending.length === 8) await Promise.all(pending.splice(0));
   }
   await Promise.all(pending);
   const rgba = context.getImageData(0, 0, atlas.width, atlas.height).data;
   for (const tile of tiles.values()) {
      for (let y = tile.y; y < tile.y + pixels && !tile.translucent; y++) {
         for (let x = tile.x; x < tile.x + pixels; x++) {
            const alpha = rgba[(y * atlas.width + x) * 4 + 3];
            if (alpha > 0 && alpha < 255) {
               tile.translucent = true;
               break;
            }
         }
      }
      tile.x /= atlas.width;
      tile.y /= atlas.height;
   }
   const texture = new CanvasTexture(atlas);
   texture.flipY = false;
   texture.colorSpace = SRGBColorSpace;
   texture.magFilter = NearestFilter;
   texture.minFilter = NearestMipmapLinearFilter;
   return { texture, rgba, tiles, scale: pixels / atlas.width };
}

export type Atlas = Awaited<ReturnType<typeof loadAtlas>>;
