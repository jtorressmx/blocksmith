import type { Build, Face, Model } from '../../shared/types.ts';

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
 * Validate the geometry and optional shading properties of a resolved quad.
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
      (!('tint' in face) || Number.isFinite(face.tint)) &&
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
 * Validate a palette entry including light properties and six optional four-bit face masks.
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
      'faces' in model &&
      Array.isArray(model.faces) &&
      model.faces.every(isFace)
   );
}

/**
 * Resolve palette states in bounded batches, preserving the original indices.
 * @param build Project containing the installation version and palette.
 * @returns The version-specific models in palette order.
 */
export async function loadModels(build: Build) {
   const models: Model[] = [];
   for (let start = 0; start < build.palette.length; start += 512) {
      const states = build.palette.slice(start, start + 512);
      const response = await fetch('/api/models', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ version: build.version, states }),
      });
      if (!response.ok) throw new Error('No se pudieron leer los modelos de esta versión.');
      const batch: unknown = await response.json();
      if (!Array.isArray(batch) || batch.length !== states.length || !batch.every(isModel)) {
         throw new Error('Los modelos de bloques están incompletos.');
      }
      models.push(...batch);
   }
   return models;
}
