import { CanvasTexture, NearestFilter, NearestMipmapLinearFilter } from 'three';

import type { TexturePattern, TextureSize } from '@shared/texture-patterns.ts';

/** Parameters sent to the procedural texture HTTP endpoint. */
export interface GeneratedTextureParams {
   pattern: TexturePattern;
   base: string;
   accent?: string;
   noise?: number;
   alpha?: number;
   size?: TextureSize;
   seed?: number;
}

/**
 * Build the query string for a procedural texture fetch.
 * @param params Pattern, colors and optional noise amount.
 * @returns URL-encoded parameter string without a leading `?`.
 */
function query(params: GeneratedTextureParams): string {
   const q = new URLSearchParams({ pattern: params.pattern, base: params.base });
   if (params.accent) q.set('accent', params.accent);
   if (params.noise !== undefined) q.set('noise', String(params.noise));
   if (params.alpha !== undefined) q.set('alpha', String(params.alpha));
   if (params.size !== undefined) q.set('size', String(params.size));
   if (params.seed !== undefined) q.set('seed', String(params.seed));
   return q.toString();
}

/**
 * Fetch a procedural texture from the server and decode it as an ImageBitmap.
 * @param params Generation parameters matching the server endpoint.
 * @param signal Optional abort signal to cancel the fetch.
 * @returns A decoded bitmap ready for canvas or GPU upload.
 */
export async function fetchGeneratedBitmap(
   params: GeneratedTextureParams,
   signal?: AbortSignal
): Promise<ImageBitmap> {
   const response = await fetch('/api/texture-gen?' + query(params), { signal });
   if (!response.ok) throw new Error('No se pudo generar la textura procedural.');
   return createImageBitmap(await response.blob());
}

/**
 * Load a procedural texture as a Three.js CanvasTexture matching the atlas filter settings.
 *
 * The returned texture uses nearest-pixel sampling and nearest mipmap filtering, consistent
 * with the block atlas in `atlas.ts`. Dispose of it when the preview is removed.
 *
 * @param params Generation parameters.
 * @param signal Optional abort signal.
 * @returns A GPU-ready texture with Minecraft-style pixel filtering.
 */
export async function loadGeneratedTexture(
   params: GeneratedTextureParams,
   signal?: AbortSignal
): Promise<CanvasTexture> {
   const bitmap = await fetchGeneratedBitmap(params, signal);
   const canvas = document.createElement('canvas');
   canvas.width = bitmap.width;
   canvas.height = bitmap.height;
   try {
      const context = canvas.getContext('2d');
      if (!context) throw new Error('El navegador no pudo procesar la textura generada.');
      context.drawImage(bitmap, 0, 0);
   } finally {
      bitmap.close();
   }
   const texture = new CanvasTexture(canvas);
   texture.flipY = false;
   texture.magFilter = NearestFilter;
   texture.minFilter = NearestMipmapLinearFilter;
   return texture;
}
