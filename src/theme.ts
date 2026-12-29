export type Theme = 'dark' | 'light';
const storageKey = 'interface-theme';

/** Resolve the saved interface preference before React mounts. No inputs.
 * @returns The selected theme, defaulting to dark when storage is unavailable.
 */
export function readTheme(): Theme {
   try {
      return localStorage.getItem(storageKey) === 'light' ? 'light' : 'dark';
   } catch {
      return 'dark';
   }
}

/** Synchronize the interface palette and native window chrome.
 * @param theme Palette to display.
 * @returns Nothing.
 */
export function applyTheme(theme: Theme) {
   document.documentElement.dataset.theme = theme;
   const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
   if (meta) meta.content = theme === 'light' ? '#eff2eb' : '#101214';
}

/** Apply the selected theme immediately, even if it cannot be saved.
 * @param theme Palette selected in settings.
 * @returns Whether the preference will survive a reload.
 */
export function saveTheme(theme: Theme) {
   applyTheme(theme);
   try {
      localStorage.setItem(storageKey, theme);
      return true;
   } catch {
      return false;
   }
}
