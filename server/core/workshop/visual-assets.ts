import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { unzipSync } from 'fflate';
import { PNG } from 'pngjs';
import { z } from 'zod';

import type { ModelFamily } from '../../../shared/model-family.ts';
import { type Sprite, type Texture, textureSource } from '../../../shared/visual-schema.ts';
import { clients } from '../../game/resources/installations.ts';
import { database } from '../projects/database.ts';
import { UserError } from '../limits.ts';

type Local = NonNullable<Texture['local']>;
type Asset = { local?: Local; png: Buffer };
export type TextureBank = Map<string, Asset>;
export const textureImport = z.union([
   z.strictObject({
      png: z
         .string()
         .min(16)
         .max(90000)
         .describe('Canonical base64 PNG, at most 64 KiB and 64 by 64 pixels.'),
   }),
   z.strictObject({ local: textureSource }),
]);
let archive: { stamp: string; files: Map<string, Uint8Array> } | undefined;
/** Enumerate particle PNGs from the selected installed vanilla archive only.
 * @param version Exact Java release returned by the installation catalogue.
 * @returns Bounded map without file system paths.
 */
function installed(version: string) {
   const client = clients().find((c) => c.installation.id === version);
   if (!client) throw new UserError('No se encontró esa versión de Java.');
   const stamp = client.file + client.stamp;
   if (archive?.stamp === stamp) return archive.files;
   let bytes = 0;
   const entries = unzipSync(readFileSync(client.file), {
      filter: (e) => {
         if (
            !/^assets\/minecraft\/textures\/particle\/[a-z0-9_-]+\.png$/.test(e.name) ||
            e.originalSize > 65536
         )
            return false;
         bytes += e.originalSize;
         if (bytes > 4194304) throw new UserError('Demasiadas texturas locales.');
         return true;
      },
   });
   const files = new Map(Object.entries(entries).map(([path, v]) => [path.slice(26, -4), v]));
   archive = { stamp, files };
   return files;
}

/** Validate dimensions before inflating. Exclude animated containers and extraneous data.
 * @param png Bounded PNG stream.
 * @returns Decoded RGBA pixels.
 */
function decode(png: Buffer): Sprite {
   if (
      png.length < 45 ||
      png.length > 65536 ||
      png.readUInt32BE(8) !== 13 ||
      png.toString('ascii', 12, 16) !== 'IHDR' ||
      png.readUInt32BE(16) > 64 ||
      png.readUInt32BE(20) > 64 ||
      !png.readUInt32BE(16) ||
      !png.readUInt32BE(20) ||
      png[24] > 8 ||
      png[28] !== 0
   )
      throw new UserError('Usa un PNG de hasta 64 × 64, 8 bits, sin entrelazar.');
   let end = 8;
   while (end + 12 <= png.length) {
      const type = png.toString('ascii', end + 4, end + 8);
      if (type === 'acTL' || (end > 8 && type === 'IHDR'))
         throw new UserError('Usa un solo fotograma por PNG.');
      end += 12 + png.readUInt32BE(end);
      if (type === 'IEND') break;
   }
   if (end !== png.length || png.toString('ascii', end - 8, end - 4) !== 'IEND')
      throw new UserError('Contenido PNG inválido.');
   try {
      const { data, width, height } = PNG.sync.read(png, { checkCRC: true });
      if (data.some((v, i) => i % 4 === 3 && v)) return { rgba: data, width, height };
   } catch {
      throw new UserError('No se pudo decodificar el PNG.');
   }
   throw new UserError('El PNG es completamente transparente.');
}

/** Read an exact local sprite only if the installed release is still present.
 * @param local Catalogue entry.
 * @returns PNG stream for the selected key.
 */
function localPNG(local: Local) {
   const bytes = installed(local.version).get(local.key);
   if (!bytes) throw new UserError('La textura local no está instalada.');
   return Buffer.from(bytes);
}

/** Include provenance in the immutable content address.
 * @param asset Normalized image or local reference and current bytes.
 * @param asset.png Validated PNG.
 * @param asset.local Optional local source.
 * @returns Hex asset ID.
 */
function address({ png, local }: Asset) {
   return createHash('sha256')
      .update(JSON.stringify(local ?? null))
      .update(png)
      .digest('hex');
}

/** Stage only in this MCP session. No path inputs.
 * @param bank Private import cache.
 * @param input Local reference or PNG payload.
 * @returns Reusable ID, provenance and dimensions.
 */
export function importTexture(bank: TextureBank, input: z.infer<typeof textureImport>) {
   const local = 'local' in input ? input.local : undefined;
   const raw = 'png' in input ? Buffer.from(input.png, 'base64') : localPNG(input.local);
   if ('png' in input && raw.toString('base64') !== input.png)
      throw new UserError('PNG en base64 inválido.');
   const { rgba, width, height } = decode(raw);
   const png = local
      ? raw
      : PNG.sync.write(Object.assign(new PNG({ width, height }), { data: Buffer.from(rgba) }));
   const asset = { png, local },
      assetId = address(asset);
   if (!bank.has(assetId) && bank.size >= 64)
      throw new UserError('La sesión admite 64 texturas privadas.');
   bank.set(assetId, asset);
   return { assetId, local, width, height };
}

