export const channels = [
   ['master', 'General'],
   ['weather', 'Clima'],
   ['blocks', 'Bloques'],
   ['entities', 'Entidades'],
   ['steps', 'Pasos'],
] as const;

type Levels = Record<(typeof channels)[number][0], number>;
type Volume = Levels & { muted: boolean; previous: Partial<Levels> };
export type Channel = Exclude<keyof Levels, 'master'>;
export const defaults: Readonly<Volume> = {
   master: 0.7,
   weather: 0.55,
   blocks: 0.65,
   entities: 0.6,
   steps: 0.75,
   muted: false,
   previous: {},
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
      const mix: Volume = { ...defaults, muted: saved.get('muted') === true, previous: {} };
      const previous = saved.get('previous');
      for (const [key] of channels) {
         const level = saved.get(key);
         if (typeof level === 'number' && level >= 0 && level <= 1) mix[key] = level;
         const last = previous && typeof previous === 'object' && Reflect.get(previous, key);
         if (typeof last === 'number' && last > 0 && last <= 1) mix.previous[key] = last;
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

/** Adjust one channel and remember its last audible level when silenced.
 * @param key Channel to adjust.
 * @param level Normalized level, or omit to toggle silence.
 * @returns Whether the change will survive a reload.
 */
export function changeVolume(key: keyof Levels, level?: number) {
   const silent = !current[key] || (key === 'master' && current.muted);
   const restored = current[key] || current.previous[key] || defaults[key];
   const next = level ?? (silent ? restored : 0);
   const previous = { ...current.previous };
   if (level === undefined && !silent) previous[key] = restored;
   else delete previous[key];
   return setVolume({
      ...current,
      [key]: next,
      previous,
      muted: key !== 'master' && current.muted,
   });
}

/** Apply and remember a full mixer snapshot.
 * @param next Normalized levels and independent mute state.
 * @param next.master Overall output level.
 * @param next.weather Precipitation and thunder level.
 * @param next.blocks Nearby block and fluid level.
 * @param next.entities Calls from nearby or selected figures.
 * @param next.steps Movement level.
 * @param next.muted Silence all channels while retaining their levels.
 * @param next.previous Last audible levels for restoring silent channels.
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
