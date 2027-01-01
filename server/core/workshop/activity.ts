import { randomUUID } from 'node:crypto';

import type { ModelSummary } from '../../../shared/voxels.ts';
import { database, spaceAvailable, transaction } from '../projects/database.ts';
import { modelSize } from './model-schema.ts';
import type { prepareModel } from './models.ts';

const idleMs = 5 * 60_000;
type Candidate = ReturnType<typeof prepareModel>;

/** Track real workshop actions without exposing draft identifiers or editable data. No inputs.
 * @returns Per-connection lifecycle hooks for the four retained previews.
 */
export function modelActivity() {
   const session = randomUUID();
   const groups = new Map<string, string>();
   let expiry: NodeJS.Timeout | undefined;

   /** Drop a session's temporary cards when its connection closes. No inputs.
    * @returns Nothing.
    */
   function close() {
      process.off('exit', close);
      clearTimeout(expiry);
      if (groups.size && spaceAvailable())
         database.prepare('DELETE FROM model_activity WHERE session=?').run(session);
      groups.clear();
   }
   process.once('exit', close);

   /** Update the same card across edits, and retire evicted families.
    * @param id Session-private preview key.
    * @param candidate Validated family with a rendered thumbnail.
    * @param parent Previous preview when refining a draft.
    * @param evicted Preview leaving the bounded session cache.
    * @returns Nothing.
    */
   function record(id: string, candidate: Candidate, parent?: string, evicted?: string) {
      const { draft, cover, count } = candidate;
      const target = draft.replace;
      const group = target?.id ?? (parent && groups.get(parent)) ?? randomUUID();
      const now = Date.now();
      const old = evicted && groups.get(evicted);
      transaction(() => {
         if (
            old &&
            old !== group &&
            ![...groups].some(([key, value]) => key !== evicted && value === old)
         )
            database
               .prepare('DELETE FROM model_activity WHERE session=? AND id=?')
               .run(session, old);
         database.prepare('DELETE FROM model_activity WHERE updated < ?').run(now - idleMs);
         database
            .prepare(
               `INSERT OR REPLACE INTO model_activity(session,id,base,updated,name,style,size,count,cover)
            VALUES(?,?,?,?,?,?,?,?,?)`
            )
            .run(
               session,
               group,
               target?.revision ?? null,
               now,
               draft.name,
               draft.style ?? 'free',
               JSON.stringify(draft.design.size),
               count,
               target ? null : cover.image
            );
      });
      if (evicted) groups.delete(evicted);
      groups.set(id, group);
      clearTimeout(expiry);
      expiry = setTimeout(() => {
         if (spaceAvailable())
            database.prepare('DELETE FROM model_activity WHERE session=?').run(session);
      }, idleMs).unref();
   }

   /** Retire the whole activity when any revision is published.
    * @param id Published private preview key.
    * @returns Nothing.
    */
   function finish(id: string) {
      const group = groups.get(id);
      if (group)
         database
            .prepare('DELETE FROM model_activity WHERE session=? AND id=?')
            .run(session, group);
      groups.delete(id);
   }
   return { record, finish, close };
}

/** Join recent activity to the gallery without changing the published MCP library.
 * @param models Published families, newest first.
 * @returns Temporary cards and marked publications first, followed by unchanged models.
 */
export function galleryModels(models: ModelSummary[]): ModelSummary[] {
   const rows = database
      .prepare(
         'SELECT id,base,updated,name,style,size,count FROM model_activity WHERE updated>=? ORDER BY updated DESC'
      )
      .all(Date.now() - idleMs);
   if (!rows.length) return models;
   const byId = new Map(models.map((m) => [m.id, m]));
   const active: ModelSummary[] = [];
   for (const row of rows) {
      const id = String(row.id);
      const activity = Number(row.updated);
      if (row.base !== null) {
         const model = byId.get(id);
         if (model && model.revision === row.base) {
            active.push({ ...model, activity });
            byId.delete(id);
         }
      } else {
         active.push({
            id,
            name: String(row.name),
            style: row.style === 'minecraft' ? 'minecraft' : 'free',
            stage: 'sketch',
            revision: activity,
            updated: activity,
            count: Number(row.count),
            size: modelSize.parse(JSON.parse(String(row.size))),
            activity,
            temporary: true,
         });
      }
   }
   return [...active, ...byId.values()];
}

/** Read a rendered thumbnail only while its temporary card remains current.
 * @param id Public activity key, unrelated to the private preview ID.
 * @param revision Timestamp observed by the gallery.
 * @returns The matching PNG or undefined for a retired card.
 */
export function activityCover(id: string, revision: number) {
   if (revision < Date.now() - idleMs) return;
   return database
      .prepare('SELECT cover FROM model_activity WHERE id=? AND base IS NULL AND updated=?')
      .get(id, revision)?.cover;
}
