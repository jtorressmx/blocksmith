import pkg from '../../package.json' with { type: 'json' };
import type { Setup } from '../../shared/api.ts';
import { blockLanguage, currentSpace } from '../core/projects/database.ts';
import { templates } from '../design/index.ts';
import { gamePath, installations, languages } from '../game/index.ts';
import { mcpBuild } from '../mcp-build.ts';
import { runtime } from '../runtime.ts';
import { bedrockStatus } from '../world/bedrock-server.ts';
import { terrainSupport } from '../world/generate.ts';

/** Resolve local integrations and compatible templates. No inputs.
 * @returns Startup data without credentials, game binaries or local MCP launch paths.
 */
export function configuration(): Setup {
   const space = currentSpace();
   const versions = installations().filter((v) => !space || space.version === v.id);
   const available: Setup['templates'] = {};
   for (const { id } of versions) available[id] = templates(id);
   return {
      space,
      versions,
      locale: blockLanguage(),
      languages: languages(),
      templates: available,
      bedrockServer: bedrockStatus(),
      terrain: Object.fromEntries(versions.map(({ id }) => [id, terrainSupport(id)])),
      path: gamePath(),
      desktop: runtime.desktop,
      release: pkg.version,
      mcpBuild,
   };
}
