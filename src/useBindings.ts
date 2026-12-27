import { useSyncExternalStore } from 'react';

import { getBindings, subscribeBindings } from './bindings.ts';

/** Keep the editor and camera hints synchronized. No inputs.
 * @returns Current movement keys including changes made during this session.
 */
export function useBindings() {
   return useSyncExternalStore(subscribeBindings, getBindings);
}
