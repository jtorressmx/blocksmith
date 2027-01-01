import { strFromU8, unzipSync } from 'fflate';
import { parse, type ParseError } from 'jsonc-parser';
import { z } from 'zod';

import type { BedrockRelease } from '../../../../../shared/mod-releases.ts';
import type { Resource } from '../schema.ts';
import type { Entry } from './schema.ts';

const record = z.record(z.string(), z.unknown());
const named = z.object({ name: z.string() });
const parameter = z.object({
   name: z.string().optional(),
   type: z.string().optional(),
   default: z.unknown().optional(),
});
const doc = parameter.extend({
   get nodes(): z.ZodOptional<z.ZodArray<typeof doc>> {
      return z.array(doc).optional();
   },
});
const method = named.extend({
   arguments: z.array(named.extend({ type: named })).optional(),
   return_type: named.optional(),
   type: named.optional(),
   call_privilege: named.array().optional(),
   get_privilege: named.array().optional(),
   set_privilege: named.array().optional(),
});
const group = named.extend({
   functions: method.array().optional(),
   constants: method.array().optional(),
   properties: method.array().optional(),
});
const apiModule = z.object({
   classes: group.array(),
   enums: group.array(),
   objects: method.array(),
   constants: method.array(),
   type_aliases: named.array(),
   errors: group.array(),
   functions: method.array(),
   interfaces: group.array(),
});

/** Derive searchable identifiers, relationships and parameter facts from the pinned samples.
 * @param release Stable module versions for the cross-check.
 * @param archive Verified minimal release, used only during the build.
 * @param resources MIT registry data to supplement with version-specific identifiers.
 * @param api Declarations to cross-check against engine metadata.
 * @returns Nothing. No media, example implementations or prose are copied.
 */
