import { randomUUID } from 'node:crypto';

import manifest from '../../package.json' with { type: 'json' };
import type { LiveActivity, LiveCursor, LiveEvent } from '../../shared/live.ts';
import type { Build, Project } from '../../shared/types.ts';
import { project } from '../core/queries.ts';
import { publish } from './channel.ts';
import { difference, geometry } from './geometry.ts';

const sessionId = randomUUID();
const publications = new Map<string, ReturnType<typeof publish>>();
const plans = new Map<string, Extract<LiveEvent, { type: 'planning' }>>();
let draft: { cursor: LiveCursor; build: Build; activity?: LiveActivity } | undefined;

/** Isolate the optional local transport from all editor and stdio responses.
 * @param action Synchronous operation receiving no arguments, returning an optional public value.
 * @returns The operation result or undefined when observation is unavailable.
 */
function observe<T>(action: () => T): T | undefined {
   try {
      return action();
   } catch {
      for (const channel of publications.values()) channel.close();
      publications.clear();
      plans.clear();
      return undefined;
   }
}

/** Retire the public proposal without affecting the private preview or undo history.
 * @param type Reason to return to the saved model.
 * @param saved Confirmed revision and snapshot for a successful commit.
 * @returns Nothing.
 */
function retire(type: 'discarded' | 'stale', saved?: Project): void {
   if (!draft) return;
   const { cursor } = draft;
   draft = undefined;
   const channel = publications.get(cursor.projectId);
   channel?.touch(false);
   if (!channel?.observed()) return;
   const end = { ...cursor, seq: cursor.seq + 1 };
   channel.send(
      saved
         ? { ...end, type: 'committed', revision: saved.revision, snapshot: saved.snapshot }
         : { ...end, type }
   );
}

/** Recheck the saved reference before admitting a late subscriber.
 * @param id Project selected by this authenticated subscription.
 * @returns Current geometry and latest public task, or only the task before drafting.
 */
function snapshot(id: string): LiveEvent | undefined {
   if (draft?.build.id !== id) {
      const plan = plans.get(id);
      if (plan && project(id).revision === plan.baseRevision) return plan;
      plans.delete(id);
      return;
   }
   const { cursor, build, activity } = draft;
   if (project(build.id).revision !== cursor.baseRevision) {
      retire('stale');
      return;
   }
   return { ...cursor, type: 'snapshot', geometry: geometry(build), activity };
}

/** Keep the active draft discoverable while a second project awaits its first batch.
 * @param id Project receiving activity from this client.
 * @returns Its current publication when available.
 */
function announce(id: string) {
   const current = publications.get(id);
   if (current) return current;
   for (const [projectId, channel] of publications) {
      if (draft?.build.id === projectId) continue;
      publications.delete(projectId);
      plans.delete(projectId);
      channel.close();
   }
   const channel = publish(sessionId, id, () => snapshot(id));
   publications.set(id, channel);
   if (draft?.build.id === id) channel.touch(true);
   return channel;
}

/** Report authenticated subscribers at the instant of a successful tool call.
 * @param id Inspected, created or edited project.
 * @param revision Stored revision seen by the operation.
 * @returns A presence hint that never requires polling by the agent.
 */
export function presence(id: string, revision: number) {
   const observed = observe(() => {
      if (draft?.build.id === id && draft.cursor.baseRevision !== revision) retire('stale');
      if (plans.get(id)?.baseRevision !== revision) plans.delete(id);
      return announce(id).observed();
   });
   return { observed: observed ?? false, mcpVersion: manifest.version };
}

/** Announce a public task without creating a draft, writing history or transferring blocks.
 * @param id Project currently being worked on.
 * @param revision Current saved revision, verified by the caller.
 * @param message Validated public sentence, never a prompt or private tool output.
 * @param phase Optional stage label for the flight overlay.
 * @returns Current subscriber presence. Only the latest task is kept in session memory.
 */
