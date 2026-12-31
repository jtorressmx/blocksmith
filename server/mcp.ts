import {
   CLIENT_INFO_META_KEY,
   type McpRequestContext,
   McpServer,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { record } from './game/resources/json.ts';
import { mcpBuild } from './mcp-build.ts';
import { announce } from './mcp-session.ts';
import { registerCatalog } from './mcp/catalog-tools.ts';
import { registerEdits } from './mcp/edit-tools.ts';
import { registerExport } from './mcp/export-tool.ts';
import { registerInspection } from './mcp/inspection-tools.ts';
import { registerLibrary } from './mcp/library-tools.ts';
import { registerMaps } from './mcp/map-tools.ts';
import { registerModels } from './mcp/model-tools.ts';
import { instructions, registerPrompt } from './mcp/prompt.ts';
import { registerReferences } from './mcp/reference-tools.ts';

/** Register the same Blocksmith tools for both stdio protocol eras.
 * @param context SDK context indicating which protocol era opened the connection.
 * @returns The host for this stdio connection.
 */
function createHost({ era }: McpRequestContext): McpServer {
   const host = new McpServer({ name: 'blocksmith', version: mcpBuild }, { instructions });
   registerCatalog(host);
   registerReferences(host);
   registerLibrary(host);
   const closeModels = registerModels(host, era === 'modern');
   registerMaps(host);
   registerInspection(host);
   registerEdits(host);
   registerExport(host);
   registerPrompt(host);

   let retire: (() => void) | undefined;
   host.server.onclose = () => {
      retire?.();
      closeModels();
   };
   if (era === 'legacy') {
      host.server.oninitialized = () => {
         retire ??= announce(host.server.getClientVersion()?.name ?? 'Cliente MCP');
      };
   } else {
      for (const method of [
         'tools/list',
         'tools/call',
         'prompts/list',
         'prompts/get',
         'resources/list',
         'resources/read',
      ]) {
         host.server.use(method, (request, context, next) => {
            const envelope = context.mcpReq.envelope;
            const client = record(envelope) ? envelope[CLIENT_INFO_META_KEY] : undefined;
            retire ??= announce(
               record(client) && typeof client.name === 'string' ? client.name : 'Cliente MCP'
            );
            return next(request, context);
         });
      }
   }
   return host;
}

serveStdio(createHost);