/** Resolve published or staged bytes with integrity and provenance checks.
 * @param id Content address.
 * @param bank Optional private session overlay.
 * @returns Verified resource.
 */
export function textureAsset(id: string, bank?: TextureBank) {
   const row = database.prepare('SELECT local,png FROM visual_assets WHERE id=?').get(id);
   const local =
      typeof row?.local === 'string' ? textureSource.parse(JSON.parse(row.local)) : undefined;
   const asset = bank?.get(id) ?? {
      local,
      png: row?.png instanceof Uint8Array ? Buffer.from(row.png) : Buffer.alloc(0),
   };
   if (asset.local) asset.png = localPNG(asset.local);
   if (address(asset) !== id)
      throw new UserError('La textura falta o ha cambiado. Vuelve a importarla.');
   return asset;
}

/** Enforce the texture declaration and the family's game target.
 * @param family Model that references the texture.
 * @param texture Editable texture declaration.
 * @param local Provenance of the resolved resource, omitted for an independent PNG.
 * @returns Nothing.
 */
function checkTextureOrigin(family: ModelFamily, texture: Texture, local?: Local): void {
   const target = family.purpose?.target;
   if (
      JSON.stringify(local) !== JSON.stringify(texture.local) ||
      (local &&
         ((target?.edition && target.edition !== local.edition) ||
            (target?.version && target.version !== local.version)))
   )
      throw new UserError('La textura ' + texture.id + ' no coincide con su origen o destino.');
}

/** Record a validated texture in an active publication transaction.
 * @param id Content address or installation reference ID.
 * @param local Game provenance, omitted for an independent asset.
 * @param png Independent image data or null for a game reference.
 * @returns Nothing.
 */
function storeTexture(id: string, local: Local | undefined, png: Buffer | null): void {
   database
      .prepare(
         'INSERT INTO visual_assets(id,local,png) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET png=excluded.png,local=excluded.local'
      )
      .run(id, local ? JSON.stringify(local) : null, png);
}

/** Collect independent images in a published family without copying game installation assets.
 * @param family Model whose textures are being exported.
 * @returns Verified PNGs keyed by content address.
 */
export function projectTextures(family: ModelFamily) {
   const files = new Map<string, Buffer>();
   for (const texture of family.visuals?.textures ?? []) {
      const id = texture.assetId;
      if (!id || texture.local) continue;
      const asset = files.has(id) ? undefined : textureAsset(id);
      checkTextureOrigin(family, texture, asset?.local);
      if (asset) files.set(id, asset.png);
   }
   return files;
}

/** Verify and restore imported images and game references in the model transaction.
 * @param family Imported model containing complete texture declarations.
 * @param take Read and consume the PNG file for the requested asset ID.
 * @returns Nothing.
 */
export function restoreTextures(family: ModelFamily, take: (id: string) => Buffer): void {
   const seen = new Map<string, Local | undefined>();
   for (const texture of family.visuals?.textures ?? []) {
      const { assetId: id, local } = texture;
      if (!id) continue;
      if (seen.has(id)) {
         checkTextureOrigin(family, texture, seen.get(id));
         continue;
      }
      checkTextureOrigin(family, texture, local);
      const png = local ? null : take(id);
      if (local) {
         const row = database.prepare('SELECT local FROM visual_assets WHERE id=?').get(id);
         if (row && row.local !== JSON.stringify(local))
            throw new UserError(
               'Una referencia de textura del proyecto entra en conflicto con la galería.'
            );
      } else if (png) {
         if (address({ png }) !== id)
            throw new UserError('El PNG del proyecto no coincide con su identificador.');
         decode(png);
      }
      storeTexture(id, local, png);
      seen.set(id, local);
   }
}

/** Resolve all external sprites, optionally committing inside the model transaction.
 * @param family Validated model.
 * @param bank Session imports.
 * @param store Persist referenced assets only.
 * @returns Decoded sprites keyed by texture ID.
 */
export function sprites(family: ModelFamily, bank: TextureBank, store = false) {
   const result = new Map<string, Sprite>();
   for (const t of family.visuals?.textures ?? []) {
      if (!t.assetId) continue;
      const { local, png } = textureAsset(t.assetId, bank);
      checkTextureOrigin(family, t, local);
      result.set(t.id, decode(png));
      if (store) storeTexture(t.assetId, local, local ? null : png);
   }
   return result;
}

/** List installed releases and reusable resources.
 * @param bank Private imports.
 * @param version Optional exact installed version.
 * @param offset Published page offset.
 * @returns Public and session metadata only.
 */
export function textureCatalogue(bank: TextureBank, version?: string, offset = 0) {
   return {
      versions: clients().map((c) => c.installation.id),
      installed: version
         ? [...installed(version).keys()].sort().map((key) => ({ edition: 'java', version, key }))
         : undefined,
      staged: [...bank].map(([assetId, a]) => ({ assetId, local: a.local })),
      published: database
         .prepare('SELECT id,local FROM visual_assets ORDER BY rowid DESC LIMIT 100 OFFSET ?')
         .all(offset)
         .map((r) => ({
            assetId: r.id,
            local: typeof r.local === 'string' ? JSON.parse(r.local) : undefined,
         })),
   };
}
