import { record } from './json.ts';
import type { Metadata } from './registry.ts';

const preferred = [
   'false',
   'none',
   'north',
   'y',
   '0',
   'bottom',
   'straight',
   'lower',
   'left',
   'single',
   'foot',
];

/**
 * Derive known visual properties for releases newer than the physical state dictionary.
 * @param id Bare name used to identify translucent materials and wall connections.
 * @param definition Blockstate variants and multipart conditions from the selected JAR.
 * @returns Supported properties with conventional defaults inferred from local resources.
 */
export function infer(id: string, definition: Record<string, unknown>): Metadata {
   const choices = new Map<string, Set<string>>();
   /**
    * Add the alternatives allowed by one visual condition.
    * @param key Name of a state property.
    * @param values Pipe-delimited alternatives.
    * @returns Nothing.
    */
   function add(key: string, values: string): void {
      if (!/^[a-z][a-z0-9_]*$/.test(key)) return;
      const options = choices.get(key) ?? new Set<string>();
      for (const value of values.split('|')) {
         if (/^[a-z0-9_]+$/.test(value)) options.add(value);
         if (value === 'true' || value === 'false') {
            options.add('false');
            options.add('true');
         }
      }
      if (options.size) choices.set(key, options);
   }
   /**
    * Collect clauses from nested boolean branches.
    * @param clause One multipart predicate.
    * @param depth Nesting level for the recursion bound.
    * @returns Nothing.
    */
   function visit(clause: unknown, depth: number): void {
      if (!record(clause) || depth > 12) return;
      for (const [key, value] of Object.entries(clause)) {
         if (typeof value === 'string') add(key, value);
         if (Array.isArray(value)) for (const item of value) visit(item, depth + 1);
      }
   }
   if (record(definition.variants)) {
      for (const key of Object.keys(definition.variants)) {
         for (const entry of key.split(',')) {
            const [property, value] = entry.split('=');
            if (value) add(property, value);
         }
      }
   }
   if (Array.isArray(definition.multipart)) {
      for (const part of definition.multipart) if (record(part)) visit(part.when, 0);
   }
   const properties: Metadata['properties'] = {};
   const defaults: Metadata['defaults'] = {};
   for (const [key, values] of choices) {
      if (id.endsWith('_wall') && values.has('low') && values.has('tall')) values.add('none');
      properties[key] = [...values];
      defaults[key] = preferred.find((option) => values.has(option)) ?? properties[key][0];
   }
   if (id.endsWith('_wall') && choices.get('up')?.has('true')) defaults.up = 'true';
   if (
      properties.lit &&
      ['campfire', 'soul_campfire', 'redstone_torch', 'redstone_wall_torch'].includes(id)
   )
      defaults.lit = 'true';
   const transparent =
      /(?:^|_)(?:glass|leaves|grate|spawner)$/.test(id) ||
      [
         'ice',
         'frosted_ice',
         'beacon',
         'honey_block',
         'slime_block',
         'vault',
         'water',
         'lava',
         'bubble_column',
      ].includes(id);
   const filter =
      id === 'tinted_glass'
         ? 15
         : id.endsWith('_leaves') ||
             [
                'ice',
                'frosted_ice',
                'water',
                'bubble_column',
                'lava',
                'honey_block',
                'slime_block',
             ].includes(id)
           ? 1
           : 0;
   return { properties, defaults, transparent, filter };
}
