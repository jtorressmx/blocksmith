import { UserError } from '../core/limits.ts';
import { index, type Entry } from './catalog.ts';
import { resources, type Resources } from './resources.ts';

export type State = {
   id: string;
   fields: Record<string, string>;
   entry: Entry;
   canonical: string;
};

/**
 * Parse a vanilla state and validate all overrides against this exact installation.
 * @param assets Resource set for the requested installation.
 * @param input Block id with optional namespace and bracketed property overrides.
 * @returns A normalized state, its catalog entry and its canonical palette key.
 */
export function parse(assets: Resources, input: string): State {
   const match =
      input.length <= 512 &&
      /^(?:minecraft:)?([a-z0-9_]+)(?:\[([a-z0-9_=,]+)\])?$/.exec(input.trim());
   if (!match) throw new UserError('Usa un ID de bloque como minecraft:oak_log[axis=y].');
   const [, id, overrides] = match;
   const entry = index(assets).get(id);
   if (!entry)
      throw new UserError(
         'El bloque ' + id + ' no está en Minecraft Java ' + assets.client.installation.id + '.'
      );
   const { info } = entry;
   const fields = { ...info.defaults };
   if (overrides) {
      const seen = new Set<string>();
      for (const assignment of overrides.split(',')) {
         const [key, value, extra] = assignment.split('=');
         if (!key || !value || extra !== undefined || seen.has(key)) {
            throw new UserError(
               'Usa una sola asignación nombre=valor por propiedad del bloque ' + id + '.'
            );
         }
         if (!Object.hasOwn(info.properties, key) || !info.properties[key].includes(value)) {
            throw new UserError('La propiedad ' + assignment + ' no es válida para ' + id + '.');
         }
         fields[key] = value;
         seen.add(key);
      }
   }
   const parts = Object.keys(fields)
      .sort()
      .map((key) => key + '=' + fields[key]);
   const canonical = info.id + (parts.length ? '[' + parts.join(',') + ']' : '');
   return { id, fields, entry, canonical };
}

/**
 * Produce a deterministic Litematica palette key including default properties.
 * @param version Exact installed Java release.
 * @param state Requested vanilla block id with optional properties.
 * @returns Full namespaced block state with sorted properties.
 */
export function normalize(version: string, state: string): string {
   return parse(resources(version), state).canonical;
}
