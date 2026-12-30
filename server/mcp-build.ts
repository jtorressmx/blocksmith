import { resolve } from 'node:path';

import { mcpSource } from './mcp-source.ts';

export const { mcpBuild, guideSource } = mcpSource(resolve(import.meta.dirname, '..'));
