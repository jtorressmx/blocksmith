import { dirname, resolve } from 'node:path';

const desktop = Boolean(process.versions.electron);
export const packaged = desktop && !import.meta.env?.DEV;
export const runtime = {
   desktop,
   node: process.execPath,
   mcp: !desktop
      ? resolve(import.meta.dirname, 'mcp.ts')
      : packaged
        ? resolve(dirname(process.execPath), 'resources/agent/mcp.mjs')
        : resolve(import.meta.dirname, '../../agent/mcp.mjs'),
};
