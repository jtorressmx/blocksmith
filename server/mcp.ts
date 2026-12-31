import {
   CLIENT_INFO_META_KEY,
   isCallToolResult,
   type McpRequestContext,
   McpServer,
} from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';

import { record } from './game/resources/json.ts';
import { closeLiveSession } from './live/session.ts';
import { mcpBuild } from './mcp-build.ts';
import { announce } from './mcp-session.ts';
import { registerCatalog } from './mcp/catalog-tools.ts';
import { registerEdits } from './mcp/edit-tools.ts';
import { registerExport } from './mcp/export-tool.ts';
import { registerInspection } from './mcp/inspection-tools.ts';
import { registerLibrary } from './mcp/library-tools.ts';
import { registerMaps } from './mcp/map-tools.ts';
import { registerModCatalog } from './mcp/mod-tools.ts';
import { registerModels } from './mcp/model-tools.ts';
import { instructions, registerPrompt } from './mcp/prompt.ts';
import { addition, agentAudience, reply } from './mcp/protocol.ts';
import { registerReferences } from './mcp/reference-tools.ts';

/** Register the same Blocksmith tools, including mod discovery, for both stdio protocol eras.
 * @param context SDK context indicating which protocol era opened the connection.
 * @returns The host for this stdio connection.
 */
function createHost({ era }: McpRequestContext): McpServer {
   const host = new McpServer({ name: 'blocksmith', version: mcpBuild }, { instructions });
   registerCatalog(host);
   registerModCatalog(host);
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
         title: 'Blocksmith activity',
         description:
            'Show one short public summary per project or model, such as “Ampliando el pingüino”. Update when switching work. Use title:null when done. Keep private details and tool names out of the title. The connection and private drafts remain available.',
         annotations: addition,
         inputSchema: {
            title: z
               .string()
               .trim()
               .min(1)
               .max(80)
               .regex(/^[^\p{Cc}\p{Cf}]+$/u)
               .nullable(),
         },
      },
      ({ title }) =>
         reply(() => ({
            task: title,
            visible: (title === null ? session?.finish() : session?.describe(title)) ?? false,
         }))
   );
   host.server.onclose = () => {
      session?.close();
      closeLiveSession();
      closeModels();
   };
   host.server.use('tools/call', async (request, context, next) => {
      const tool = request.params?.name;
      if (!session && tool !== 'get_design_guide') {
         const envelope = context.mcpReq.envelope;
         const client = record(envelope) ? envelope[CLIENT_INFO_META_KEY] : undefined;
         session = announce(
            record(client) && typeof client.name === 'string'
               ? client.name
               : (host.server.getClientVersion()?.name ?? 'Cliente MCP'),
            () => connection.close()
         );
      }
      const result =
         session && tool !== 'get_design_guide' && tool !== 'set_session_task'
            ? await session.run(() => next(request, context))
            : await next(request, context);
      if (!isCallToolResult(result) || result.isError) return result;
      if (tool === 'publish_model' || tool === 'commit_preview' || tool === 'finish_activity')
         session?.finish();
      if (!result.content) return result;
      return {
         ...result,
         content: result.content.map((item) =>
            item.type === 'text'
               ? { ...item, annotations: { ...item.annotations, ...agentAudience } }
               : item
         ),
      };
   });
   return host;
}

const connection = serveStdio(createHost);
