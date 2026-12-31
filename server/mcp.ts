import {
   CLIENT_INFO_META_KEY,
   type McpRequestContext,
   McpServer,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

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
import { addition, reply } from './mcp/protocol.ts';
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

   let session: ReturnType<typeof announce> | undefined;
   host.registerTool(
      'set_session_task',
      {
         description:
            'Name the current task in Blocksmith settings. Use a short localized label identifying the action and subject. Update when changing tasks. Never include paths, secrets or private instructions.',
         annotations: addition,
         inputSchema: {
            title: z
               .string()
               .trim()
               .min(1)
               .max(80)
               .regex(/^[^\p{Cc}\p{Cf}]+$/u),
         },
      },
      ({ title }) => reply(() => session?.describe(title) ?? { visible: false })
   );
   host.server.onclose = () => {
      session?.close();
      closeModels();
   };
   if (era === 'legacy') {
      host.server.oninitialized = () => {
         session ??= announce(host.server.getClientVersion()?.name ?? 'Cliente MCP', () =>
            connection.close()
         );
      };
   }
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
         session ??= announce(
            record(client) && typeof client.name === 'string' ? client.name : 'Cliente MCP',
            () => connection.close()
         );
         if (method === 'tools/call' && typeof request.params?.name === 'string')
            session.observe(request.params.name);
         return next(request, context);
      });
   }
   return host;
}

const connection = serveStdio(createHost);
