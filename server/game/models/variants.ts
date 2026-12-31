import { record } from '../resources/json.ts';
import type { State } from '../states/state.ts';

export type Variant = { model: string; x: number; y: number; uvlock: boolean };

/**
 * Evaluate variant or multipart conditions including nested OR and AND expressions.
 * @param rule State predicate from the resource definition.
 * @param fields Effective properties after applying the user's overrides.
 * @param depth Maximum recursion guard for local assets.
 * @returns Whether the part should be rendered.
 */
function matches(rule: unknown, fields: State['fields'], depth = 0): boolean {
   if (!record(rule) || depth > 12) return false;
   for (const [name, test] of Object.entries(rule)) {
      if (Array.isArray(test) && (name === 'OR' || name === 'AND')) {
         const result = test[name === 'OR' ? 'some' : 'every']((part) =>
            matches(part, fields, depth + 1)
         );
         if (!result) return false;
      } else if (typeof test === 'string') {
         const inverted = test.startsWith('!');
         const values = (inverted ? test.slice(1) : test).split('|');
         if (values.includes(fields[name]) === inverted) return false;
      } else return false;
   }
   return true;
}

/**
 * Choose a stable representative when the game offers several random alternatives.
 * @param value Single model reference or weighted list of equivalents.
 * @returns Validated model location and orthogonal rotations, if available.
 */
function choose(value: unknown): Variant | undefined {
   const selected = Array.isArray(value) ? value[0] : value;
   if (!record(selected) || typeof selected.model !== 'string') return;
   const { model, x, y, uvlock } = selected;
   return {
      model: model.replace(/^minecraft:/, ''),
      x: typeof x === 'number' && x % 90 === 0 ? x : 0,
      y: typeof y === 'number' && y % 90 === 0 ? y : 0,
      uvlock: uvlock === true,
   };
}

/**
 * Resolve blockstate references such as stair shapes, doors and fence connections.
 * @param state Validated block and selected properties.
 * @returns Ordered model applications, one per active part.
 */
export function variants(state: State): Variant[] {
   const { definition } = state.entry;
   const parts: Variant[] = [];
   if (record(definition.variants)) {
      for (const [key, value] of Object.entries(definition.variants)) {
         const rule = Object.fromEntries(
            key
               .split(',')
               .filter(Boolean)
               .map((term) => term.split('='))
         );
         if (!matches(rule, state.fields)) continue;
         const part = choose(value);
         if (part) parts.push(part);
         break;
      }
   }
   if (Array.isArray(definition.multipart)) {
      for (const entry of definition.multipart) {
         if (!record(entry) || (entry.when && !matches(entry.when, state.fields))) continue;
         const part = choose(entry.apply);
         if (part) parts.push(part);
      }
   }
   return parts;
}