export function indexSamples(
   release: BedrockRelease,
   archive: Uint8Array,
   resources: Resource[],
   api: Entry[]
) {
   const files = unzipSync(archive, {
      filter: (e) =>
         e.name.endsWith('.json') && /^(metadata|behavior_pack|resource_pack)\//.test(e.name),
   });
   const paths = Object.keys(files).sort();
   /** Decode an official JSON or JSONC resource without executing scripts.
    * @param path Fixed path in the verified build.
    * @returns Parsed data, subject to validation by the consumer.
    */
   function read(path: string): unknown {
      const errors: ParseError[] = [];
      const value: unknown = parse(strFromU8(files[path]), errors, { allowTrailingComma: true });
      if (errors.length) throw Error('Invalid JSON in ' + path);
      return value;
   }
   const meta = 'metadata/';
   const molang = z
      .object({ queries: named.passthrough().array(), math_functions: named.passthrough().array() })
      .parse(read(meta + 'molang_modules/mojang-molang-queries.json'));
   for (const m of [...molang.queries, ...molang.math_functions]) {
      resources.push({
         registry: 'molang',
         id: m.name,
         source: 'molang_modules',
         details: {
            minArgs: m.min_args,
            maxArgs: m.max_args,
            returns: m.return_type,
            ranges: m.version_ranges,
         },
      });
   }
   const commands = z
      .object({
         commands: named
            .extend({
               aliases: named.array(),
               permission_level: z.number(),
               requires_cheats: z.boolean(),
               overloads: z.array(
                  z.object({
                     params: z.array(
                        named.extend({ is_optional: z.boolean(), type: named.passthrough() })
                     ),
                  })
               ),
            })
            .array(),
         command_enums: named.extend({ values: z.array(z.object({ value: z.unknown() })) }).array(),
      })
      .parse(read(meta + 'command_modules/mojang-commands.json'));
   for (const c of commands.commands)
      resources.push({
         registry: 'command',
         id: c.name,
         source: 'command_modules',
         details: {
            aliases: c.aliases.map((a) => a.name),
            permission: c.permission_level,
            cheats: c.requires_cheats,
            overloads: c.overloads.map((o) => o.params.map((p) => [p.name, p.type, p.is_optional])),
         },
      });
   for (const c of commands.command_enums)
      for (let i = 0; i < Math.max(1, c.values.length); i += 80)
         resources.push({
            registry: 'command_enum',
            id: c.name,
            source: 'command_modules',
            details: {
               offset: i,
               total: c.values.length,
               values: c.values.slice(i, i + 80).map((v) => v.value),
            },
         });
   const blocks = z
      .object({
         data_items: named.extend({ properties: named.array().optional() }).array(),
         block_properties: named
            .extend({ type: z.string(), values: z.array(z.object({ value: z.unknown() })) })
            .array(),
      })
      .parse(read(meta + 'vanilladata_modules/mojang-blocks.json'));
   const native = new Map(resources.filter((r) => r.registry === 'block').map((r) => [r.id, r]));
   for (const b of blocks.data_items) {
      const row = native.get(b.name);
      if (!row) throw Error('Missing block ' + b.name);
      row.references = b.properties?.map((p) => p.name);
      native.delete(b.name);
   }
   if (native.size) throw Error('Unexpected blocks');
   for (const b of blocks.block_properties)
      resources.push({
         registry: 'block_state',
         id: b.name,
         source: 'vanilladata_modules',
         details: { type: b.type, values: b.values.map((v) => v.value) },
      });
   const sources = new Map<string, string[]>();
   const components = new Map<string, Map<string, unknown>>();
   /** Merge component fields from schema references, documentation indexes and sample entities.
    * @param family Registry context.
    * @param id Native component identifier.
    * @param fields Parameter names or types.
    * @param schema Optional matching versioned schema ID.
    * @returns Nothing.
    */
   function component(family: string, id: string, fields: [string, unknown][], schema?: string) {
      const native = /^minecraft:[a-z0-9_.-]+/.exec(id)?.[0];
      if (!native) return;
      const key = family + '/' + native;
      if (schema) sources.set(key, [...(sources.get(key) ?? []), schema]);
      const values = components.get(key) ?? new Map<string, unknown>();
      components.set(key, values);
      for (const [k, v] of fields) if (v !== undefined || !values.has(k)) values.set(k, v ?? null);
   }
   for (const path of paths) {
      if (path.startsWith(meta + 'json_schemas/')) {
         const s = z
            .object({
               properties: record.optional(),
               required: z.string().array().optional(),
               type: z.unknown().optional(),
            })
            .parse(read(path));
         const fields = Object.entries(s.properties ?? {}).map(([k, v]): [string, unknown] => [
            k,
            record.safeParse(v).data?.type,
         ]);
         const id = path.slice('metadata/json_schemas/'.length, -5);
         resources.push({
            registry: 'schema',
            id,
            source: 'json_schemas',
            details: { fields: Object.fromEntries(fields), required: s.required, type: s.type },
         });
         const match = path.match(
            /server\/(entity|block|item)\/[^/]+\/(?:.* )?minecraft_(.+)\.json$/
         );
         if (match) component(match[1], 'minecraft:' + match[2], fields, id);
      } else if (path.startsWith(meta + 'doc_modules/')) {
         const family = path
            .slice('metadata/doc_modules/'.length, -5)
            .replace(/^blocks$/, 'block')
            .replace(/^entities$/, 'entity');
         const pending = doc.parse(read(path)).nodes ?? [];
         for (const n of pending) {
            if (family === 'particles' && n.name?.startsWith('minecraft:'))
               resources.push({ registry: 'particle_example', id: n.name, source: 'doc_modules' });
            else if (family === 'addons' && n.name?.startsWith('minecraft:'))
               resources.push({ registry: 'auxiliary_id', id: n.name, source: 'doc_modules' });
            else if (n.name?.startsWith('minecraft:'))
               component(
                  family,
                  n.name,
                  (n.nodes ?? []).flatMap((c) => (c.name ? [[c.name, c.type]] : []))
               );
            if (n.name === 'Filters')
               for (const f of n.nodes ?? [])
                  if (f.name)
                     resources.push({ registry: 'filter', id: f.name, source: 'doc_modules' });
            pending.push(...(n.nodes ?? []));
         }
      } else if (path.startsWith(meta + 'script_modules/')) {
         const id = path.slice('metadata/script_modules/'.length, -5);
         resources.push({
            registry: 'script_module',
            id,
            source: 'script_modules',
            details: { beta: id.includes('-beta'), binding: id.includes('-bindings') },
         });
      } else if (path === 'resource_pack/sounds/sound_definitions.json') {
         const sounds = z.object({ sound_definitions: record }).parse(read(path));
         for (const id of Object.keys(sounds.sound_definitions))
            resources.push({ registry: 'sound_event', id, source: 'resource_pack' });
      } else if (path.startsWith('behavior_pack/') || path.startsWith('resource_pack/')) {
         const [source, area] = path.split('/');
         if (!path.includes('/', source.length + 1)) continue;
         const registry =
            area === 'recipes'
               ? 'recipe'
               : area === 'loot_tables'
                 ? 'loot_table'
                 : area === 'particles'
                   ? 'particle'
                   : source + '/' + area;
         const name = path.slice(source.length + area.length + 2, -5);
         let id = name,
            references: string[] | undefined;
         if (
            source === 'resource_pack' &&
            [
               'animations',
               'animation_controllers',
               'render_controllers',
               'textures',
               'models',
            ].includes(area)
         ) {
            const file = read(path);
            if (Array.isArray(file)) {
               const keys = z
                  .array(z.union([z.string(), z.object({ atlas_tile: z.string() })]))
                  .parse(file);
               for (const k of keys)
                  resources.push({
                     registry: typeof k === 'string' ? 'texture_path' : 'texture_key',
                     id: typeof k === 'string' ? k : k.atlas_tile,
                     name,
                     source,
                  });
               resources.push({ registry, id, name, source });
               continue;
            }
            const data = record.parse(file);
            const group = record.safeParse(data[area === 'textures' ? 'texture_data' : area]).data;
            references = group
               ? Object.keys(group)
               : Object.keys(data).filter((k) => k.startsWith('geometry.'));
            if (area === 'models' && Array.isArray(data['minecraft:geometry'])) {
               for (const g of data['minecraft:geometry']) {
                  const desc = record.safeParse(record.safeParse(g).data?.description).data;
                  if (typeof desc?.identifier === 'string') references.push(desc.identifier);
               }
            }
            if (references.length) {
               const ids = references;
               references = undefined;
               const category =
                  area === 'textures'
                     ? 'texture_key'
                     : area === 'models'
                       ? 'geometry'
                       : area.slice(0, -1);
               for (const identifier of ids)
                  resources.push({ registry: category, id: identifier, name, source });
            }
         }
         if (source === 'behavior_pack' || ['particles', 'entity', 'attachables'].includes(area)) {
            const data = record.parse(read(path));
            const def = record.safeParse(
               Object.entries(data).find(
                  ([k]) => k.startsWith('minecraft:') || k === 'particle_effect'
               )?.[1]
            ).data;
            const identifier = record.safeParse(def?.description).data?.identifier;
            if (typeof identifier === 'string') id = identifier;
            const refs = new Set(strFromU8(files[path]).match(/minecraft:[a-z0-9_.-]+/g));
            refs.delete(id);
            references = [...refs];
            if (def && ['entities', 'items', 'blocks', 'particles'].includes(area)) {
               const family = area === 'entities' ? 'entity' : area.slice(0, -1);
               for (const [k, v] of Object.entries(record.safeParse(def.components).data ?? {}))
                  component(
                     family,
                     k,
                     Object.keys(record.safeParse(v).data ?? {}).map((prop) => [prop, undefined])
                  );
            }
         }
         resources.push({ registry, id, name, source, references });
      }
   }
   for (const [key, fields] of components) {
      const [family, id] = key.split('/');
      resources.push({
         registry: 'component',
         id,
         name: family,
         source: 'metadata',
         references: sources.get(key),
         details: {
            fields: Object.fromEntries(fields),
            ...(key === 'entity/minecraft:pushable'
               ? {
                    legacy: true,
                    replacedBy: ['minecraft:pushable_by_block', 'minecraft:pushable_by_entity'],
                 }
               : {}),
         },
      });
   }
   const order = z
      .object({
         after_events_order_by_version: z.array(
            z.object({ name: z.string(), version: z.string(), event_order: named.array() })
         ),
      })
      .parse(read(meta + 'engine_modules/engine-after-events-ordering.json'));
   for (const v of order.after_events_order_by_version)
      resources.push({
         registry: 'event_order',
         id: v.name,
         source: 'engine_modules',
         references: v.event_order.map((e) => e.name),
      });
   const script = meta + 'script_modules/';
   const releases = new Map<
      string,
      { id: string; kind: string; module: string; versions: string[]; signature?: string }
   >();
   for (const path of paths.filter((p) => p.startsWith(script))) {
      const id = path.slice(script.length, -5);
      const module = id.slice(0, id.lastIndexOf('_'));
      const version = id.slice(id.lastIndexOf('_') + 1);
      if (module.endsWith('-bindings')) continue;
      const native = readModule(module, version);
      /** Group identical public names and argument lists without exposing private binding modules.
       * @param kind Engine surface.
       * @param item Member or exported type from metadata.
       * @param owner Optional declaring type.
       * @returns Nothing.
       */
      function track(kind: string, item: z.infer<typeof method>, owner?: string) {
         const id = module + '#' + (owner ? owner + '.' : '') + item.name;
         const signature = item.arguments
            ? '(' +
              item.arguments.map((a) => a.name + ': ' + a.type.name).join(', ') +
              ') => ' +
              (item.return_type?.name ?? 'void')
            : item.type?.name;
         const key = JSON.stringify([id, kind, signature]);
         let row = releases.get(key);
         if (!row) {
            row = { id, kind, module, signature, versions: [] };
            releases.set(key, row);
         }
         if (!row.versions.includes(version)) row.versions.push(version);
      }
      for (const kind of ['classes', 'errors', 'interfaces', 'enums'] as const)
         for (const type of native[kind]) {
            track(kind, type);
            for (const m of type.functions ?? []) track('method', m, type.name);
            for (const p of type.properties ?? []) track('property', p, type.name);
            for (const c of type.constants ?? []) track('constant', c, type.name);
         }
      for (const kind of ['functions', 'type_aliases', 'constants', 'objects'] as const)
         for (const v of native[kind]) track(kind, v);
   }
   for (const { id, kind, module, signature, versions } of releases.values())
      resources.push({
         registry: 'script_reference',
         id,
         source: module,
         name: kind,
         references: versions.map((v) => module + '_' + v),
         details: { signature, betaOnly: versions.every((v) => v.includes('-beta')) },
      });
   /** Resolve a public wrapper to the versioned engine declarations.
    * @param module Public module name.
    * @param version Exact metadata version, including a possible beta suffix.
    * @returns Native API for that module and version.
    */
   function readModule(module: string, version: string) {
      const path = script + module + '_' + version + '.json';
      const raw = read(path);
      const parent = z
         .object({ parentModule: named.extend({ version: z.string() }).optional() })
         .parse(raw).parentModule;
      return apiModule.parse(
         parent ? read(script + parent.name + '_' + parent.version + '.json') : raw
      );
   }
   const symbols = new Map(api.map((row) => [row.symbol, row]));
   const stable = new Map<string, string>(Object.entries(release.modules));
   for (const { id, module, versions } of releases.values()) {
      const version = stable.get(module);
      if (version && versions.includes(version) && !symbols.has(id))
         throw Error('Missing stable symbol ' + id);
   }
   for (const [module, version] of Object.entries(release.modules)) {
      if (module === '@minecraft/vanilla-data') continue;
      const metaApi = readModule(module, version);
      for (const owner of [
         ...metaApi.classes,
         ...metaApi.interfaces,
         ...metaApi.errors,
         { name: '', functions: metaApi.functions, properties: [] },
      ]) {
         for (const m of [...(owner.functions ?? []), ...(owner.properties ?? [])]) {
            const key = module + '#' + (owner.name ? owner.name + '.' : '') + m.name;
            const row = symbols.get(key);
            if (!row) throw Error('Missing declaration ' + key);
            row.privileges = Object.fromEntries(
               Object.entries(m).flatMap(([k, v]) =>
                  k.endsWith('_privilege') && Array.isArray(v) ? [[k, v.map((p) => p.name)]] : []
               )
            );
         }
      }
   }
}
