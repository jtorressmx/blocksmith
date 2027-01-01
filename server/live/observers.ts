import { z } from 'zod';

import { type LiveCursor, type LiveEvent, sameDraft } from '../../shared/live.ts';
import { UserError } from '../core/limits.ts';
import { project } from '../core/projects/queries.ts';
import { subscribe } from './channel.ts';
import { cursor } from './events.ts';

const request = z.strictObject({
   projectId: z.uuid(),
   viewerId: z.uuid(),
   cursor: cursor.optional(),
   close: z.literal(true).optional(),
});
const projects = new Map<string, ReturnType<typeof watch>>();
const waitMs = 12_000;
const renewalMs = 5000;

type Viewer = {
   connected?: boolean;
   pending?: (event?: LiveEvent) => void;
   expiry?: NodeJS.Timeout;
};

/** End only the indicated public draft without copying its model or activity.
 * @param event Latest cursor for this proposal.
 * @param type Reason the saved world should replace the draft.
 * @returns A terminal notification, independent of the saved revision sequence.
 */
function invalidate(event: LiveCursor, type: 'discarded' | 'stale'): LiveEvent {
   const { projectId, sessionId, draftId, baseRevision, seq } = event;
   return { projectId, sessionId, draftId, baseRevision, seq: seq + 1, type };
}

/** Share a single authenticated subscription and one bounded update across visible flights.
 * @param id Saved project UUID.
 * @returns Long-poll and cancellation operations for this project.
 */
function watch(id: string) {
   const viewers = new Map<string, Viewer>();
   let latest: LiveEvent | undefined;
   let lost: NodeJS.Timeout | undefined;
   let conflict: NodeJS.Timeout | undefined;
   let syncing = false;
   const channel = subscribe(id, receive, disconnect);

   /** Replace the one-event cache and wake all pending reads.
    * @param event Validated event from the selected MCP or a local invalidation.
    * @returns Nothing.
    */
   function receive(event: LiveEvent): void {
      if (
         event.type !== 'snapshot' &&
         event.type !== 'planning' &&
         latest &&
         sameDraft(latest, event) &&
         latest.seq >= event.seq
      )
         return;
      clearTimeout(lost);
      lost = undefined;
      clearTimeout(conflict);
      conflict = undefined;
      syncing = false;
      latest = event;
      for (const viewer of viewers.values()) viewer.pending?.(event);
   }

   /** Preserve the displayed model through brief interruptions while discovery retries. No inputs.
    * @returns Nothing.
    */
   function disconnect(): void {
      if (lost || !latest || terminal(latest)) return;
      const last = latest;
      lost = setTimeout(() => receive(invalidate(last, 'discarded')), 3500).unref();
   }

   /** Report connection changes before the first batch and detect independent writes.
    * No inputs.
    * @returns Nothing. A missing project also invalidates its draft.
    */
   function checkRevision(): void {
      if (!latest || terminal(latest)) {
         const connected = channel.connected();
         for (const viewer of viewers.values()) {
            if (viewer.connected !== connected) viewer.pending?.();
         }
         return;
      }
      if (conflict) return;
      try {
         if (project(id).revision === latest.baseRevision) return;
      } catch (error) {
         if (!(error instanceof UserError)) return;
      }
      const last = latest;
      conflict = setTimeout(() => receive(invalidate(last, 'stale')), 1000).unref();
      channel.resync();
   }

   const check = setInterval(checkRevision, 1000).unref();

   /** Release one lease and stop discovery when the final viewer leaves.
    * @param viewerId Identifier tied to one visible flight.
    * @returns Nothing.
    */
   function close(viewerId: string): void {
      const viewer = viewers.get(viewerId);
      if (!viewer) return;
      viewers.delete(viewerId);
      viewer.pending?.();
      clearTimeout(viewer.expiry);
      if (viewers.size) return;
      channel.close();
      clearInterval(check);
      clearTimeout(lost);
      clearTimeout(conflict);
      projects.delete(id);
   }

   /** Deliver a complete baseline or the very next batch, coalescing gaps for slow viewers.
    * @param viewerId Unique flight lease.
    * @param after Last applied cursor, omitted on entry or explicit resynchronization.
    * @param signal Local request lifetime.
    * @returns Authenticated connection state and the next event when available.
    */
   function poll(viewerId: string, after: LiveCursor | undefined, signal: AbortSignal) {
      const viewer: Viewer = viewers.get(viewerId) ?? {};
      if (!viewers.has(viewerId) && viewers.size >= 32)
         throw new UserError('Hay demasiadas vistas en vivo abiertas para este proyecto.');
      viewer.pending?.();
      clearTimeout(viewer.expiry);
      viewers.set(viewerId, viewer);
      return new Promise<{ connected: boolean; event?: LiveEvent }>((resolve) => {
         const timeout = setTimeout(finish, waitMs);
         signal.addEventListener('abort', abort, { once: true });

         /** Detach this flight when the adapter reports an aborted read. No inputs.
          * @returns Nothing.
          */
         function abort(): void {
            close(viewerId);
         }

         /** Complete this request and bound the time allowed for renewal.
          * @param event Next public update, absent for a timeout or cancellation.
          * @returns Nothing.
          */
         function finish(event?: LiveEvent): void {
            signal.removeEventListener('abort', abort);
            clearTimeout(timeout);
            viewer.pending = undefined;
            if (viewers.has(viewerId)) viewer.expiry = setTimeout(abort, renewalMs).unref();
            viewer.connected = channel.connected();
            resolve({ connected: viewer.connected, event });
         }

         /** Select a contiguous update without replaying past batches on entry.
          * @param event New arrival, or the cached event when polling starts.
          * @param fresh Whether the viewer was already waiting at arrival.
          * @returns Nothing.
          */
         function deliver(event?: LiveEvent, fresh = true): void {
            if (!event) return finish();
            if (lost) return;
            const same = after && sameDraft(after, event);
            if (same && event.seq === after.seq) return;
            if (terminal(event)) {
               if (after) finish(event);
               return;
            }
            if (
               event.type === 'snapshot' ||
               event.type === 'planning' ||
               (same && event.seq === after.seq + 1) ||
               (fresh && event.type === 'segment' && event.seq === 1)
            )
               return finish(event);
            if (!syncing) {
               syncing = true;
               channel.resync();
            }
         }

         viewer.pending = deliver;
         if (signal.aborted) return abort();
         if (latest) deliver(latest, false);
      });
   }
   return { poll, close };
}

/** Identify updates that end a proposal.
 * @param event Public event.
 * @returns Whether the receiver should hand off to saved geometry.
 */
function terminal(event: LiveEvent): boolean {
   return event.type === 'committed' || event.type === 'discarded' || event.type === 'stale';
}

/** Handle a same-origin, bounded live observation without granting edit access.
 * @param input Decoded request carrying only public identity and cursor fields.
 * @param signal Request cancellation from the HTTP or Electron adapter.
 * @returns The current connection state with an optional event, or an empty response on close.
 */
export async function observe(input: unknown, signal: AbortSignal) {
   const { projectId, viewerId, cursor: after, close } = request.parse(input);
   if (after && after.projectId !== projectId) throw new UserError('El proyecto cambió.');
   let group = projects.get(projectId);
   if (close || signal.aborted) {
      group?.close(viewerId);
      return {};
   }
   if (!group) {
      project(projectId);
      group = watch(projectId);
      projects.set(projectId, group);
   }
   return group.poll(viewerId, after, signal);
}
