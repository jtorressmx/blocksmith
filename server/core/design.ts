import { readFileSync } from 'node:fs';

import { SEA_LEVEL } from '../../shared/layers.ts';

declare const BLOCKSMITH_ARCHITECT: string;

export const heightInstructions = `New projects use absolute Y. Start terrain at sea level Y=${SEA_LEVEL} by default, with feet at Y=${SEA_LEVEL + 1} on a full surface block. Use lower layers directly for basements and foundations. Keep within layers.minY and layers.maxY inclusive. The viewer's safety floor adds no blocks or materials. Build actual floors and stairs. For existing projects follow inspect_project coordinates, including local schematics without layers.`;

/**
 * Read the repository skill with the project coordinate contract for Node and desktop.
 * No inputs. The location is independent of the client working directory.
 * @returns The instructions without the local skill discovery metadata.
 */
function readGuide(): string {
   const file = new URL('../../.agents/skills/minecraft-architect/SKILL.md', import.meta.url);
   const source = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
   const end = source.indexOf('\n---\n');
   if (!source.startsWith('---\n') || end < 0 || !source.slice(end + 5).trim())
      throw new Error('Falta la guía de construcción de Blocksmith.');
   return source.slice(end + 5).trim() + '\n\n' + heightInstructions;
}

export const creationGuide =
   typeof BLOCKSMITH_ARCHITECT === 'string' ? BLOCKSMITH_ARCHITECT : readGuide();
