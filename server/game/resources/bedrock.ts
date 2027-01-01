import { z } from 'zod';

import type { BlockInfo, Installation } from '../../../shared/types.ts';
import { UserError } from '../../core/limits.ts';
import { dataFile, type Metadata, registry } from './registry.ts';
import { formatState } from '../states/state-key.ts';

const releases = new Map([
   ['bedrock:1.26.70', '26.1'],
   ['bedrock:1.26.30', '26.1'],
   ['bedrock:1.21.80', '1.21.5'],
]);
const permutation = z.object({
   name: z.string(),
   version: z.int().positive(),
   states: z.record(
      z.string(),
      z.union([
         z.object({ type: z.literal('byte'), value: z.literal([0, 1]) }),
         z.object({ type: z.literal('int'), value: z.int() }),
         z.object({ type: z.literal('string'), value: z.string() }),
      ])
   ),
});
type Fields = Record<string, string>;
export type Permutation = z.infer<typeof permutation> & { offset: number };
type NativeBlock = Pick<BlockInfo, 'properties' | 'defaults'> & {
   size: number;
   placement?: string;
};
export type BedrockCatalog = {
   installation: Extract<Installation, { edition: 'bedrock' }>;
   dictionary: Map<string, Metadata>;
   native: Map<string, NativeBlock>;
   variants: Map<string, Permutation>;
   forward: Map<string, Permutation>;
   reverse: Map<string, string>;
};
const catalogs = new Map<string, BedrockCatalog>();

/** Split a registry key, including namespaced Bedrock property names.
 * @param key Trusted mapping key with optional empty property list.
 * @returns Bare name and string state values.
 */
function split(key: string) {
   const [name, suffix] = key.slice(10).split('[');
   const fields: Fields = {};
   for (const pair of suffix?.slice(0, -1).split(',') ?? []) {
      if (!pair) continue;
      const [property, value] = pair.split('=');
      fields[property] = value;
   }
   return { name, fields };
}

/** Adapt new connection states added after the shared mapping table was published.
 * @param block Native dictionary for this exact release.
 * @param target Native properties from the earlier mapping.
 * @param fields Effective Blocksmith properties, including inferred connections.
 * @returns Nothing. Only properties actually present in the selected release are added.
 */
function connections(block: NativeBlock, target: Fields, fields: Fields): void {
   for (const key of Object.keys(block.properties)) {
      if (Object.hasOwn(target, key)) continue;
      if (key === 'minecraft:corner')
         target[key] = fields.shape === 'straight' ? 'none' : fields.shape;
      else target[key] = fields[key.replace(/^(?:minecraft:connection_|redstone_)/, '')];
   }
}

/** Match newer materials to an existing family with the same placement properties.
 * @param name Native identifier absent from the shared translation table.
 * @returns A source material and its replacement, or undefined for an unknown family.
 */
function family(name: string): [string, string] | undefined {
   if (name.includes('poplar'))
      return ['spruce', name.match(/(?:red_|orange_|yellow_)?poplar/)?.[0] ?? 'poplar'];
   if (name.endsWith('_stairs')) return ['oak', name.slice(0, -7)];
   if (name.endsWith('_slab')) return ['oak', name.slice(0, -5)];
   if (name.endsWith('_wall')) return ['cobblestone', name.slice(0, -5)];
   if (name === 'calcite_pillar') return ['quartz', 'calcite'];
}

/** Translate newer native permutations missing from the bundled cross-edition table.
 * @param name Bare native identifier.
 * @param fields Complete, typed-as-text Bedrock permutation.
 * @returns Canonical placement fields, or undefined when the block needs another mapping.
 */
function extraFields(name: string, fields: Fields): Fields | undefined {
   const facing = fields['minecraft:cardinal_direction'];
   switch (name) {
      case 'straw_bed':
         return {
            facing,
            part: fields.head_piece_bit === 'true' ? 'head' : 'foot',
            occupied: fields.occupied_bit,
         };
      case 'brittle_ice':
         return { age: fields.age };
      case 'shelf_mushroom':
         return { facing, age: fields.growth };
      case 'dried_ghast':
         return { facing, hydration: fields.rehydration_level };
      case 'ice_crystal':
         return { facing: fields['minecraft:block_face'] };
      case 'icicle':
         return {
            attached: fields.attached_bit,
            thickness:
               fields.dripstone_thickness === 'merge' ? 'tip_merge' : fields.dripstone_thickness,
            vertical_direction: fields.hanging === 'true' ? 'down' : 'up',
         };
   }
}

