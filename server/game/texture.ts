import { UserError } from '../core/limits.ts';
import { record } from './json.ts';
import { resources, type Resources } from './resources.ts';

/**
 * Check a block or entity sprite against the selected JAR's permitted entries.
 * @param assets Local assets.
 * @param key Block-relative name or entity sprite path, without extension.
 * @returns PNG bytes or undefined if unavailable or outside this namespace.
 */
export function pixels(assets: Resources, key: string): Uint8Array | undefined {
   if (!/^[a-z0-9_/-]+$/.test(key)) return;
   const path = key.startsWith('entity/') ? key : 'block/' + key;
   return assets.files.get('assets/minecraft/textures/' + path + '.png');
}

/**
 * Follow a chain of model texture variables with bounded depth.
 * @param assets Installation containing the actual pixels.
 * @param variables Flattened texture assignments including object-valued sprite bindings.
 * @param reference Literal resource name, sprite binding or #variable.
 * @returns Texture key suitable for the viewer, if it exists in this version.
 */
export function resolveKey(
   assets: Resources,
   variables: Record<string, unknown>,
   reference: unknown
): string | undefined {
   for (let depth = 0; depth < 32; depth++) {
      if (record(reference)) reference = reference.sprite;
      if (typeof reference !== 'string') return;
      if (!reference.startsWith('#') && !Object.hasOwn(variables, reference)) {
         const key = reference.replace(/^(?:minecraft:)?block\//, '');
         return pixels(assets, key) && key;
      }
      reference = variables[reference.replace(/^#/, '')];
   }
}

/**
 * Read an original block or entity texture for local rendering.
 * @param version Exact installed release.
 * @param key Texture key previously resolved from the model.
 * @returns Unmodified PNG bytes from this version of Minecraft.
 */
export function texture(version: string, key: string): Uint8Array {
   const data = pixels(resources(version), key);
   if (!data) throw new UserError('La textura no está disponible en esta versión.');
   return data;
}
