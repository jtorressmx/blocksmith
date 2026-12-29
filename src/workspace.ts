import type { Setup } from '../shared/api.ts';
import type { Project } from '../shared/types.ts';
import type { DisplayMode } from './scene/display.ts';

export type Panel = { kind: 'create' | 'import' } | { kind: 'rename' | 'remove'; project: Project };

export type Workspace = {
   config: Setup;
   display: DisplayMode;
   locale: string;
   setLocale: (code: string) => void;
   setDisplay: (next: DisplayMode) => void;
   show: (panel: Panel | null) => void;
   refresh: (settings?: boolean) => Promise<void>;
   notify: (text: string) => void;
};

/** Choose a supported block language without overwriting the saved preference.
 * @param options Installed Minecraft dictionaries for the current scope.
 * @param preferred Saved language code.
 * @returns Preferred code, Spanish if available, or bundled English.
 */
export function blockLocale(options: Setup['languages'][string], preferred: string) {
   return (
      [preferred, 'es_mx', 'es_es'].find((code) => options.some((item) => item.code === code)) ??
      'en_us'
   );
}

/** Get a page for the active project.
 * @param id Library identifier.
 * @returns A shareable local URL hash.
 */
export function projectLink(id: string) {
   return '#proyecto/' + id;
}

/** Keep the origin of application settings across category changes.
 * @param projectId Open project to return to, omitted when entering from the library.
 * @param category Optional settings category, empty for application preferences.
 * @returns A local hash for the requested settings page.
 */
export function settingsLink(projectId?: string, category = '') {
   const base = projectId ? projectLink(projectId) + '/ajustes' : '#ajustes';
   return category ? base + '/' + category : base;
}

/** Format a total for Spanish readers.
 * @param n Block count.
 * @returns Human-readable integer.
 */
export function number(n: number) {
   return n.toLocaleString('es-MX');
}

const shortCount = new Intl.NumberFormat('es-MX', {
   notation: 'compact',
   maximumFractionDigits: 1,
});

/** Keep six-digit block counts exact in the narrow inventory.
 * @param count Number of blocks or required items.
 * @returns A localized count, abbreviated from one million onward.
 */
export function inventoryCount(count: number) {
   return count < 1_000_000 ? number(count) : shortCount.format(count);
}

/** Normalize Spanish queries.
 * @param text Search field or label.
 * @returns Searchable lowercase text without accents.
 */
export function fold(text: string) {
   return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es').trim();
}