/** Build a bidirectional index from the shipped Bedrock permutations and placement rules.
 * @param id Qualified ID of a supported Bedrock release.
 * @param schema Java dictionary defining Blocksmith's shared placement vocabulary.
 * @returns Only states with a real target permutation. Native ordering indexes collision boxes.
 */
function buildCatalog(id: string, schema: string): BedrockCatalog {
   const source = registry(schema);
   const translations = z.record(z.string(), z.string()).parse(dataFile(id, 'blocksJ2B'));
   const states = permutation.array().nonempty().parse(dataFile(id, 'blockStates'));
   const native = new Map<string, NativeBlock>();
   const variants = new Map<string, Permutation>();
   for (const entry of states) {
      const { name, states } = entry;
      let block = native.get(name);
      if (!block) {
         block = { defaults: {}, properties: {}, size: 0 };
         native.set(name, block);
      }
      const fields: Fields = {};
      for (const [key, tag] of Object.entries(states)) {
         const value = String(tag.type === 'byte' ? Boolean(tag.value) : tag.value);
         const options = (block.properties[key] ??= []);
         if (!options.includes(value)) options.push(value);
         fields[key] = value;
      }
      variants.set(formatState(name, fields), { ...entry, offset: block.size++ });
   }
   const sulfur = native.get('potent_sulfur');
   if (sulfur)
      source.set('potent_sulfur', {
         defaults: { potent_sulfur_state: 'dry' },
         properties: sulfur.properties,
         transparent: false,
         filter: 15,
      });
   const dictionary = new Map<string, Metadata>();
   const forward = new Map<string, Permutation>();
   const reverse = new Map<string, string>();
   const ranks = new Map<string, number>();
   const families = new Map<string, [string, string][]>();
   const best = new Map<string, number>();

   /** Register a translation only when its native permutation exists.
    * @param input Namespaced Blocksmith state.
    * @param output Namespaced Bedrock state.
    * @param metadata Normalized placement domains and rendering hints.
    * @returns Nothing. Prefer the least modified default for ambiguous reverse mappings.
    */
   function register(input: string, output: string, metadata: Metadata) {
      const { name, fields } = split(input);
      const target = split(output);
      const block = native.get(target.name);
      if (!block || target.name === 'unknown' || target.name === 'air') return;
      connections(block, target.fields, fields);
      const key = formatState(target.name, target.fields);
      const entry = variants.get(key);
      if (!entry) return;
      dictionary.set(name, metadata);
      const canonical = input.replace(/\[\]$/, '');
      forward.set(canonical, entry);
      const changes = Object.entries(fields).filter(([k, value]) => metadata.defaults[k] !== value);
      const score =
         changes.length +
         (name.startsWith('potted_') || (name.endsWith('_bed') && name !== 'red_bed') ? 10 : 0);
      if (score < (best.get(target.name) ?? Infinity)) {
         best.set(target.name, score);
         block.defaults = target.fields;
         block.placement = formatState(name, Object.fromEntries(changes));
      }
      if (score < (ranks.get(key) ?? Infinity)) {
         ranks.set(key, score);
         reverse.set(key, canonical);
      }
   }

   for (const [input, output] of Object.entries(translations)) {
      const name = input.slice(10).split('[')[0];
      const metadata =
         source.get(name) ??
         source.get(
            name === 'sulfur_spike'
               ? 'pointed_dripstone'
               : name.endsWith('_stairs')
                 ? 'stone_stairs'
                 : name.endsWith('_slab')
                   ? 'oak_slab'
                   : name.endsWith('_wall')
                     ? 'cobblestone_wall'
                     : 'stone'
         );
      if (!metadata) continue;
      register(input, output, metadata);
      const entries = families.get(name) ?? [];
      entries.push([input, output]);
      families.set(name, entries);
   }
   const snow = dictionary.get('snow');
   const covered = native.get('snow_layer')?.properties.covered_bit;
   if (snow && covered) {
      const metadata = {
         ...snow,
         properties: { ...snow.properties, covered_bit: covered },
         defaults: { ...snow.defaults, covered_bit: 'false' },
      };
      for (const layers of snow.properties.layers)
         for (const covered_bit of covered)
            register(
               formatState('minecraft:snow', { layers, covered_bit }),
               formatState('minecraft:snow_layer', {
                  height: String(Number(layers) - 1),
                  covered_bit,
               }),
               metadata
            );
   }
   const additions: Record<string, Fields> = {
      straw_bed: { facing: 'north', part: 'foot', occupied: 'false' },
      brittle_ice: { age: '0' },
      shelf_mushroom: { facing: 'north', age: '0' },
      dried_ghast: { facing: 'north', hydration: '0', waterlogged: 'false' },
      ice_crystal: { facing: 'up', waterlogged: 'false' },
      icicle: {
         attached: 'false',
         thickness: 'tip',
         vertical_direction: 'up',
         waterlogged: 'false',
      },
   };
   for (const [name, defaults] of Object.entries(additions)) {
      if (!native.has(name) || dictionary.has(name)) continue;
      const properties: Metadata['properties'] = {};
      const metadata: Metadata = {
         properties,
         defaults,
         transparent: name === 'brittle_ice',
         filter: name === 'brittle_ice' ? 1 : 0,
      };
      for (const [key, entry] of variants) {
         if (entry.name !== name) continue;
         const fields = extraFields(name, split('minecraft:' + key).fields);
         if (!fields) continue;
         for (const [field, value] of Object.entries(fields)) {
            const values = (properties[field] ??= []);
            if (!values.includes(value)) values.push(value);
         }
         if (defaults.waterlogged) {
            properties.waterlogged = ['true', 'false'];
            register(
               formatState('minecraft:' + name, { ...fields, waterlogged: 'true' }),
               'minecraft:' + key,
               metadata
            );
         }
         register(
            formatState('minecraft:' + name, { ...defaults, ...fields }),
            'minecraft:' + key,
            metadata
         );
      }
   }
   for (const [name, block] of native) {
      if (block.placement || dictionary.has(name) || name.includes('_double_slab')) continue;
      const prototype = family(name);
      if (prototype) {
         const [base, replacement] = prototype;
         const reference = name.replace(replacement, base).replace('_standing_sign', '_sign');
         const metadata = source.get(reference);
         if (!metadata) continue;
         for (const [input, output] of families.get(reference) ?? [])
            register(input.replace(base, replacement), output.replace(base, replacement), metadata);
      } else if (
         !Object.keys(block.properties).length &&
         /^(?:allow|deny|border_block|glowingobsidian|invisible_bedrock|(?:chiseled_|polished_|packed_ice_|snow_)\w+|brittle_ice|red_shrub)$/.test(
            name
         )
      ) {
         const key = 'minecraft:' + name;
         register(key, key, { defaults: {}, properties: {}, transparent: false, filter: 15 });
      }
   }
   return {
      installation: {
         edition: 'bedrock',
         id,
         release: id.slice(8),
         source: 'minecraft-data',
         count: dictionary.size,
         blockVersion: states[0].version,
      },
      dictionary,
      native,
      variants,
      forward,
      reverse,
   };
}

