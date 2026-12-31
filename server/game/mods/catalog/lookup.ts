import { z } from 'zod';

import { type Catalog, label, normalize, page, pageQuery, validateProfile } from './library.ts';
import type { Resource } from './schema.ts';
import { topics } from './topics.ts';

export const resourceQuery = pageQuery.extend({
   registry: label
      .optional()
      .describe(
         'Exact registry from get_mod_catalog, e.g. item, tags/block, recipe or worldgen/biome.'
      ),
   id: label.optional().describe('Exact namespaced resource ID or literal command.'),
   source: label.optional().describe('Contributing module ID, e.g. minecraft.'),
   references: label
      .optional()
      .describe('Find data referring to this ID or #tag, including nested tag membership.'),
});

/** Walk nested tags without crossing registries or treating optional mod members as installed.
 * @param catalog Selected library.
 * @param tag Tag whose direct members may include other tags.
 * @returns Unique declared IDs and any unresolved nested tags.
 */
function expand(catalog: Catalog, tag: Resource) {
   const pending = [tag];
   const members = new Set<string>();
   const unresolved = new Set<string>();
   const visited = new Set<string>();
   for (const entry of pending) {
      if (visited.has(entry.id)) continue;
      visited.add(entry.id);
      for (const value of entry.references ?? []) {
         if (!value.startsWith('#')) members.add(value);
         else {
            const nested = catalog.tags.get(tag.registry + ' ' + value.slice(1));
            if (nested) pending.push(nested);
            else unresolved.add(value);
         }
      }
   }
   return { declaredMembers: [...members], unresolvedTags: [...unresolved] };
}

/** Search vanilla registries, data pack references and Fabric conventions.
 * @param catalog Verified release snapshot.
 * @param request Parsed filters and page controls from resourceQuery.
 * @returns Matching resources with optional localized names, component data and tag membership.
 */
export function searchResources(catalog: Catalog, request: z.infer<typeof resourceQuery>) {
   validateProfile(catalog, request.target);
   const { registry, id, query, source, references, topic, detail } = request;
   const words = query ? normalize(query).split(/\s+/) : [];
   const matches = catalog.resources.filter((row) => {
      if (
         (registry && row.registry !== registry) ||
         (id && row.id !== id) ||
         (source && row.source !== source)
      )
         return false;
      if (topic && !topics[topic].registries.test(row.registry)) return false;
      if (
         references &&
         !row.references?.includes(references) &&
         !(
            row.registry.startsWith('tags/') &&
            expand(catalog, row).declaredMembers.includes(references)
         )
      )
         return false;
      if (!words.length) return true;
      const text = normalize([row.id, row.registry, row.name, row.spanish].join(' '));
      return words.every((word) => text.includes(word));
   });
   return page(matches, request, (row) => {
      const { details, references, ...summary } = row;
      return {
         ...summary,
         status: 'discovered',
         referenceCount: references?.length,
         ...(detail
            ? {
                 details,
                 references,
                 ...(row.registry.startsWith('tags/') ? expand(catalog, row) : {}),
              }
            : {}),
      };
   });
}
