import { readFile } from 'node:fs/promises';

import { effects } from '../../shared/sounds.ts';
import { assetFile, assetIndexes } from './assets.ts';
import type { Client } from './installations.ts';
import { manifest, record } from './json.ts';
import { resources } from './resources.ts';

const allowed = new Set<string>(Object.values(effects));
const cache = new WeakMap<Client, { expires: number; events: Map<string, unknown[]> }>();

/** Index only viewer effects and surface steps from the selected launcher's sound registry.
 * @param client Installed release and profile whose objects can be played.
 * @returns Event names mapped to indexed samples, excluding music and indirect events.
 */
function samples(client: Client) {
   const cached = cache.get(client);
   if (cached && performance.now() < cached.expires) return cached.events;
   const events = new Map<string, unknown[]>();
   for (const objects of assetIndexes(client)) {
      const file = assetFile(client, objects['minecraft/sounds.json']);
      if (!file) continue;
      for (const [event, data] of Object.entries(manifest(file))) {
         if (!allowed.has(event) && !/^block\.[a-z0-9_]+\.step$/.test(event)) continue;
         if (events.has(event) || !record(data) || !Array.isArray(data.sounds)) continue;
         const entries: unknown[] = [];
         for (const sample of data.sounds.slice(0, 32)) {
            const name = record(sample) && sample.type !== 'event' ? sample.name : sample;
            if (typeof name !== 'string') continue;
            const key = name.replace(/^minecraft:/, '');
            if (!/^(?!music\/|records\/)[a-z0-9_/-]+$/.test(key)) continue;
            const asset = objects['minecraft/sounds/' + key + '.ogg'];
            if (asset) entries.push(asset);
         }
         if (entries.length) events.set(event, entries);
      }
   }
   cache.set(client, { events, expires: performance.now() + 30_000 });
   return events;
}

/** Read a bounded local effect, skipping missing variants in partially installed packs.
 * @param version Installed Java release used by the project.
 * @param event Minecraft sound event, never a file path.
 * @param variant Nonnegative sample number, wrapped to the available variations.
 * @returns Ogg bytes or undefined when no playable object is installed.
 */
export async function sound(version: string, event: string, variant: number) {
   const { client } = resources(version);
   const entries = samples(client).get(event);
   if (!entries) return;
   for (let i = 0; i < entries.length; i++) {
      const file = assetFile(client, entries[(variant + i) % entries.length], 1_048_576);
      if (!file) continue;
      try {
         const data = await readFile(file);
         if (data.toString('ascii', 0, 4) === 'OggS') return data;
      } catch {
         continue;
      }
   }
}
