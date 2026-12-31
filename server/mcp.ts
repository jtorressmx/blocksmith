import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { registerCatalog } from './mcp/catalog-tools.ts';
import { registerEdits } from './mcp/edit-tools.ts';
import { registerExport } from './mcp/export-tool.ts';
import { registerInspection } from './mcp/inspection-tools.ts';
import { registerLibrary } from './mcp/library-tools.ts';
import { registerMaps } from './mcp/map-tools.ts';
import { registerModels } from './mcp/model-tools.ts';
import { instructions, registerPrompt } from './mcp/prompt.ts';
import { registerReferences } from './mcp/reference-tools.ts';
import { mcpBuild } from './mcp-build.ts';
import { announce } from './mcp-session.ts';

const host = new McpServer({ name: 'blocksmith', version: mcpBuild }, { instructions });
registerCatalog(host);
registerReferences(host);
registerLibrary(host);
registerModels(host);
registerMaps(host);
registerInspection(host);
registerEdits(host);
registerExport(host);
registerPrompt(host);
let retire: (() => void) | undefined;
host.server.oninitialized = () => {
   retire?.();
   retire = announce(host.server.getClientVersion()?.name ?? 'Cliente MCP');
};
host.server.onclose = () => retire?.();
await host.connect(new StdioServerTransport());
