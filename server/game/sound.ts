import { readFile } from 'node:fs/promises';

import { effects } from '../../shared/sounds.ts';
import { species } from '../../shared/types.ts';
import { assetFile, assetIndexes } from './assets.ts';
import type { Client } from './installations.ts';
import { manifest, record } from './json.ts';
import { resources } from './resources.ts';

type Sample = { asset: unknown; pitch: number; volume: number };
const allowed = new Set<string>([
   ...Object.values(effects),
   ...species.map((id) => 'entity.' + id + '.ambient'),
]);
const blockEffect =
   /^block\.[a-z0-9_]+\.(step|hit|open|close|click|click_on|click_off|extinguish|insert_fail|use)$/;
const instrument = /^block\.note_block\.[a-z0-9_]+$/;
const cache = new WeakMap<Client, { expires: number; events: Map<string, Sample[]> }>();

/** Index viewer effects, interaction sounds and supported species from the local registry.
 * @param client Installed release and profile whose objects can be played.
 * @returns Event names mapped to indexed samples, excluding music and indirect events.
 */
function samples(client: Client) {
   const cached = cache.get(client);
   if (cached && performance.now() < cached.expires) return cached.events;
   const events = new Map<string, Sample[]>();
   for (const objects of assetIndexes(client)) {
      const file = assetFile(client, objects['minecraft/sounds.json']);
      if (!file) continue;
      for (const [event, data] of Object.entries(manifest(file))) {
         if (!allowed.has(event) && !blockEffect.test(event) && !instrument.test(event)) continue;
         if (events.has(event) || !record(data) || !Array.isArray(data.sounds)) continue;
         const entries: Sample[] = [];
         const sounds: unknown[] = data.sounds;
         for (const sample of sounds.slice(0, 32)) {
            const clip: Record<string, unknown> = record(sample) ? sample : { name: sample };
            const { name, type, pitch, volume } = clip;
            if (typeof name !== 'string' || type === 'event') continue;
            const key = name.replace(/^minecraft:/, '');
            if (!/^(?!music\/|records\/)[a-z0-9_/-]+$/.test(key)) continue;
            const asset = objects['minecraft/sounds/' + key + '.ogg'];
            if (asset)
               entries.push({
                  asset,
                  pitch: typeof pitch === 'number' ? Math.min(2, Math.max(0.5, pitch)) : 1,
                  volume: typeof volume === 'number' ? Math.min(1, Math.max(0, volume)) : 1,
               });
         }
         if (entries.length) events.set(event, entries);
      }
   }
   cache.set(client, { events, expires: performance.now() + 30_000 });
   return events;
}

/** Read a bounded local effect, skipping missing variants in partially installed packs.
 * @param version Project registry, optionally backed by local sound assets.
 * @param event Minecraft sound event, never a file path.
 * @param variant Nonnegative sample number, wrapped to the available variations.
 * @returns Ogg bytes and playback settings or undefined when no playable object is installed.
 */
export async function sound(version: string, event: string, variant: number) {
   const { client } = resources(version);
   if (!client) return;
   const entries = samples(client).get(event);
   if (!entries) return;
   for (let i = 0; i < entries.length; i++) {
      const { asset, pitch, volume } = entries[(variant + i) % entries.length];
      const file = assetFile(client, asset, 1_048_576);
      if (!file) continue;
      try {
         const data = await readFile(file);
         if (data.toString('ascii', 0, 4) === 'OggS') return { bytes: data, pitch, volume };
      } catch {
         continue;
      }
   }
}
