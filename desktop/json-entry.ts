import { isDeepStrictEqual } from 'node:util';

import { getNodeValue, type Node, type ParseError, parseTree } from 'jsonc-parser';

import { record } from '../server/game/json.ts';

/** Index one configuration object without silently accepting duplicate names.
 * @param node Object on the path to the server entry.
 * @returns Unique property names and their syntax nodes.
 */
function fields(node: Node): Map<string, Node> {
   if (node.type !== 'object') throw new Error('Se esperaba un objeto JSON.');
   const result = new Map<string, Node>();
   for (const field of node.children ?? []) {
      const name: unknown = field.children?.[0].value;
      const value = field.children?.[1];
      if (typeof name !== 'string' || !value || result.has(name))
         throw new Error('La configuración contiene claves ambiguas.');
      result.set(name, value);
   }
   return result;
}

/** Check the effective stdio launch parameters while allowing client preferences.
 * @param entry Existing Blocksmith configuration.
 * @param settings Expected local launch parameters.
 * @returns Whether the same enabled server is already configured.
 */
function matches(entry: Node, settings: Record<string, unknown>): boolean {
   if (entry.type !== 'object') return false;
   const local = settings.type === 'local';
   const env = fields(entry).get(local ? 'environment' : 'env');
   if (env?.type === 'object') fields(env);
   const value: unknown = getNodeValue(entry);
   if (!record(value)) return false;
   const { disabled = false, enabled = true } = value;
   const launch: Record<string, unknown> = { type: 'stdio', ...value };
   return (
      launch.type === (local ? 'local' : 'stdio') &&
      disabled === false &&
      enabled === true &&
      !('url' in value || 'httpUrl' in value || 'serverUrl' in value) &&
      Object.entries({ env: undefined, ...settings }).every(([name, expected]) =>
         isDeepStrictEqual(launch[name], expected, { skipPrototype: true })
      )
   );
}

/** Inspect a JSON or JSONC client file and prepare one insertion without rewriting existing text.
 * @param source Original UTF-8 text without a byte order mark.
 * @param key Client-specific collection of MCP servers.
 * @param settings Expected Blocksmith launch parameters.
 * @param comments Whether the client allows comments and trailing commas.
 * @returns Current status and proposed file contents only for a missing entry.
 */
export function jsonEntry(
   source: string,
   key: 'mcpServers' | 'servers' | 'mcp',
   settings: Record<string, unknown>,
   comments: boolean
): { state: 'installed' | 'conflict' | 'available'; next?: string } {
   const errors: ParseError[] = [];
   const root = parseTree(source, errors, {
      disallowComments: !comments,
      allowTrailingComma: comments,
   });
   if (!root || errors.length) throw new Error('La configuración JSON no es válida.');
   const section = fields(root).get(key);
   const options = key === 'mcp' && section ? fields(section) : undefined;
   const nested = options?.get('servers');
   if (nested && options?.has('blocksmith')) return { state: 'conflict' };
   const collection = nested ?? section;
   const entry = collection && fields(collection).get('blocksmith');
   if (entry) return { state: matches(entry, settings) ? 'installed' : 'conflict' };

   const target = collection ?? root;
   const start = target.offset + 1;
   const indent = source.match(/^[ \t]{1,10}(?=")/m)?.[0] ?? '  ';
   const base = nested ? indent.repeat(2) : collection ? indent : '';
   const newline = source.includes('\r\n') ? '\r\n' : '\n';
   const server = { blocksmith: settings };
   const legacy =
      options &&
      [...options.values()].some((item) => item.type === 'object' && fields(item).has('type'));
   const wrapped = key === 'mcp' && !nested && !legacy ? { servers: server } : server;
   const addition = JSON.stringify(collection ? wrapped : { [key]: wrapped }, null, indent)
      .slice(1, -2)
      .replaceAll('\n', newline + base);
   const comma = target.children?.length ? ',' : '';
   const suffix = source.slice(start);
   const gap = /^[ \t]*[\r\n]/.test(suffix) ? '' : newline + base + (comma ? indent : '');
   return { state: 'available', next: source.slice(0, start) + addition + comma + gap + suffix };
}
