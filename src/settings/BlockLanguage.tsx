import { Languages } from 'lucide-react';

import { SearchSelect } from '@/components/Controls.tsx';
import { blockLocale, type Workspace } from '@/app/workspace.ts';

/** Select the shared block language from the installed dictionaries.
 * @param props Language control context.
 * @param props.app Preferences and installed dictionaries.
 * @returns Searchable language selector or nothing without a compatible installation.
 */
export function BlockLanguage({ app }: { app: Workspace }) {
   const { languages } = app.config;
   const dictionaries = Object.values(languages).flat();
   const unique = new Map(dictionaries.map((item) => [item.code, item]));
   const options = [...unique.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
   if (!options.length) return null;
   return (
      <SearchSelect
         label="Idioma de los bloques"
         options={options}
         value={blockLocale(options, app.locale)}
         change={app.setLocale}
         icon={<Languages size={18} />}
      />
   );
}
