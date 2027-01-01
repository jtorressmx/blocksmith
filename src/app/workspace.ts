import type { McpStatus, Setup } from '@shared/api.ts';
import type { Biome } from '@shared/biome.ts';
import type { WorldType } from '@shared/overworld.ts';
import type { Project } from '@shared/types.ts';
import { pageSpace } from '@/api/space.ts';
import type { DisplayMode, DisplayStyle, Graphics } from '@/scene/display.ts';

export const biomeNames: Record<Biome, string> = {
   snowy_plains: 'Llanura nevada',
   ice_spikes: 'Picos de hielo',
   frozen_peaks: 'Cumbres heladas',
   snowy_taiga: 'Taiga nevada',
   plains: 'Llanura',
   forest: 'Bosque',
   taiga: 'Taiga',
   birch_forest: 'Abedular',
   jungle: 'Jungla',
   meadow: 'Pradera',
   savanna: 'Sabana',
   swamp: 'Pantano',
   desert: 'Desierto',
   badlands: 'Tierras baldías',
   stony_peaks: 'Cumbres rocosas',
   mushroom_fields: 'Campo de hongos',
};
export const worldLabels: Record<WorldType, string> = {
   terrain: 'Mundo con terreno',
   flat: 'Mundo plano',
   void: 'Mundo vacío',
};

export type Panel =
   | { kind: 'create'; saved?: boolean }
   | { kind: 'import' }
   | { kind: 'rename' | 'remove'; project: Project };

export type ClipboardKind = 'id' | 'resource' | 'command';

export type Workspace = {
   config: Setup;
   display: DisplayStyle;
   renderMode: DisplayMode;
   setDynamicLight: (enabled: boolean) => void;
   graphics: Graphics;
   setGraphics: (graphics: Graphics) => void;
   brightness: number;
   setBrightness: (value: number) => void;
   locale: string;
   setLocale: (code: string) => void;
   setDisplay: (next: DisplayStyle) => void;
   show: (panel: Panel | null) => void;
   refresh: (settings?: boolean) => Promise<void>;
   notify: (text: string) => void;
   copyId: (id: string, kind?: ClipboardKind) => Promise<void>;
};

export const workingTitle = 'Construcción en curso';

/** Describe public work consistently in the library, viewer and paused flight.
 * @param status Activity of the current MCP session, absent before an agent connects.
 * @returns Live control visibility, heading and a detail string that is empty without a session.
 */
export function constructionStatus(status?: McpStatus) {
   if (status === 'planning' || status === 'drafting') {
      return {
         working: true,
         title: workingTitle,
         detail: status === 'planning' ? 'Diseño en curso' : 'Borrador en curso',
      };
   }
   return {
      working: false,
      title: 'Construcción vacía',
      detail: status === 'connected' ? 'Agente conectado' : '',
   };
}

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

/** Resolve the parent of a viewer, including a model opened inside a library.
 * @param kind Type of content in the viewer.
 * @returns Scoped gallery hash, short title and accessible return label.
 */
export function viewerParent(kind: 'model' | 'build') {
   if (pageSpace() !== 'legacy') {
      const group =
         kind === 'model' && /^#modelos\/[\da-f-]{36}\/([\da-f-]{36})$/i.exec(location.hash)?.[1];
      if (group)
         return { href: '#contenido/' + group, title: 'Librería', label: 'Volver a la librería' };
      return { href: '#contenido', title: 'Proyecto', label: 'Volver al proyecto' };
   }
   return kind === 'model'
      ? { href: '#modelos', title: 'Modelos 3D', label: 'Volver a la galería de modelos' }
      : { href: '#construcciones', title: 'Construcciones', label: 'Volver a Construcciones' };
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

/** Normalize Spanish queries.
 * @param text Search field or label.
 * @returns Searchable lowercase text without accents.
 */
export function fold(text: string) {
   return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es').trim();
}
