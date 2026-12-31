import { z } from 'zod';

import { modTargets } from '../rules.ts';
import { exportBindings } from './bindings.ts';
import { composition } from './composition.ts';
import { type Catalog, page, pageQuery, profile, release, validateProfile } from './library.ts';
import { symbol } from './symbols.ts';
import { topics } from './topics.ts';

export const catalogQuery = pageQuery.pick({ offset: true, limit: true }).extend({
   ...release,
   view: z
      .enum(['overview', 'modules', 'registries', 'bindings', 'composition'])
      .optional()
      .describe(
         'Overview lists the topics. Modules and registries are paged. Composition traces a server reaction from spawning to crafting.'
      ),
   profile: profile
      .optional()
      .describe('Optional export contract for the coverage or bindings view.'),
});

/** Summarize the exact corpus and direct integrations, keeping runtime evidence separate.
 * @param catalog Verified library.
 * @param request Requested view, optional export profile and page controls.
 * @returns Counts and topics, source modules, data registries, bindings or a linked example.
 */
export function describeCatalog(catalog: Catalog, request: z.infer<typeof catalogQuery>) {
   const { target, view, profile: pin } = request;
   validateProfile(catalog, target, pin);
   const { manifest } = catalog;
   if (view === 'composition') return { target, ...composition(catalog) };
   if (view === 'modules')
      return page(manifest.coverage, request, (row) => ({
         ...catalog.modules.get(row.id),
         ...row,
         developmentOnly: manifest.development.includes(row.id) || undefined,
      }));
   if (view === 'registries') {
      const counts = new Map<string, number>();
      for (const { registry } of catalog.resources)
         counts.set(registry, (counts.get(registry) ?? 0) + 1);
      return page([...counts], request, ([registry, count]) => ({ registry, count }));
   }
   const profiles = modTargets()
      .filter((p) => p.id === target)
      .flatMap((p) => p.kinds.map((kind) => ({ kind, rulesVersion: p.rulesVersion })))
      .filter((p) => !pin || (pin.kind === p.kind && pin.rulesVersion === p.rulesVersion));
   if (view === 'bindings') {
      const symbols = new Map<string, string[]>();
      for (const type of catalog.classes) {
         for (const member of type.members) {
            for (const link of catalog.links.get(member) ?? []) {
               const key = [link.kind, link.rulesVersion, link.field].join('/');
               symbols.set(key, [...(symbols.get(key) ?? []), symbol(type, member)]);
            }
         }
      }
      return {
         target,
         profiles: profiles.map((p) => ({
            ...p,
            fields: exportBindings(target, p.kind, p.rulesVersion).map(
               ({ field, binding, data }) => ({
                  field,
                  binding,
                  data,
                  symbols: symbols.get([p.kind, p.rulesVersion, field].join('/')),
               })
            ),
         })),
         lookup:
            'Use search_mod_api with status integrated and profile for resolved overloads. get_mod_rules defines accepted settings.',
      };
   }
   const totals = { classes: 0, methods: 0, constructors: 0, fields: 0, restricted: 0, widened: 0 };
   for (const row of manifest.coverage) {
      totals.classes += row.classes;
      totals.methods += row.methods;
      totals.constructors += row.constructors;
      totals.fields += row.fields;
      totals.restricted += row.restricted;
      totals.widened += row.widened;
   }
   const integrated = [...catalog.links.values()].filter(
      (rows) => !pin || rows.some((r) => r.kind === pin.kind && r.rulesVersion === pin.rulesVersion)
   ).length;
   const { java, loader, fabricApi, yarn, sha256, resources } = manifest;
   return {
      target,
      edition: 'java',
      java,
      loader,
      fabricApi,
      yarn,
      sha256,
      formats: manifest.formats,
      assetIndex: manifest.assetIndex,
      modules: manifest.coverage.length,
      resources,
      profiles,
      coverage: {
         ...totals,
         exposedMembers: {
            discovered: totals.methods + totals.constructors + totals.fields - integrated,
            integrated,
            verified: 0,
         },
      },
      scope: [
         'Classes include all owners. Methods, constructors and fields count public and protected declarations after transitive widening, including synthetic and internal members. Restricted counts other members. Static initializers are omitted.',
         'Integrated marks direct spec bindings only. Verification requires independent in-game evidence. Only get_mod_rules authorizes export. API discovery never expands the schema.',
         'Topics overlap and filter names and registries. Omit topic for exhaustive search. Tags describe base game and Fabric data, excluding user mods and optional packs.',
      ],
      topics: Object.entries(topics).map(([id, item]) => ({
         id,
         title: item.title,
         tools: 'tools' in item ? item.tools : undefined,
      })),
   };
}