/** Get the immutable registry for a supported release.
 * @param version Project version key, including its edition prefix.
 * @returns A cached Bedrock registry or undefined for Java and unknown versions.
 */
export function bedrock(version: string): BedrockCatalog | undefined {
   const schema = releases.get(version);
   if (!schema) return;
   let catalog = catalogs.get(version);
   if (!catalog) {
      catalog = buildCatalog(version, schema);
      catalogs.set(version, catalog);
   }
   return catalog;
}

/** List supported offline Bedrock targets independently of local Java clients. No inputs.
 * @returns Public metadata in descending release order.
 */
export function bedrockInstallations() {
   return Array.from(releases.keys()).flatMap((id) => bedrock(id)?.installation ?? []);
}

/** Resolve a shared placement to its typed Bedrock palette entry.
 * @param catalog Registry of the selected release.
 * @param state Complete canonical Blocksmith state.
 * @returns Native state, rejecting unsupported combinations before persistence or export.
 */
export function nativeState(catalog: BedrockCatalog, state: string): Permutation {
   const result = catalog.forward.get(state);
   if (!result)
      throw new UserError(
         'Estado no compatible con Bedrock ' + catalog.installation.release + ': ' + state
      );
   return result;
}

/** Describe the native equivalent of a default placement for discovery tools.
 * @param catalog Registry selected by the project.
 * @param id Shared bare placement identifier.
 * @param fields Normalized placement defaults.
 * @returns Native ID, property domains and corresponding default values.
 */
