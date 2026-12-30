import { readFileSync } from 'node:fs';

import manifest from '../../package.json' with { type: 'json' };
import { SEA_LEVEL } from '../../shared/layers.ts';

declare const BLOCKSMITH_ARCHITECT: string;

export const heightInstructions = `Use absolute Y within project layers. Default terrain Y=${SEA_LEVEL}, feet Y=${SEA_LEVEL + 1}. Build real floors below grade. Preserve local coordinates when inspect_project omits layers. Check list_versions.worldFormat before using export_world with the reviewed revision. Choose flat for shallow ground with room for basements or void for no ground. Apply offsetY to project coordinates in the exported world.`;

/**
 * Load the same skill body for native clients, Node and the desktop bundle.
 * No inputs. The location is independent of the client working directory.
 * @returns The instructions without the local skill discovery metadata.
 */
function readGuide(): string {
   const file = new URL('../../.agents/skills/minecraft-architect/SKILL.md', import.meta.url);
   const source = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
   const end = source.indexOf('\n---\n');
   if (!source.startsWith('---\n') || end < 0 || !source.slice(end + 5).trim())
      throw new Error('Falta la guía de construcción de Blocksmith.');
   return 'Active Blocksmith MCP ' + manifest.version + '.\n\n' + source.slice(end + 5).trim();
}

export const creationGuide =
   typeof BLOCKSMITH_ARCHITECT === 'string' ? BLOCKSMITH_ARCHITECT : readGuide();
