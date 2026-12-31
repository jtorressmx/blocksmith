import { json, record } from './json.ts';
import type { Resources } from './resources.ts';
import type { State } from '../states/state.ts';

const sets = new WeakMap<Resources, Map<string, Set<string> | undefined>>();

/**
 * Expand a vanilla block tag from the installation, visiting each referenced group once.
 * @param assets Resources for the current version.
 * @param name Bare tag path relative to the block tag directory.
 * @returns Member IDs, or undefined when the client omits the definition.
 */
function members(assets: Resources, name: string): Set<string> | undefined {
   const tags = sets.get(assets) ?? new Map<string, Set<string> | undefined>();
   if (tags.has(name)) return tags.get(name);
   sets.set(assets, tags);
   const result = new Set<string>();
   const pending = [name];
   const visited = new Set<string>();
   while (pending.length) {
      const tag = pending.pop();
      if (!tag || visited.has(tag)) continue;
      visited.add(tag);
      const data =
         assets.files.get('data/minecraft/tags/block/' + tag + '.json') ??
         assets.files.get('data/minecraft/tags/blocks/' + tag + '.json');
      const { values } = json(data);
      if (!Array.isArray(values)) {
         if (tag === name) {
            tags.set(name, undefined);
            return;
         }
         continue;
      }
      for (const value of values) {
         const key = record(value) ? value.id : value;
         if (typeof key !== 'string') continue;
         if (key.startsWith('#')) pending.push(key.slice(1).replace(/^minecraft:/, ''));
         else result.add(key.replace(/^minecraft:/, ''));
      }
   }
   tags.set(name, result);
   return result;
}

/**
 * Check installation-specific block membership with a fallback for missing tag files.
 * @param state Block to classify, or air.
 * @param tag Vanilla group identifier without the namespace.
 * @param fallback Expected membership on releases without this tag.
 * @returns Whether the occupied block belongs to the group.
 */
export function tagged(state: State | undefined, tag: string, fallback = false): boolean {
   return !!state && (members(state.entry.assets, tag)?.has(state.id) ?? fallback);
}
