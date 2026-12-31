import { createHash } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';

import { z } from 'zod';

import { fabric1211, modKind, rulesKey } from '../../../../shared/mod-rules.ts';
import { UserError } from '../../../core/limits.ts';
import { contract } from '../rules.ts';
import { bindExports } from './bindings.ts';
import manifest from './fabric-1.21.1.json' with { type: 'json' };
import { inventory } from './schema.ts';
import { topic } from './topics.ts';

export const release = {
   target: z
      .literal(fabric1211.id)
      .describe(
         'Exact API inventory target. Other profiles remain available through get_mod_rules.'
      ),
};
export const profile = rulesKey.omit({ target: true }).extend({ kind: modKind });
export const label = z.string().trim().min(1).max(320);
export const pageQuery = z.strictObject({
   ...release,
   query: label.optional().describe('Case-insensitive terms. All words must match.'),
   topic: topic.optional().describe('Optional thematic filter. Omit for the complete inventory.'),
   detail: z
      .boolean()
      .optional()
      .describe('Include full declarations or resource data for a small page.'),
   offset: z.int().nonnegative().optional(),
   limit: z.int().min(1).max(50).optional(),
});
export type Catalog = ReturnType<typeof openCatalog>;

/** Verify and load a versioned inventory only when a catalog operation needs it.
 * @param archive Bundled Brotli payload, identical in source and desktop builds.
 * @returns Class and resource indexes with direct links to validated exporter contracts.
 */
export function openCatalog(archive: Buffer) {
   if (
      manifest.target !== fabric1211.id ||
      manifest.loader !== fabric1211.loader ||
      manifest.fabricApi !== fabric1211.fabricApi + '+' + fabric1211.version ||
      createHash('sha256').update(archive).digest('hex') !== manifest.sha256
   )
      throw new UserError('El inventario de Fabric no coincide con la versión del perfil.');
   const { classes, artifacts, resources } = inventory.parse(
      JSON.parse(
         brotliDecompressSync(archive, { maxOutputLength: 96 * 1024 * 1024 }).toString('utf8')
      )
   );
   const types = new Map(classes.map((type) => [type.name, type]));
   const binary = new Map(classes.map((type) => [type.name, type.intermediary ?? type.name]));
   const modules = new Map(artifacts.map((item) => [item.id, item]));
   const links = bindExports(types);
   const tags = new Map(
      resources
         .filter((row) => row.registry.startsWith('tags/'))
         .map((row) => [row.registry + ' ' + row.id, row])
   );
   return { classes, types, binary, modules, links, resources, tags };
}

/** Reject any combination that the actual adapter cannot interpret.
 * @param pin Optional filter for binding status.
 * @param pin.kind Block or entity.
 * @param pin.rulesVersion Exact rules revision.
 * @returns Nothing. Invalid pins raise the same error as get_mod_rules.
 */
export function validateProfile(pin?: z.infer<typeof profile>) {
   if (pin) contract({ target: fabric1211.id, ...pin });
}

/** Fold localized search terms and identifier separators.
 * @param value Text or Java identifier.
 * @returns A lowercase accent-insensitive string.
 */
export function normalize(value: string) {
   return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/[/#$]/g, '.').toLowerCase();
}

/** Return one bounded page, preserving the offset of every unreturned row.
 * @param matches Ordered results with one entry per match.
 * @param options Validated page controls.
 * @param options.limit Requested size, capped at five detailed or fifty summary entries.
 * @param options.offset Number of matching entries already consumed.
 * @param options.detail Whether to include expanded information.
 * @param describe Maps one matching row to its serializable description.
 * @returns Stable result count, entries and optional continuation offset.
 */
export function page<T, R>(
   matches: T[],
   options: Pick<z.infer<typeof pageQuery>, 'limit' | 'offset' | 'detail'>,
   describe: (row: T) => R
) {
   const { limit = 12, offset = 0, detail } = options;
   const entries: R[] = [];
   let bytes = 0;
   for (const row of matches.slice(offset, offset + Math.min(limit, detail ? 5 : 50))) {
      const entry = describe(row);
      bytes += Buffer.byteLength(JSON.stringify(entry));
      if (entries.length && bytes > 48000) break;
      entries.push(entry);
   }
   const next = offset + entries.length;
   return {
      target: manifest.target,
      total: matches.length,
      offset,
      entries,
      nextOffset: next < matches.length ? next : undefined,
   };
}
