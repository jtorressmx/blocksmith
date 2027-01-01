import { createHash } from 'node:crypto';

import { zipSync } from 'fflate';

import type { BlockSpec } from '../../../shared/block-mod.ts';
import { type EntitySpec, supportsBedrock } from '../../../shared/mod-rules.ts';
import { json } from './pack.ts';
import { UserError } from '../../core/limits.ts';

/** Derive a stable UUIDv8 for one pack or module across publication revisions.
 * @param identifier Stable asset key, preserving the original block namespace and path.
 * @param role Unique pack or module role within the add-on.
 * @returns A distinct UUID for manifest references and upgrades.
 */
function packId(identifier: string, role: string): string {
   const bytes = createHash('sha256')
      .update('blocksmith/' + identifier + '/' + role)
      .digest();
   bytes[6] = (bytes[6] & 15) | 128;
   bytes[8] = (bytes[8] & 63) | 128;
   const hex = bytes.toString('hex', 0, 16);
   return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
   ].join('-');
}

/** Start a pair of linked Bedrock packs with localized item names.
 * @param kind Registered content type, used for pack identity and language keys.
 * @param spec Validated gameplay and display settings.
 * @param version Unqualified catalog release used as the minimum engine version.
 * @param revision Published model revision used to update both packs together.
 * @returns Shared identifier, editable resource and behavior files, and an archive writer.
 */
export function bedrockPacks(
   kind: 'block' | 'entity',
   spec: BlockSpec | EntitySpec,
   version: string,
   revision: number
) {
   if (!supportsBedrock(version))
      throw new UserError('Selecciona una versión de Bedrock compatible con los complementos.');
   const { namespace, path, name } = spec;
   const identifier = namespace + ':' + path;
   const key = kind === 'block' ? identifier : 'entity/' + identifier;
   const packVersion = [1, Math.floor(revision / 65536), revision % 65536];

   /** Build a manifest with the behavior pack depending on the matching resource pack.
    * @param type Bedrock module kind.
    * @returns Serialized root manifest.
    */
   function manifest(type: 'data' | 'resources'): Buffer {
      return json({
         format_version: 2,
         header: {
            name: name + (type === 'data' ? ' · BP' : ' · RP'),
            description: identifier,
            uuid: packId(key, type),
            version: packVersion,
            min_engine_version: version.split('.').map(Number),
         },
         modules: [{ type, uuid: packId(key, type + '/module'), version: packVersion }],
         dependencies:
            type === 'data'
               ? [{ uuid: packId(key, 'resources'), version: packVersion }]
               : undefined,
      });
   }

   const languages = ['en_US', 'es_ES', 'es_MX'];
   const behavior: Record<string, Uint8Array> = { 'manifest.json': manifest('data') };
   const assets: Record<string, Uint8Array> = {
      'manifest.json': manifest('resources'),
      'texts/languages.json': json(languages),
   };
   for (const language of languages) {
      const label = (kind === 'block' ? 'tile.' : 'entity.') + identifier + '.name=';
      const egg = language === 'en_US' ? 'Spawn ' : 'Generar ';
      const lines = [label + name];
      if (kind === 'entity') lines.push('item.spawn_egg.' + label + egg + name);
      assets['texts/' + language + '.lang'] = Buffer.from(lines.join('\n') + '\n');
   }

   /** Finish both packs with their current contents. No inputs.
    * @returns A .mcaddon containing the resource and behavior .mcpack archives.
    */
   function archive(): Buffer {
      return Buffer.from(
         zipSync(
            {
               [namespace + '_RP.mcpack']: zipSync(assets),
               [namespace + '_BP.mcpack']: zipSync(behavior),
            },
            { level: 0 }
         )
      );
   }
   return { identifier, assets, behavior, archive };
}
