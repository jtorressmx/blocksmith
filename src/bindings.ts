export const movement = ['forward', 'left', 'back', 'right'] as const;
const vertical = ['jump', 'crouch'] as const;
export const actions = [...movement, ...vertical, 'run', 'interact'] as const;
export type Action = (typeof actions)[number];
export type Bindings = Readonly<Record<Action, string>>;

export const defaults: Bindings = {
   forward: 'KeyW',
   left: 'KeyA',
   back: 'KeyS',
   right: 'KeyD',
   jump: 'Space',
   crouch: 'Shift',
   run: 'Control',
   interact: 'KeyE',
};

const names = new Map([
   ['Space', 'Espacio'],
   ['Shift', 'Shift'],
   ['Control', 'Ctrl'],
   ['Alt', 'Alt'],
   ['Enter', 'Enter'],
   ['Backspace', 'Retroceso'],
   ['Delete', 'Supr'],
   ['Insert', 'Insert'],
   ['Home', 'Inicio'],
   ['End', 'Fin'],
   ['PageUp', 'Re Pág'],
   ['PageDown', 'Av Pág'],
   ['CapsLock', 'Bloq Mayús'],
   ['Comma', ','],
   ['Period', '.'],
   ['Slash', '/'],
   ['Backslash', '\\'],
   ['IntlBackslash', '<'],
   ['Minus', '-'],
   ['Equal', '='],
   ['BracketLeft', '['],
   ['BracketRight', ']'],
   ['Semicolon', ';'],
   ['Quote', "'"],
   ['Backquote', '`'],
   ['NumpadEnter', 'Num Enter'],
   ['NumpadAdd', 'Num +'],
   ['NumpadSubtract', 'Num -'],
   ['NumpadMultiply', 'Num ×'],
   ['NumpadDivide', 'Num /'],
   ['NumpadDecimal', 'Num .'],
   ['ArrowUp', 'Arriba'],
   ['ArrowDown', 'Abajo'],
   ['ArrowLeft', 'Izquierda'],
   ['ArrowRight', 'Derecha'],
]);
const modes: Record<'walk' | 'fly', Action[]> = {
   walk: [...actions],
   fly: [...movement, ...vertical, 'interact'],
};

/** Normalize both sides of modifier keys and handle devices without scan codes.
 * @param code Physical keyboard code when available.
 * @param key Optional key value supplied by virtual or remote keyboards.
 * @returns Canonical code for matching and storage.
 */
export function keyCode(code: string, key = '') {
   if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
   if (code === 'ControlLeft' || code === 'ControlRight') return 'Control';
   if (code === 'AltLeft' || code === 'AltRight') return 'Alt';
   if (!code || code === 'Unidentified') {
      if (/^[a-z]$/i.test(key)) return 'Key' + key.toUpperCase();
      if (/^[0-9]$/.test(key)) return 'Digit' + key;
      if (key === ' ') return 'Space';
      if (names.has(key) || key === 'Escape') return key;
   }
   return code;
}

/** Translate a keyboard code for the Spanish controls and viewer hints.
 * @param code Canonical keyboard code.
 * @returns Short printable label or an empty string for unsupported keys.
 */
export function keyLabel(code: string) {
   if (/^(Key[A-Z]|Digit[0-9])$/.test(code)) return code.slice(-1);
   if (/^Numpad[0-9]$/.test(code)) return 'Num ' + code.slice(-1);
   if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code;
   return names.get(code) ?? '';
}

/** Check for duplicate keys among actions available at the same time.
 * @param keys Current bindings.
 * @param action Action to change.
 * @param code Proposed canonical keyboard code.
 * @returns All other actions sharing the key in at least one common mode.
 */
export function duplicates(keys: Bindings, action: Action, code: string) {
   const matches = new Set<Action>();
   for (const group of Object.values(modes)) {
      if (!group.includes(action)) continue;
      for (const item of group) {
         if (item !== action && keys[item] === code) matches.add(item);
      }
   }
   return [...matches];
}

/** Look up all actions associated with a movement key.
 * @param mode Active immersive control mode.
 * @param code Physical keyboard code.
 * @returns Matching actions, including jump when it shares a key.
 */
export function actionsFor(mode: 'walk' | 'fly', code: string) {
   const canonical = keyCode(code);
   return modes[mode].filter((item) => current[item] === canonical);
}

/** Allow jumping alongside horizontal movement or running, keeping flight directions distinct.
 * @param first First action using the key.
 * @param second Other action active in the same mode.
 * @returns Whether both actions can run together.
 */
