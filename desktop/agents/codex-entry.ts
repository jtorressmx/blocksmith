import { isDeepStrictEqual } from 'node:util';

import { parse } from 'smol-toml';
import { type AST, parseTOML } from 'toml-eslint-parser';

import { record } from '../../server/game/resources/json.ts';
import { codexEntry, mcpSettings } from '../../shared/agents.ts';
import type { AgentEntry } from './agent-version.ts';

/** Replace only the launch values of the existing Blocksmith entry.
 * @param source Original Codex TOML document.
 * @param node Full path to the current desktop application.
 * @param mcp Full path to the current MCP launcher.
 * @returns TOML with the updated transport and all unrelated settings preserved.
 */
export function upgradeCodexRegistration(source: string, node: string, mcp: string): string {
   const prefix = ['mcp_servers', 'blocksmith'];
   const envKey = 'ELECTRON_RUN_AS_NODE';
   const commandKey = [...prefix, 'command'].join('.');
   const argsKey = [...prefix, 'args'].join('.');
   const envTableKey = [...prefix, 'env'].join('.');
   const envValueKey = envTableKey + '.' + envKey;
   const values = new Map<string, AST.TOMLKeyValue>();
   const tables = new Map<string, AST.TOMLTable>();
   const newline = source.includes('\r\n') ? '\r\n' : '\n';
   const edits: { start: number; end: number; value: string }[] = [];

   /** Index the relevant assignment ranges, including inline and dotted tables.
    * @param body Assignments and table headers in the current TOML scope.
    * @param parent Resolved path to the current scope.
    * @returns Nothing.
    */
   function index(body: (AST.TOMLKeyValue | AST.TOMLTable)[], parent: (string | number)[]) {
      for (const entry of body) {
         if (entry.type === 'TOMLTable') {
            tables.set(JSON.stringify(entry.resolvedKey), entry);
            index(entry.body, entry.resolvedKey);
            continue;
         }
         const keys = entry.key.keys.map((key) => (key.type === 'TOMLBare' ? key.name : key.value));
         const path = [...parent, ...keys];
         values.set(JSON.stringify(path), entry);
         if (entry.value.type === 'TOMLInlineTable') index(entry.value.body, path);
      }
   }

   /** Locate a field on the Blocksmith table by its fixed dotted path.
    * @param key Dotted path containing only the known Blocksmith keys.
    * @returns The assignment containing that field or undefined.
    */
   function field(key: string) {
      return values.get(JSON.stringify(key.split('.')));
   }

   /** Replace just the syntax range of an existing value.
    * @param entry TOML assignment whose value changes.
    * @param value Serialized replacement value.
    * @returns Nothing.
    */
   function replace(entry: AST.TOMLKeyValue, value: string) {
      const [start, end] = entry.value.range;
      edits.push({ start, end, value });
   }

   index(parseTOML(source).body[0].body, []);
   const command = field(commandKey);
   const args = field(argsKey);
   if (!command || !args) throw new Error('No se encontró el transporte de Blocksmith.');
   replace(command, JSON.stringify(node));
   replace(args, JSON.stringify([mcp]));

   const flag = field(envValueKey);
   const envTable = tables.get(JSON.stringify(envTableKey.split('.')));
   const inlineEnv = field(envTableKey)?.value;
   const assignment = envKey + ' = "1"';
   if (flag) {
      replace(flag, '"1"');
   } else if (inlineEnv?.type === 'TOMLInlineTable') {
      const start = inlineEnv.range[0] + 1;
      edits.push({ start, end: start, value: assignment + (inlineEnv.body.length ? ', ' : '') });
   } else if (envTable) {
      const endOfHeader = source.indexOf('\n', envTable.key.range[1]);
      const start = endOfHeader === -1 ? source.length : endOfHeader + 1;
      const value = endOfHeader === -1 ? newline + assignment : assignment + newline;
      edits.push({ start, end: start, value });
   } else {
      const relative = command.key.keys.slice(0, -1).map((part) => source.slice(...part.range));
      const declaration = [...relative, 'env', assignment].join('.');
      const inline = command.parent.type === 'TOMLInlineTable';
      const start = inline ? command.range[0] : source.lastIndexOf('\n', command.range[0] - 1) + 1;
      edits.push({ start, end: start, value: declaration + (inline ? ', ' : newline) });
   }
   return edits
      .sort((left, right) => right.start - left.start)
      .reduce(
         (text, { start, end, value }) => text.slice(0, start) + value + text.slice(end),
         source
      );
}

/** Inspect the user table without reserializing unrelated TOML or comments.
 * @param source Existing configuration without a byte order mark.
 * @param node Full path to the installed desktop application.
 * @param mcp Full path to the packaged entry point.
 * @returns Launch parameters for comparison or a proposed append when the name is free.
 */
export function codexRegistration(source: string, node: string, mcp: string): AgentEntry {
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
      return { state: matches ? 'installed' : 'conflict', configured: value };
   }
   const eol = source.includes('\r\n') ? '\r\n' : '\n';
   const gap = !source || source.endsWith(eol + eol) ? '' : source.endsWith(eol) ? eol : eol + eol;
   const next = source + gap + codexEntry(node, mcp, true).replaceAll('\n', eol) + eol;
   return { state: 'available', next };
}
