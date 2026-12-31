import { versionLabel } from '../../../shared/versions.ts';
import { UserError } from '../../core/limits.ts';
import { bedrockInput, nativeState } from '../resources/bedrock.ts';
import { index, type Entry } from '../resources/catalog.ts';
import { resources, type Resources } from '../resources/resources.ts';
import { formatState } from './state-key.ts';

export { formatState } from './state-key.ts';

export type State = {
   id: string;
   fields: Record<string, string>;
   explicit: Record<string, string>;
   entry: Entry;
   canonical: string;
};

/**
 * Parse a vanilla state and validate all overrides against this exact installation.
 * @param assets Resource set with the selected edition's state definitions.
 * @param input Block id with optional namespace and bracketed property overrides.
 * @returns A normalized state, its catalog entry and its canonical palette key.
 */
export function parse(assets: Resources, input: string): State {
   const match =
      input.length <= 512 &&
      /^(?:minecraft:)?([a-z0-9_]+)(?:\[([a-z0-9_:=,]+)\])?$/.exec(input.trim());
   if (!match) throw new UserError('Usa un ID de bloque como minecraft:oak_log[axis=y].');
   const [, requested, overrides] = match;
   const id =
      requested === 'snow_layer' && (!assets.bedrock || /(?:^|,)layers=/.test(overrides ?? ''))
         ? 'snow'
         : requested;
   const entry = index(assets).get(id);
   const explicit: State['explicit'] = {};
   if (overrides) {
      for (const assignment of overrides.split(',')) {
         const [key, value, extra] = assignment.split('=');
         if (!key || !value || extra !== undefined || Object.hasOwn(explicit, key)) {
            throw new UserError(
               'Usa una sola asignación nombre=valor por propiedad del bloque ' + id + '.'
            );
         }
         if (!/^(?:minecraft:)?[a-z0-9_]+$/.test(key) || key === '__proto__')
            throw new UserError('Nombre de propiedad no válido.');
         explicit[key] = value;
      }
   }
   const invalid = Object.entries(explicit).find(
      ([key, value]) =>
         !entry ||
         !Object.hasOwn(entry.info.properties, key) ||
         !entry.info.properties[key].includes(value)
   );
   if (!entry || invalid) {
      if (assets.bedrock?.native.has(id))
         return parse(assets, bedrockInput(assets.bedrock, id, explicit));
      if (invalid && entry)
         throw new UserError(
            'La propiedad ' + invalid.join('=') + ' no es válida para ' + id + '.'
         );
      throw new UserError(
         'El bloque ' + id + ' no está en Minecraft ' + versionLabel(assets.version) + '.'
      );
   }
   const fields = { ...entry.info.defaults, ...explicit };
   if (
      fields.waterlogged === 'true' &&
      !explicit.lit &&
      /(?:^|_)(?:campfire|candle)$/.test(id) &&
      fields.lit
   )
      fields.lit = 'false';
   const canonical = formatState(entry.info.id, fields);
   if (assets.bedrock) nativeState(assets.bedrock, canonical);
   return { id, fields, entry, explicit, canonical };
}

/**
 * Produce a deterministic Blocksmith palette key including default properties.
 * @param version Selected Minecraft registry.
 * @param state Requested vanilla block id with optional properties.
 * @returns Full namespaced block state with sorted properties.
 */
export function normalize(version: string, state: string): string {
   return parse(resources(version), state).canonical;
}
