import type { Build, CollisionBox, Face, Model } from '../../../shared/types.ts';

/**
 * Check finite coordinates before using them in GPU buffers.
 * @param points Unknown coordinate array.
 * @param size Number of components per coordinate.
 * @returns Whether all four corners are valid.
 */
function corners(points: unknown, size: number) {
   if (!Array.isArray(points) || points.length !== 4) return false;
   for (const point of points) {
      if (!Array.isArray(point) || point.length !== size || !point.every(Number.isFinite))
         return false;
   }
   return true;
}

/**
 * Validate geometry and optional shading properties for solid and fluid quads.
 * @param face JSON value from the local model resolver.
 * @returns Whether the value can be meshed.
 */
function isFace(face: unknown): face is Face {
   return (
      typeof face === 'object' &&
      face !== null &&
      'vertices' in face &&
      corners(face.vertices, 3) &&
      'uv' in face &&
      corners(face.uv, 2) &&
      'texture' in face &&
      typeof face.texture === 'string' &&
      (!('fluid' in face) ||
         face.fluid === 'water' ||
         face.fluid === 'lava' ||
         face.fluid === 'waterlogged') &&
      (!('tint' in face) || Number.isFinite(face.tint)) &&
      (!('moving' in face) || typeof face.moving === 'boolean') &&
      (!('shade' in face) || typeof face.shade === 'boolean') &&
      (!('ambientOcclusion' in face) || typeof face.ambientOcclusion === 'boolean') &&
      (!('light' in face) || lightLevel(face.light)) &&
      (!('cull' in face) ||
         (Array.isArray(face.cull) && face.cull.length === 3 && face.cull.every(Number.isFinite)))
   );
}

/** Check a discrete Java light level.
 * @param value Untrusted palette field.
 * @returns Whether the value fits one four-bit channel.
 */
function lightLevel(value: unknown): value is number {
   return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 15;
}

/**
 * Validate local collision bounds before using them for navigation.
 * @param box Untrusted tuple from the model service.
 * @returns Whether the tuple has six finite coordinates.
 */
function isBox(box: unknown): box is CollisionBox {
   return Array.isArray(box) && box.length === 6 && box.every(Number.isFinite);
}

/**
 * Validate collision, light levels and optional face masks even for invisible blocks.
 * @param model Parsed service response.
 * @returns Whether the model can be rendered.
 */
function isModel(model: unknown): model is Model {
   return (
      typeof model === 'object' &&
      model !== null &&
      'opaque' in model &&
      typeof model.opaque === 'boolean' &&
      'emission' in model &&
      lightLevel(model.emission) &&
      'filter' in model &&
      lightLevel(model.filter) &&
      (!('lightMask' in model) ||
         (typeof model.lightMask === 'number' &&
            Number.isInteger(model.lightMask) &&
            model.lightMask >= 0 &&
            model.lightMask <= 0xffffff)) &&
      'collision' in model &&
      Array.isArray(model.collision) &&
      model.collision.every(isBox) &&
      'faces' in model &&
      Array.isArray(model.faces) &&
      model.faces.every(isFace)
   );
}

/**
 * Resolve palette states in bounded batches, preserving the original indices.
 * @param build Palette request including any isolated material previews.
 * @param build.version Installed Java release.
 * @param build.palette Ordered states to resolve.
 * @param signal Optional cancellation of the remaining palette batches.
 * @returns The version-specific models in palette order.
 */
export async function loadModels(build: Pick<Build, 'version' | 'palette'>, signal?: AbortSignal) {
   const models: Model[] = [];
   for (let start = 0; start < build.palette.length; start += 512) {
      const states = build.palette.slice(start, start + 512);
      const response = await fetch('/api/models', {
         signal,
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ version: build.version, states }),
      });
      if (!response.ok) throw new Error('No se pudieron leer los modelos de esta versión.');
      const batch: unknown = await response.json();
      signal?.throwIfAborted();
      if (!Array.isArray(batch) || batch.length !== states.length || !batch.every(isModel)) {
         throw new Error('Los modelos de bloques están incompletos.');
      }
      models.push(...batch);
   }
   return models;
}
