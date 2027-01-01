import { createHash } from 'node:crypto';
import { brotliDecompressSync } from 'node:zlib';

import { z } from 'zod';

import { fabricCatalogs, type FabricTarget } from '../../../../shared/mod-releases.ts';
import { modKind, rulesKey } from '../../../../shared/mod-rules.ts';
import { UserError } from '../../../core/limits.ts';
import { contract } from '../rules.ts';
import { bindExports } from './bindings.ts';
import { catalogManifest, inventory } from './schema.ts';
import { topic } from './topics.ts';

export const release = {
   target: z
      .enum(fabricCatalogs.map((item) => item.id))
      .describe(
         'Exact API catalog ID from list_mod_targets with view releases. Keep it for every page and symbol.'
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
 * @param target Requested Fabric identity.
 * @param bundle Paired inputs from the MCP build.
 * @param bundle.manifest JSON metadata including the archive checksum.
 * @param bundle.archive Brotli inventory encoded as base64.
 * @returns Class and resource indexes with direct links to validated exporter contracts.
 */
export function openCatalog(target: FabricTarget, bundle: { manifest: string; archive: string }) {
   const pin = fabricCatalogs.find((item) => item.id === target);
   const manifest = catalogManifest.parse(JSON.parse(bundle.manifest));
   const archive = Buffer.from(bundle.archive, 'base64');
   if (
      !pin ||
      manifest.target !== target ||
      manifest.java !== pin.java ||
      manifest.yarn !== pin.yarn ||
      manifest.loader !== pin.loader ||
      manifest.fabricApi !== pin.fabricApi + '+' + pin.version ||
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
   if (
      modules.get('minecraft')?.version !== pin.version ||
      modules.get('fabric-api')?.version !== manifest.fabricApi ||
      modules.get('fabricloader')?.version !== pin.loader ||
      resources.length !== manifest.resources ||
      modules.size !== manifest.coverage.length ||
      manifest.coverage.some((row) => modules.get(row.id)?.version !== row.version)
   )
      throw new UserError('Los módulos no coinciden con el manifiesto de ' + target + '.');
   const links = bindExports(target, types);
   const tags = new Map(
      resources
         .filter((row) => row.registry.startsWith('tags/'))
         .map((row) => [row.registry + ' ' + row.id, row])
   );
   return { target, manifest, classes, types, binary, modules, links, resources, tags };
}

/** Reject any combination that the actual adapter cannot interpret.
 * @param catalog Verified release to match.
 * @param target Exact ID from the query.
 * @param pin Optional filter for binding status.
 * @param pin.kind Block or entity.
 * @param pin.rulesVersion Exact rules revision.
 * @returns Nothing. Invalid pins raise the same error as get_mod_rules.
 */
export function validateProfile(
   catalog: Catalog,
   target: FabricTarget,
   pin?: z.infer<typeof profile>
) {
   if (catalog.target !== target)
      throw new UserError('La consulta y el catálogo deben usar la misma versión.');
   if (pin) contract({ target, ...pin });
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
 * @param options.target Exact release of the search.
 * @param options.limit Requested size, capped at five detailed or fifty summary entries.
 * @param options.offset Number of matching entries already consumed.
 * @param options.detail Whether to include expanded information.
 * @param describe Maps one matching row to its serializable description.
 * @returns Stable result count, entries and optional continuation offset.
 */
export function page<T, R>(
   matches: T[],
   options: Pick<z.infer<typeof pageQuery>, 'limit' | 'offset' | 'detail'> & { target: string },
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
      target: options.target,
      total: matches.length,
      offset,
      entries,
      nextOffset: next < matches.length ? next : undefined,
   };
}
