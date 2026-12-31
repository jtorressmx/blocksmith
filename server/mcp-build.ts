import { resolve } from 'node:path';

import { mcpSource } from './mcp-source.ts';

export const { mcpBuild, guideSources } = mcpSource(resolve(import.meta.dirname, '..'));
