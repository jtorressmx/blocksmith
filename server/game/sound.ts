import { lstatSync, readFileSync } from 'node:fs';

import { assetPaths } from './assets.ts';
import { manifest, record } from './json.ts';
import { resources, type Resources } from './resources.ts';

const banks = new WeakMap<
   Resources,
   { files: Map<string, string>; events: Record<string, unknown> }
>();

/** Resolve a short sound effect using only the selected installation's indexed objects.
 * @param version Installed Java release.
 * @param event Block action or ambient entity event.
 * @param variant Zero-based sample selection, wrapped to available alternatives.
 * @returns A bounded local Ogg clip and mix settings, or undefined for missing effects.
 */
export function sound(version: string, event: string, variant: number) {
   if (!/^(?:block\.[a-z0-9_]+\.[a-z0-9_.]+|entity\.[a-z0-9_]+\.ambient)$/.test(event)) return;
   const assets = resources(version);
   let bank = banks.get(assets);
   if (!bank) {
      const files = assetPaths(assets.client);
      const path = files.get('minecraft/sounds.json');
      bank = { files, events: path ? manifest(path) : {} };
      banks.set(assets, bank);
   }
   const entry = bank.events[event];
   if (!record(entry) || !Array.isArray(entry.sounds)) return;
   const sounds: unknown[] = entry.sounds;
   for (let i = 0; i < Math.min(8, sounds.length); i++) {
      const sample = sounds[(variant + i) % sounds.length];
      const clip = record(sample) ? sample : { name: sample };
      if (typeof clip.name !== 'string' || clip.type === 'event') continue;
      const key = clip.name.replace(/^minecraft:/, '');
      if (!/^(?:block|mob|step|random|dig|note|item|entity|liquid)\/[a-z0-9_/]+$/.test(key))
         continue;
      const file = bank.files.get('minecraft/sounds/' + key + '.ogg');
      if (!file) continue;
      try {
         const stat = lstatSync(file);
         if (!stat.isFile() || stat.size > 1_048_576) continue;
         const bytes = readFileSync(file);
         if (bytes.toString('ascii', 0, 4) !== 'OggS') continue;
         const pitch = typeof clip.pitch === 'number' ? Math.min(2, Math.max(0.5, clip.pitch)) : 1;
         const volume = typeof clip.volume === 'number' ? Math.min(1, Math.max(0, clip.volume)) : 1;
         return { bytes, pitch, volume };
      } catch {
         continue;
      }
   }
}
