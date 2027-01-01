import type { Setup } from '../../shared/api.ts';
import { database } from '../core/projects/database.ts';
import { create, list } from '../core/index.ts';
import { plan } from '../design/index.ts';

const bedrockExamples = ['Cabaña del bosque', 'Santuario del cerezo', 'Puente de piedra'];

/** Preserve the original Java welcome and offer Bedrock examples once per library.
 * @param setup Available editions, releases and compatible template names.
 * @returns Nothing.
 */
export function starters({ versions, templates }: Setup): void {
   const available = versions.filter(({ id }) => templates[id].length);
   const java = available.find((version) => version.edition === 'java');
   const bedrock = available.find((version) => version.edition === 'bedrock');
   if (!java && !bedrock) return;
   database.exec('CREATE TABLE IF NOT EXISTS welcome (done INTEGER PRIMARY KEY) STRICT');
   const welcome = database.prepare('INSERT OR IGNORE INTO welcome VALUES (?)');
   if (welcome.run(1).changes && java && !list().length)
      for (const name of templates[java.id].toReversed()) create(name, java.id, plan(name));
   if (!bedrock || !welcome.run(2).changes) return;
   const existing = new Set(
      list()
         .filter((p) => p.edition === 'bedrock')
         .map((p) => p.name)
   );
   for (const name of bedrockExamples.toReversed()) {
      if (templates[bedrock.id].includes(name) && !existing.has(name))
         create(name, bedrock.id, plan(name));
   }
}