export function canShare(first: Action, second: Action) {
   const other = first === 'jump' ? second : first;
   return (
      (first === 'jump' || second === 'jump') &&
      (other === 'run' || movement.some((item) => item === other))
   );
}

/** Validate every entry of a stored or proposed keyboard layout.
 * @param value Untrusted layout candidate.
 * @returns Whether each key is supported and only jump shares a key within a mode.
 */
function valid(value: unknown): value is Bindings {
   if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
   const entries = new Map<string, unknown>(Object.entries(value));
   if (entries.size !== actions.length) return false;
   for (const group of Object.values(modes)) {
      const used = new Map<string, Action>();
      for (const action of group) {
         const code = entries.get(action);
         if (typeof code !== 'string' || !keyLabel(code)) return false;
         const previous = used.get(code);
         if (previous && !canShare(previous, action)) return false;
         if (!previous) used.set(code, action);
      }
   }
   return true;
}

const storageKey = 'movement-keys';

/** Discard alternate flight keys and merge separate vertical controls from older layouts.
 * @param value Previously stored movement layout.
 * @returns A validated layout or undefined for incompatible preferences.
 */
function migrate(value: unknown): Bindings | undefined {
   if (!value || typeof value !== 'object' || Array.isArray(value)) return;
   const layout = new Map<string, unknown>(Object.entries(value));
   layout.delete('upAlt');
   layout.delete('downAlt');
   if ('up' in value && 'down' in value) {
      layout.delete('up');
      layout.delete('down');
      const jump = layout.get('jump') === defaults.jump ? value.up : layout.get('jump');
      layout.set('jump', jump);
      layout.set('crouch', value.down === jump ? value.up : value.down);
   }
   if (layout.get('run') === layout.get('crouch')) {
      const used = new Set([...movement, ...vertical].map((action) => layout.get(action)));
      const run = [defaults.run, 'Shift', 'KeyR', 'KeyC', 'KeyX', 'KeyZ', 'Alt'].find(
         (code) => !used.has(code)
      );
      layout.set('run', run);
   }
   if (!layout.has('interact')) {
      const assigned = new Set(layout.values());
      const free = [
         defaults.interact,
         'KeyF',
         'KeyR',
         'KeyG',
         'KeyQ',
         'KeyT',
         'KeyV',
         'Enter',
      ].find((key) => !assigned.has(key));
      layout.set('interact', free);
   }
   const next: unknown = Object.fromEntries(layout);
   if (valid(next)) return next;
}

/** Load current or legacy movement preferences. No inputs.
 * @returns Saved bindings or defaults if unavailable, incomplete or incompatible.
 */
function restore(): Bindings {
   try {
      const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (valid(value)) return value;
      return migrate(value) ?? defaults;
   } catch {
      return defaults;
   }
}

let current = restore();
const listeners = new Set<() => void>();
const autoJumpKey = 'auto-jump';
let autoJump = restoreAutoJump();

/** Restore the optional walking assist. No inputs.
 * @returns False unless automatic jumping was explicitly enabled.
 */
function restoreAutoJump() {
   try {
      return localStorage.getItem(autoJumpKey) === 'on';
   } catch {
      return false;
   }
}

/** Read the walking assist shared by navigation and both control panels. No inputs.
 * @returns Whether to jump automatically over reachable blocks.
 */
export function getAutoJump() {
   return autoJump;
}

/** Apply automatic jumping immediately and remember the choice when possible.
 * @param enabled Whether to jump when approaching a one-block obstacle.
 * @returns Whether the choice was persisted beyond this session.
 */
export function setAutoJump(enabled: boolean) {
   autoJump = enabled;
   for (const listener of listeners) listener();
   try {
      localStorage.setItem(autoJumpKey, enabled ? 'on' : 'off');
      return true;
   } catch {
      return false;
   }
}

/** Read the current immutable layout. No inputs.
 * @returns Stable snapshot shared by the viewer and settings.
 */
export function getBindings() {
   return current;
}

/** Observe preference edits in this application instance.
 * @param listener Callback invoked without arguments after each movement preference change.
 * @returns Cleanup function taking no arguments.
 */
export function subscribeBindings(listener: () => void) {
   listeners.add(listener);
   return () => listeners.delete(listener);
}

/** Activate a complete validated layout and persist it when possible.
 * @param next Complete layout with optional shared jump key.
 * @returns Whether the layout was saved beyond this session. Throws for invalid layouts.
 */
export function setBindings(next: Bindings) {
   if (!valid(next)) throw new Error('Revisa las teclas de movimiento.');
   current = next;
   for (const listener of listeners) listener();
   try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      return true;
   } catch {
      return false;
   }
}
