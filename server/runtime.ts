import { dirname, resolve } from 'node:path';

declare const BLOCKSMITH_CHECKOUT: { root: string; node: string; registry: string } | undefined;

const desktop = Boolean(process.versions.electron);
export const packaged = desktop && !import.meta.env?.DEV;
export const runtime = {
   desktop,
   checkout: typeof BLOCKSMITH_CHECKOUT === 'object' ? BLOCKSMITH_CHECKOUT : undefined,
   node: process.execPath,
   mcp: !desktop
      ? resolve(import.meta.dirname, 'mcp.ts')
      : packaged
        ? resolve(dirname(process.execPath), 'resources/agent/mcp.mjs')
        : resolve(import.meta.dirname, '../../agent/mcp.mjs'),
};
