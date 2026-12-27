import { dirname, resolve } from 'node:path';

const desktop = Boolean(process.versions.electron);
export const runtime = {
   desktop,
   node: process.execPath,
   mcp: desktop
      ? resolve(dirname(process.execPath), 'resources/agent/mcp.mjs')
      : resolve(import.meta.dirname, 'mcp.ts'),
};
