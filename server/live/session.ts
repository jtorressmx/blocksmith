import { randomUUID } from 'node:crypto';

import type { LiveActivity, LiveCursor, LiveEvent } from '../../shared/live.ts';
import type { Build, Project } from '../../shared/types.ts';
import { project } from '../core/queries.ts';
import { publish } from './channel.ts';
import { difference, geometry } from './geometry.ts';

const sessionId = randomUUID();
const publications = new Map<string, ReturnType<typeof publish>>();
let draft: { cursor: LiveCursor; build: Build } | undefined;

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
 * @returns Current effective public geometry, absent when there is no valid proposal.
 */
function snapshot(id: string): LiveEvent | undefined {
   if (draft?.build.id !== id) return;
   const { cursor, build } = draft;
   if (project(build.id).revision !== cursor.baseRevision) {
      retire('stale');
      return;
   }
   return { ...cursor, type: 'snapshot', geometry: geometry(build) };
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
      return announce(id).observed();
   });
   return { observed: observed ?? false };
}

/** Advance the public draft only after all validation and geometry resolution succeeded.
 * @param previous Effective cells before the accepted batch.
 * @param build Whole resolved proposal, shared by reference with the editor.
 * @param refining Whether the caller supplied the preceding private preview token.
 * @param zone Optional restriction for this batch.
 * @param origin Optional coordinate reference for this batch.
 * @param activity Optional player-facing description, never retained for replay.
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
         : { projectId, sessionId, draftId: randomUUID(), baseRevision, seq: 1 };
      draft = { cursor, build };
      const channel = announce(projectId);
      channel.touch(true);
      if (!channel.observed()) return;
      setImmediate(() => {
         observe(() => {
            if (draft?.cursor !== cursor || !channel.observed()) return;
            channel.send({
               ...cursor,
               type: 'segment',
               ...difference(previous, build),
               zone,
               origin,
               activity,
            });
         });
      });
   });
}

/** Emit a real review state without replaying inspection output or map notes.
 * @param build Exact draft that completed its review.
 * @returns Nothing.
 */
export function reviewed(build: Build): void {
   observe(() => {
      const channel = publications.get(build.id);
      if (draft?.build !== build || !channel?.observed()) return;
      const cursor = { ...draft.cursor, seq: draft.cursor.seq + 1 };
      draft.cursor = cursor;
      channel.send({ ...cursor, type: 'activity', message: 'Revisión completada' });
   });
}

/** End a proposal only after the saved revision has been confirmed.
 * @param saved Committed summary, absent for a preview with no writes.
 * @returns Nothing.
 */
export function committed(saved?: Project): void {
   observe(() => retire('discarded', saved));
}
