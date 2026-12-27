import type { Setup } from '../shared/api.ts';
import { database } from './core/database.ts';
import { create, list } from './core/index.ts';
import { plan } from './design/index.ts';

/** Populate a fresh library once, never restoring deleted examples.
 * @param setup Installed versions and compatible names.
 * @returns Nothing.
 */
export function starters(setup: Setup) {
   const version = setup.versions.find(({ id }) => setup.templates[id].length);
   if (!version) return;
   database.exec('CREATE TABLE IF NOT EXISTS welcome (done INTEGER PRIMARY KEY) STRICT');
   if (!database.prepare('INSERT OR IGNORE INTO welcome VALUES (1)').run().changes || list().length)
      return;
   for (const name of setup.templates[version.id].toReversed())
      create(name, version.id, plan(name));
}
