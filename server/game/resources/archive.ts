import { readFileSync } from 'node:fs';

import { unzipSync, type UnzipFileInfo } from 'fflate';

import { copper, heads, pottery, skins, villagerLayer, woolLayers } from './skins.ts';

const block = /^assets\/minecraft\/blockstates\/([a-z0-9_]+)\.json$/;
const tag = /^data\/minecraft\/tags\/blocks?\/[\w/-]+\.json$/;
const art =
   /^assets\/minecraft\/(?:models\/block\/[\w/-]+\.json|textures\/(?:block|item)\/[\w/-]+\.png)$/;
const furniture = /^assets\/minecraft\/textures\/entity\/(?:chest|bed)\/[a-z0-9_]+\.png$/;
const skin = new Set(
   [
      ...Object.values(skins).flat(),
      ...woolLayers,
      villagerLayer,
      ...copper,
      ...heads.values(),
      ...pottery,
   ].map((name) => 'assets/minecraft/textures/entity/' + name + '.png')
);
const excluded = new Set(['air', 'cave_air', 'void_air', 'item_frame', 'glow_item_frame']);

/**
 * Read only relevant assets from the client, never extract files to disk.
 * @param file Path of a size-checked JAR.
 * @param full Whether to include block tags, models and pixels in addition to state definitions.
 * @returns A map of archive paths to bounded, uncompressed game data.
 */
export function unpack(file: string, full: boolean): Map<string, Uint8Array> {
   let remaining = 48 * 1024 * 1024;
   /**
    * Exclude unrelated content and reject archives exceeding the working set.
    * @param entry Candidate ZIP member and its declared dimensions.
    * @returns Whether to decompress this member.
    */
   function filter(entry: UnzipFileInfo): boolean {
      const include =
         entry.name === 'version.json' ||
         block.test(entry.name) ||
         (full &&
            (tag.test(entry.name) ||
               art.test(entry.name) ||
               furniture.test(entry.name) ||
               skin.has(entry.name) ||
               entry.name === 'assets/minecraft/lang/en_us.json'));
      if (!include) return false;
      remaining -= entry.originalSize;
      if (entry.originalSize > 2_097_152 || remaining < 0) {
         throw new Error('El archivo de Minecraft supera el límite de recursos.');
      }
      return true;
   }
   return new Map(Object.entries(unzipSync(readFileSync(file), { filter })));
}

/**
 * Extract the available ids from the actual Java blockstate resources.
 * @param entries Map of uncompressed client assets.
 * @returns Unqualified block ids, excluding air and entity-only frame models.
 */
export function blockIds(entries: Map<string, Uint8Array>): string[] {
   const ids: string[] = [];
   for (const key of entries.keys()) {
      const id = block.exec(key)?.[1];
      if (id && !excluded.has(id)) ids.push(id);
   }
   return ids.sort();
}
