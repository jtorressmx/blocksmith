import { createContext } from 'react';

export const BlockNames = createContext<ReadonlyMap<string, string>>(new Map());

/** Resolve a display name even when the dictionary is still loading or unavailable.
 * @param titles Localized block names for the current version.
 * @param id Namespaced block identifier without state properties.
 * @returns Localized name or readable words without the registry prefix.
 */
export function blockLabel(titles: ReadonlyMap<string, string>, id: string) {
   return titles.get(id) ?? id.replace(/^(?:minecraft|entity):/, '').replaceAll('_', ' ');
}
