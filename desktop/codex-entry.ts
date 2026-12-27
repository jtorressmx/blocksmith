import { isDeepStrictEqual } from 'node:util';

import { parse } from 'smol-toml';

import { record } from '../server/game/json.ts';
import { codexEntry, mcpSettings } from '../shared/agents.ts';

/** Inspect the user table without reserializing unrelated TOML or comments.
 * @param source Existing configuration without a byte order mark.
 * @param node Full path to the installed desktop application.
 * @param mcp Full path to the packaged entry point.
 * @returns Registration status and a proposed append when the name is free.
 */
export function codexRegistration(
   source: string,
   node: string,
   mcp: string
): { state: 'installed' | 'available' | 'conflict'; next?: string } {
   const { mcp_servers: servers } = parse(source, { integersAsBigInt: 'asNeeded' });
   if (servers !== undefined && !record(servers)) throw new Error('Tabla MCP inválida.');
   if (servers && Object.hasOwn(servers, 'blocksmith')) {
      const value: unknown = servers.blocksmith;
      const desired = mcpSettings(node, mcp, true);
      const matches =
         record(value) &&
         (value.enabled === undefined || value.enabled === true) &&
         !('url' in value) &&
         value.command === desired.command &&
         isDeepStrictEqual(value.args, desired.args) &&
         isDeepStrictEqual(value.env, desired.env, { skipPrototype: true });
      return { state: matches ? 'installed' : 'conflict' };
   }
   const eol = source.includes('\r\n') ? '\r\n' : '\n';
   const gap = !source || source.endsWith(eol + eol) ? '' : source.endsWith(eol) ? eol : eol + eol;
   const next = source + gap + codexEntry(node, mcp, true).replaceAll('\n', eol) + eol;
   return { state: 'available', next };
}
