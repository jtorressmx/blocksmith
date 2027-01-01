import { resolve } from 'node:path';

import { build } from 'esbuild';

import { bundle } from './bundle.ts';

const root = resolve(import.meta.dirname, '..');
const options = bundle(root, resolve(root, '.desktop/mcp'), 0);
await build({ ...options, entryPoints: { 'agent/mcp': 'server/mcp.ts' } });
