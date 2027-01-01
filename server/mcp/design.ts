import { guideSources } from '../mcp-build.ts';

/**
 * Load the skill body without requiring the client's current working directory.
 * @param source Embedded skill text with the discovery metadata.
 * @returns The instructions without frontmatter.
 */
function skillBody(source: string): string {
   const end = source.indexOf('\n---\n');
   if (!source.startsWith('---\n') || end < 0 || !source.slice(end + 5).trim())
      throw new Error('Falta una guía de diseño de Blocksmith.');
   return source.slice(end + 5).trim();
}

export const guides = {
   ...guideSources,
   build: skillBody(guideSources.build),
   workshop: skillBody(guideSources.workshop),
};
