import { Languages } from 'lucide-react';

import { Select } from './Controls.tsx';
import { blockLocale, type Workspace } from './workspace.ts';

/** Select the shared block language from the installed dictionaries.
 * @param props Language control context.
 * @param props.app Preferences and installed dictionaries.
 * @returns Language selector or nothing without a compatible installation.
 */
export function BlockLanguage({ app }: { app: Workspace }) {
   const { languages } = app.config;
   const dictionaries = Object.values(languages).flat();
   const unique = new Map(dictionaries.map((item) => [item.code, item]));
   const options = [...unique.values()].sort((a, b) => a.label.localeCompare(b.label, 'es'));
   if (!options.length) return null;
   const label = 'Idioma de los bloques';
   return (
      <label>
         {label}
         <Select
            label={label}
            value={blockLocale(options, app.locale)}
            change={app.setLocale}
            icon={<Languages size={18} />}
         >
            {options.map(({ code, label }) => (
               <option key={code} value={code} dir="auto">
                  {label}
               </option>
            ))}
         </Select>
      </label>
   );
}
