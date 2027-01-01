import { readFile } from 'node:fs/promises';

import { effects } from '../../../shared/sounds.ts';
import { frames, species } from '../../../shared/types.ts';
import { UserError } from '../../core/limits.ts';
import { assetFile, assetIndexes } from './assets.ts';
import type { Client } from './installations.ts';
import { manifest, record } from './json.ts';
import { resources } from './resources.ts';

type Sample = { asset: unknown; file: string; pitch: number; volume: number };
const allowed = new Set<string>([
   ...Object.values(effects),
   'block.chiseled_bookshelf.insert',
   'block.chiseled_bookshelf.pickup',
   'block.shelf.activate',
   'block.shelf.deactivate',
   ...frames.flatMap((id) =>
      ['rotate_item', 'add_item', 'remove_item'].map((action) => 'entity.' + id + '.' + action)
   ),
   ...species.map((id) => 'entity.' + id + '.ambient'),
]);
const blockEffect =
   /^block\.[a-z0-9_]+\.(step|hit|open|close|click|click_on|click_off|extinguish|insert_fail|use)$/;
const instrument = /^block\.note_block\.[a-z0-9_]+$/;
const workshopEffect = /^(?:block|item|entity|weather|ambient|ui|particle)\.[a-z0-9_.]+$/;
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
         if (!allowed.has(event) && !workshopEffect.test(event)) continue;
         if (events.has(event) || !record(data) || !Array.isArray(data.sounds)) continue;
         const entries: Sample[] = [];
         const sounds: unknown[] = data.sounds;
         for (const sample of sounds.slice(0, 32)) {
            const clip: Record<string, unknown> = record(sample) ? sample : { name: sample };
            const { name, type, pitch, volume } = clip;
            if (typeof name !== 'string' || type === 'event') continue;
            const key = name.replace(/^minecraft:/, '');
            if (!/^(?!music\/|records\/)[a-z0-9_/-]+$/.test(key)) continue;
            const file = 'minecraft/sounds/' + key + '.ogg';
            const asset = objects[file];
            if (asset)
               entries.push({
                  asset,
                  file,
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
   if (!allowed.has(event) && !blockEffect.test(event) && !instrument.test(event)) return;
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

/** Enumerate locally available, non-music effects for one exact installed Java client.
 * @param version Selected installation key.
 * @param query Case-insensitive event substring.
 * @returns Event names and exact available sample indices.
 */
export function localEffects(version: string, query: string) {
   const { client, bedrock } = resources(version);
   if (bedrock || !client)
      throw new UserError('Esta edición no dispone de un índice local de efectos compatible.');
   return [...samples(client)]
      .filter(([event]) => event.includes(query.toLowerCase()))
      .map(([event, entries]) => ({
         event,
         variants: entries.flatMap(({ asset }, index) =>
            assetFile(client, asset, 1048576) ? [index] : []
         ),
      }))
      .filter((e) => e.variants.length);
}

/** Read only the requested sample, never substituting a different edition or variation.
 * @param version Installed release key.
 * @param event Indexed effect ID.
 * @param variant Exact zero-based variation.
 * @returns Transient audio bytes and the logical file name from the asset index.
 */
export async function localEffect(version: string, event: string, variant: number) {
   const { client, bedrock } = resources(version);
   const entry = client && !bedrock ? samples(client).get(event)?.[variant] : undefined;
   const file = client && entry && assetFile(client, entry.asset, 1048576);
   if (file) {
      const bytes = await readFile(file).catch(() => undefined);
      if (bytes) return { bytes, file: entry.file };
   }
   throw new UserError('El efecto local no está disponible en esta edición y versión.');
}