export function progress(
   id: string,
   revision: number,
   message: string,
   phase?: LiveActivity['phase']
) {
   const live = presence(id, revision);
   observe(() => {
      const channel = publications.get(id);
      if (!channel) return;
      if (draft?.build.id === id) {
         const cursor = { ...draft.cursor, seq: draft.cursor.seq + 1 };
         draft.cursor = cursor;
         draft.activity = { message, phase };
         if (live.observed) channel.send({ ...cursor, type: 'activity', message, phase });
         return;
      }
      const last = plans.get(id);
      const event = {
         type: 'planning' as const,
         mcpVersion: manifest.version,
         projectId: id,
         sessionId,
         baseRevision: revision,
         draftId: last?.draftId ?? randomUUID(),
         seq: (last?.seq ?? 0) + 1,
         message,
         phase,
      };
      plans.set(id, event);
      if (live.observed) channel.send(event);
   });
   return live;
}

/** Describe only observable geometry when the client provided no public caption.
 * @param delta Changed cells and removals of an accepted batch.
 * @returns Concise Spanish fallback independent of map names, notes and prompts.
 */
function describeBatch(delta: ReturnType<typeof difference>): string {
   const { blocks, removed, palette } = delta;
   if (!blocks.length && !removed.length) return 'Lote revisado sin cambios visibles.';
   let low = Infinity,
      high = -Infinity;
   for (const cells of [blocks, removed]) {
      for (const [, y] of cells) {
         low = Math.min(low, y);
         high = Math.max(high, y);
      }
   }
   const layers = low === high ? 'Y ' + low : 'Y ' + low + ' a ' + high;
   const states = palette.map((state) => state.split('[')[0]);
   const details = [
      [/(?:bed|bookshelf|lectern|chest|barrel|furnace|table)$/, 'mobiliario'],
      [/(?:stairs|ladder)$/, 'escaleras'],
      [/(?:lantern|torch|glowstone|froglight|end_rod)$/, 'iluminación'],
      [/(?:glass|glass_pane)$/, 'cristal'],
      [/(?:grass_block|dirt|sand|water|leaves)$/, 'paisaje'],
   ] as const;
   const parts = details
      .filter(([pattern]) => states.some((state) => pattern.test(state)))
      .map(([, name]) => name);
   const count = blocks.length + removed.length;
   return (
      (count === 1 ? '1 cambio' : count + ' cambios') +
      ' en ' +
      layers +
      (parts.length ? ' · ' + parts.slice(0, 3).join(', ') : '') +
      '.'
   );
}

/** Advance the public draft only after all validation and geometry resolution succeeded.
 * @param previous Effective cells before the accepted batch.
 * @param build Whole resolved proposal, shared by reference with the editor.
 * @param refining Whether the caller supplied the preceding private preview token.
 * @param zone Optional restriction for this batch.
 * @param origin Optional coordinate reference for this batch.
 * @param activity Optional player-facing description for this stage.
 * @returns Nothing. Diffing is deferred until after the tool handler returns.
 */
export function showBatch(
   previous: Pick<Build, 'blocks' | 'palette'>,
   build: Build,
   refining: boolean,
   zone?: string,
   origin?: string,
   activity?: LiveActivity
): void {
   observe(() => {
      const { id: projectId, revision: baseRevision } = build;
      if (!refining) retire('discarded');
      const cursor = draft
         ? { ...draft.cursor, seq: draft.cursor.seq + 1 }
         : {
              projectId,
              sessionId,
              draftId: randomUUID(),
              baseRevision,
              seq: 1,
              mcpVersion: manifest.version,
           };
      plans.delete(projectId);
      draft = { cursor, build, activity };
      const channel = announce(projectId);
      channel.touch(true);
      if (!channel.observed()) return;
      setImmediate(() => {
         observe(() => {
            if (draft?.cursor !== cursor || !channel.observed()) return;
            const delta = difference(previous, build);
            if (!activity?.message) draft.activity = { ...activity, message: describeBatch(delta) };
            channel.send({
               ...cursor,
               type: 'segment',
               ...delta,
               zone,
               origin,
               activity: draft.activity,
            });
         });
      });
   });
}

/** End a proposal only after the saved revision has been confirmed.
 * @param saved Committed summary, absent for a preview with no writes.
 * @returns Nothing.
 */
export function committed(saved?: Project): void {
   observe(() => retire('discarded', saved));
}
