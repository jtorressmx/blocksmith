export const channels = [
   ['master', 'General'],
   ['ambience', 'Ambiente'],
   ['weather', 'Clima'],
   ['blocks', 'Bloques'],
   ['entities', 'Entidades'],
   ['steps', 'Pasos'],
] as const;

type Volume = Record<(typeof channels)[number][0], number> & { muted: boolean };
export type Channel = Exclude<keyof Volume, 'master' | 'muted'>;
export const defaults: Readonly<Volume> = {
   master: 0.7,
   ambience: 0.45,
   weather: 0.55,
   blocks: 0.65,
   entities: 0.6,
   steps: 0.75,
   muted: false,
};

const storageKey = 'viewer-volume';
const listeners = new Set<() => void>();
let current = restore();

/** Recover valid levels independently, preserving an explicit mute. No inputs.
 * @returns The saved mix with defaults for absent or invalid fields.
 */
function restore(): Readonly<Volume> {
   try {
      const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (!value || typeof value !== 'object') return defaults;
      const saved = new Map<string, unknown>(Object.entries(value));
      const mix = { ...defaults, muted: saved.get('muted') === true };
      for (const [key] of channels) {
         const level = saved.get(key);
         if (typeof level === 'number' && level >= 0 && level <= 1) mix[key] = level;
      }
      return mix;
   } catch {
      return defaults;
   }
}

/** Read the current mix without touching storage. No inputs.
 * @returns A stable snapshot of all normalized levels and the mute switch.
 */
export function volume() {
   return current;
}

/** Observe live changes from either sound panel.
 * @param listener Called without arguments whenever the mix changes.
 * @returns A no-argument unsubscribe function.
 */
export function subscribeVolume(listener: () => void) {
   listeners.add(listener);
   return () => listeners.delete(listener);
}

/** Apply and remember a full mixer snapshot.
 * @param next Normalized levels and independent mute state.
 * @param next.master Overall output level.
 * @param next.ambience Background level.
 * @param next.weather Precipitation and thunder level.
 * @param next.blocks Nearby block and fluid level.
 * @param next.entities Calls from nearby or selected figures.
 * @param next.steps Movement level.
 * @param next.muted Silence all channels while retaining their levels.
 * @returns Whether the change will survive a reload.
 */
export function setVolume(next: Readonly<Volume>) {
   current = next;
   for (const listener of listeners) listener();
   try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      return true;
   } catch {
      return false;
   }
}
