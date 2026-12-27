import { resolve } from 'node:path';

import pkg from '../package.json' with { type: 'json' };
import type { Setup } from '../shared/api.ts';
import { templates } from './design/index.ts';
import { gamePath, installations } from './game/index.ts';

/** Resolve local integrations and compatible templates. No inputs.
 * @returns Startup data without credentials or game binaries.
 */
export function configuration(): Setup {
   const versions = installations();
   const available: Setup['templates'] = {};
   for (const { id } of versions) available[id] = templates(id);
   return {
      versions,
      templates: available,
      path: gamePath(),
      node: process.execPath,
      mcp: resolve(import.meta.dirname, 'mcp.ts'),
      release: pkg.version,
   };
}
