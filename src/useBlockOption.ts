import { useState } from 'react';

type Option = 'panel' | 'sidebar' | 'wide' | 'quantities' | 'inspection' | 'coordinates';

/** Keep a block panel preference for this window, even when switching projects.
 * @param option Preference name within the block panel.
 * @param initial Default when the preference has not been saved.
 * @returns The current flag and a toggle taking no arguments.
 */
export function useBlockOption(option: Option, initial = true) {
   const key = 'block-' + option;
   const [enabled, set] = useState(() => {
      try {
         const stored = sessionStorage.getItem(key);
         return stored === null ? initial : stored === 'visible';
      } catch {
         return initial;
      }
   });

   /** Toggle the option even when session storage is unavailable. No inputs.
    * @returns Nothing.
    */
   function toggle() {
      set(!enabled);
      try {
         sessionStorage.setItem(key, enabled ? 'hidden' : 'visible');
      } catch {
         return;
      }
   }

   return [enabled, toggle] as const;
}
