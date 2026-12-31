import { resolve } from 'node:path';

import { mcpSource } from './mcp-source.ts';

export const { mcpBuild, guideSources, fabricArchive } = mcpSource(
   resolve(import.meta.dirname, '..')
);
