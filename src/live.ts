import {
   applySegment,
   type LiveActivity,
   type LiveCursor,
   type LiveEvent,
   sameDraft,
} from '../shared/live.ts';
import type { Build } from '../shared/types.ts';
import { observe } from './client.ts';

export type Draft = {
   draftId: string;
   build: Build;
   segment: boolean;
   message?: string;
   phase?: LiveActivity['phase'];
   committed?: { revision: number; snapshot: number };
};

/** Follow one visible flight with a single outstanding long poll.
 * @param saved Complete saved model to use for the first delta and map reference.
 * @param display Receives a new whole-project draft, or undefined to restore the saved scene.
 * @param refresh Reloads the library without arguments after a revision change.
 * @returns A saved-model handoff and an explicit unsubscribe operation.
 */
export function subscribe(
   saved: Build,
   display: (draft?: Draft) => void,
   refresh: () => Promise<void>
) {
   const viewerId = crypto.randomUUID();
   const controller = new AbortController();
   const { signal } = controller;
   let timer: ReturnType<typeof setTimeout> | undefined;
   let expiry: ReturnType<typeof setTimeout> | undefined;
   let cursor: LiveCursor | undefined;
   let draft: Draft | undefined;

   /** Replace the single public message, expiring it without changing the model or cursor.
    * @param next Complete state, omitted to withdraw the current proposal.
    * @returns Nothing.
    */
   function show(next?: Draft) {
      clearTimeout(expiry);
      if (next?.message)
         expiry = setTimeout(() => show({ ...next, message: undefined, phase: undefined }), 10000);
      if (draft !== next) display(next);
      draft = next;
   }

   /** Keep the proposal identity across contiguous batches, including activity-only updates.
    * @param event Server-validated observation.
    * @returns Whether the saved project must be refreshed before continuing.
    */
   function accept(event: LiveEvent) {
      const { projectId, sessionId, draftId, baseRevision, seq } = event;
      if (projectId !== saved.id) throw new RangeError('Unexpected project');
      const same = cursor && sameDraft(cursor, event);
      if (cursor && same && seq <= cursor.seq) return false;
      const previous = same ? draft : undefined;
      const contiguous = cursor && same && seq === cursor.seq + 1;
      cursor = { projectId, sessionId, draftId, baseRevision, seq };
      switch (event.type) {
         case 'stale':
         case 'discarded':
            if (event.type === 'discarded') cursor = undefined;
            show();
            return event.type === 'stale';
         case 'committed': {
            const { revision, snapshot } = event;
            if (previous && saved.revision < revision)
               show({
                  ...previous,
                  committed: { revision, snapshot },
                  message: undefined,
                  phase: undefined,
               });
            else show();
            return saved.revision < revision;
         }
      }
      if (baseRevision !== saved.revision) {
         cursor = undefined;
         if (!draft?.committed) show();
         return true;
      }
      if (event.type === 'activity') {
         if (!contiguous || !previous) throw new RangeError('Missing proposal');
         show({ ...previous, message: event.message, phase: undefined });
         return false;
      }
      if (event.type === 'segment' && seq !== 1 && (!contiguous || !previous))
         throw new RangeError('Missing batch');
      if (event.type === 'segment' && previous && !event.blocks.length && !event.removed.length) {
         show({ ...previous, phase: event.activity?.phase, message: event.activity?.message });
         return false;
      }
      const geometry =
         event.type === 'snapshot' ? event.geometry : applySegment(previous?.build ?? saved, event);
      if (geometry.snapshot !== saved.snapshot) throw new RangeError('Unexpected map');
      show({
         draftId,
         build: {
            ...saved,
            ...geometry,
            count: geometry.blocks.length,
            support: undefined,
            stackSizes: undefined,
         },
         segment: event.type === 'segment',
         phase: event.type === 'segment' ? event.activity?.phase : undefined,
         message:
            event.type === 'segment'
               ? (event.activity?.message ?? 'Actualizando bloques')
               : undefined,
      });
      return false;
   }

   /** Renew the bounded read or request a fresh snapshot after a gap or disconnect. No inputs.
    * @returns Completion when the observation ends.
    */
   async function poll() {
      while (!signal.aborted) {
         try {
            const { event } = await observe(saved.id, viewerId, signal, cursor);
            if (signal.aborted) return;
            if (!event || !accept(event)) continue;
            await refresh();
            if (signal.aborted) return;
            if (!cursor) {
               timer = setTimeout(poll, 500);
               return;
            }
         } catch {
            if (signal.aborted) return;
            cursor = undefined;
            if (!draft?.committed) show();
            timer = setTimeout(poll, 1000);
            return;
         }
      }
   }

   void poll();
   return {
      /** Hand over to the confirmed saved model, retaining the cursor for the next poll.
       * @param next Complete saved model read after a library change.
       * @returns Nothing.
       */
      update(next: Build) {
         const commit = draft?.committed;
         if (commit && next.revision === commit.revision && next.snapshot !== commit.snapshot)
            cursor = undefined;
         saved = next;
         if (draft && draft.build.revision !== saved.revision) show();
      },
      /** Release the pending read and viewer lease. No inputs.
       * @returns Nothing. An unreachable server also expires the lease.
       */
      close() {
         controller.abort();
         clearTimeout(timer);
         show();
         void observe(saved.id, viewerId).catch(() => undefined);
      },
   };
}
