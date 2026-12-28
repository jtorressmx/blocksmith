import { readFileSync } from 'node:fs';

declare const BLOCKSMITH_ARCHITECT: string;

/**
 * Read the repository skill for direct Node runs and for embedding in the desktop server.
 * No inputs. The location is independent of the client working directory.
 * @returns The instructions without the local skill discovery metadata.
 */
function readGuide(): string {
   const file = new URL('../../.agents/skills/minecraft-architect/SKILL.md', import.meta.url);
   const source = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
   const end = source.indexOf('\n---\n');
   if (!source.startsWith('---\n') || end < 0 || !source.slice(end + 5).trim())
      throw new Error('Falta la guía de construcción de Blocksmith.');
   return source.slice(end + 5).trim();
}

export const creationGuide =
   typeof BLOCKSMITH_ARCHITECT === 'string' ? BLOCKSMITH_ARCHITECT : readGuide();
