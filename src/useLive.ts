import { useEffectEvent, useLayoutEffect, useRef, useState } from 'react';

import type { LiveActivity } from '../shared/live.ts';
import type { Build } from '../shared/types.ts';
import { type Draft, subscribe } from './live.ts';

/** Observe the saved project only while an enabled flight is actually visible.
 * @param build Last confirmed whole project, absent during initial load.
 * @param enabled Whether the user has enabled live previews in the active flight.
 * @param refresh Reloads library metadata without arguments after a revision change.
 * @returns Publisher presence, pre-draft task and a draft matching this flight's saved revision.
 */
export function useLive(build: Build | undefined, enabled: boolean, refresh: () => Promise<void>) {
   const [draft, display] = useState<Draft>();
   const [task, planning] = useState<LiveActivity>();
   const [connected, connection] = useState<boolean>();
   const flight = useRef<ReturnType<typeof subscribe> | undefined>(undefined);
   const ready = enabled && !!build;
   /** Read the last confirmed base without restarting the subscription. No inputs.
    * @returns The latest saved model, if loaded.
    */
   const saved = useEffectEvent(() => build);
   useLayoutEffect(() => {
      if (!ready) return;
      /** Unregister this viewer on hide, navigation or mode change. No inputs.
       * @returns Nothing.
       */
      function close() {
         flight.current?.close();
         flight.current = undefined;
      }
      /** Start with a new snapshot after a tab or cached page is restored. No inputs.
       * @returns Nothing.
       */
      function sync() {
         if (document.hidden) return close();
         const base = saved();
         if (base) flight.current ??= subscribe(base, display, refresh, connection, planning);
      }
      document.addEventListener('visibilitychange', sync);
      window.addEventListener('pageshow', sync);
      window.addEventListener('pagehide', close);
      sync();
      return () => {
         document.removeEventListener('visibilitychange', sync);
         window.removeEventListener('pageshow', sync);
         window.removeEventListener('pagehide', close);
         close();
      };
   }, [ready, refresh]);
   useLayoutEffect(() => {
      if (build) flight.current?.update(build);
   }, [build]);
   return {
      connected: ready ? connected : undefined,
      task: ready ? task : undefined,
      draft: ready && draft?.build.revision === build.revision ? draft : undefined,
   };
}