export function nativeInfo(catalog: BedrockCatalog, id: string, fields: Fields) {
   const { name, states } = nativeState(catalog, formatState('minecraft:' + id, fields));
   const defaults: Fields = {};
   for (const [key, tag] of Object.entries(states))
      defaults[key] = String(tag.type === 'byte' ? Boolean(tag.value) : tag.value);
   return {
      id: 'minecraft:' + name,
      properties: catalog.native.get(name)?.properties ?? {},
      defaults,
   };
}

/** Convert typed native tags into the string values used by the release catalog.
 * @param catalog Selected Bedrock registry.
 * @param name Bare native ID.
 * @param states Little-endian NBT state tags.
 * @returns Native properties with booleans distinguished from integer states.
 */
export function bedrockFields(
   catalog: BedrockCatalog,
   name: string,
   states: Record<string, string | number>
) {
   const native = catalog.native.get(name);
   const fields: Fields = {};
   for (const [key, value] of Object.entries(states)) {
      const domain =
         native && Object.hasOwn(native.properties, key) ? native.properties[key] : undefined;
      fields[key] = String(
         domain?.includes('true') && (value === 0 || value === 1) ? Boolean(value) : value
      );
   }
   return fields;
}

/** Resolve Bedrock property names and IDs into the shared placement vocabulary.
 * @param catalog Registry of the selected release.
 * @param name Bare Bedrock ID.
 * @param properties Native overrides represented as strings.
 * @returns Normalized state or an error for unmapped native data.
 */
export function fromBedrock(catalog: BedrockCatalog, name: string, properties: Fields): string {
   const block = catalog.native.get(name);
   const key = formatState(name, { ...block?.defaults, ...properties });
   const result =
      catalog.reverse.get(key) ??
      (/^(?:water|lava)\[liquid_depth=\d+\]$/.test(key)
         ? catalog.reverse.get('flowing_' + key)
         : undefined);
   if (!result) throw new UserError('Estado de Bedrock no compatible: ' + key);
   return result;
}

/** Resolve a partial native edit without pinning unrelated defaults such as stair corners.
 * @param catalog Target block registry.
 * @param id Bare Bedrock identifier.
 * @param overrides Properties explicitly supplied by the editor.
 * @returns A shared placement with only the required and expressly constrained properties.
 */
export function bedrockInput(catalog: BedrockCatalog, id: string, overrides: Fields): string {
   const keys = Object.keys(overrides);
   const placement = catalog.native.get(id)?.placement;
   if (!keys.length && placement) return placement;
   const { name, fields } = split(fromBedrock(catalog, id, overrides));
   const info = catalog.dictionary.get(name);
   if (!info) throw new UserError('Bloque de Bedrock no compatible: ' + id);
   const input: Fields = {};
   for (const [key, value] of Object.entries(fields)) {
      // A default is explicit only when varying it would change a supplied native property.
      if (
         value !== info.defaults[key] ||
         info.properties[key].some((other) => {
            if (other === value) return false;
            const state = formatState('minecraft:' + name, { ...fields, [key]: other });
            const alternative = catalog.forward.get(state);
            return keys.some((field) => {
               const tag = alternative?.states[field];
               return (
                  !tag ||
                  String(tag.type === 'byte' ? Boolean(tag.value) : tag.value) !== overrides[field]
               );
            });
         })
      )
         input[key] = value;
   }
   return formatState(name, input);
}
