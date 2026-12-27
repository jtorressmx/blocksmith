import type { Setup } from '../shared/api.ts';
import type { Project } from '../shared/types.ts';

export type Panel =
   | { kind: 'create' | 'import' | 'settings' }
   | { kind: 'rename' | 'remove' | 'undo'; project: Project }
   | { kind: 'mcp'; project?: Project };

export type Workspace = {
   config: Setup;
   version: string;
   choose: (version: string) => void;
   show: (panel: Panel | null) => void;
   refresh: (settings?: boolean) => Promise<void>;
   notify: (text: string) => void;
};

/** Get a page for the active project.
 * @param id Library identifier.
 * @returns A shareable local URL hash.
 */
export function projectLink(id: string) {
   return '#proyecto/' + id;
}

/** Format a total for Spanish readers.
 * @param n Block count.
 * @returns Human-readable integer.
 */
export function number(n: number) {
   return n.toLocaleString('es-MX');
}

/** Normalize Spanish queries.
 * @param text Search field or label.
 * @returns Searchable lowercase text without accents.
 */
export function fold(text: string) {
   return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es').trim();
}
