import type { AnimalSpec } from '../../../shared/mod-rules.ts';

/** Encode a resource or pack descriptor without a byte order mark.
 * @param document JSON-compatible data.
 * @returns UTF-8 bytes for the archive entry.
 */
export function json(document: object): Buffer {
   return Buffer.from(JSON.stringify(document));
}

/** Build the manual testing function shared by both editions.
 * @param identifier Validated namespaced block ID.
 * @returns Commands that replace the floor and place one sample in empty space.
 */
export function testFunction(identifier: string): Buffer {
   return Buffer.from(
      'fill ~-2 ~-1 ~ ~2 ~-1 ~10 ' + identifier + '\nsetblock ~ ~ ~12 ' + identifier + ' keep\n'
   );
}

/** Assemble a manual animal demonstration for a fresh flat world.
 * @param spec Validated species and enabled interactions.
 * @returns Commands to spawn two adults, provide relevant items and optionally build a pond.
 */
export function animalTest(spec: AnimalSpec): Buffer {
   const id = spec.namespace + ':' + spec.path;
   const commands = spec.paddle
      ? ['fill ~-6 ~-3 ~3 ~6 ~-1 ~17 minecraft:clay', 'fill ~-4 ~-2 ~5 ~4 ~-1 ~15 minecraft:water']
      : [];
   commands.push(
      'summon ' + id + ' ~ ~ ~' + (spec.paddle ? '9' : '4'),
      'summon ' + id + ' ~2 ~ ~3'
   );
   if (spec.food !== 'none') commands.push('give @s minecraft:' + spec.food + ' 8');
   if (spec.milk) commands.push('give @s minecraft:bucket 1');
   return Buffer.from(commands.join('\n') + '\n');
}
