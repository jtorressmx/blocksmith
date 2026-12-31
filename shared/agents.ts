export const agents = [
   'codex',
   'vscode',
   'claude-code',
   'claude',
   'cursor',
   'gemini',
   'opencode',
   'copilot-cli',
   'antigravity',
   'windsurf',
   'kiro',
   'cline',
   'roo-code',
   'kilo-code',
   'zed',
   'junie',
   'qoder',
   'amazon-q',
   'lm-studio',
] as const;
export type AgentId = (typeof agents)[number];
export type McpSession = {
   id: string;
   name: string;
   version: string;
   started?: number;
   task?: string;
   tool?: string;
   lastCall?: number;
   canDisconnect?: boolean;
};
export type AgentStatus = {
   id: AgentId;
   name: string;
   state: 'available' | 'installed' | 'outdated' | 'conflict' | 'error';
   version?: string;
   compatibility?: 'current' | 'compatible' | 'update' | 'partial' | 'incompatible';
   otherWorktree?: boolean;
   canSwitch?: boolean;
   detail?: string;
   restartRequired?: boolean;
};

/** Describe the local stdio transport shared by manual and automatic registration.
 * @param node Absolute executable path or a manual setup placeholder.
 * @param mcp Absolute MCP entry point or a manual setup placeholder.
 * @param desktop Whether the executable needs Electron's Node mode.
 * @returns The client launch settings without credentials.
 */
export function mcpSettings(node: string, mcp: string, desktop: boolean) {
   return {
      command: node,
      args: [mcp],
      env: desktop ? { ELECTRON_RUN_AS_NODE: '1' } : undefined,
   };
}

/** Format a local OpenCode server for automatic or manual registration.
 * @param node Absolute executable path or a manual setup placeholder.
 * @param mcp Absolute Blocksmith server path or a manual setup placeholder.
 * @param desktop Whether to run Electron as Node.
 * @returns Command vector and optional process environment.
 */
export function openCodeSettings(node: string, mcp: string, desktop: boolean) {
   const { command, args, env } = mcpSettings(node, mcp, desktop);
   return { type: 'local', command: [command, ...args], environment: env };
}

/** Format a single named Codex server table for the user configuration.
 * @param node Absolute runtime path or a manual setup placeholder.
 * @param mcp Absolute server entry point or a manual setup placeholder.
 * @param desktop Whether to launch the desktop runtime in Node mode.
 * @returns TOML preserving the supplied paths or placeholders.
 */
export function codexEntry(node: string, mcp: string, desktop: boolean): string {
   const { command, args, env } = mcpSettings(node, mcp, desktop);
   const lines = [
      '[mcp_servers.blocksmith]',
      'command = ' + JSON.stringify(command),
      'args = ' + JSON.stringify(args),
   ];
   if (env) lines.push('env = { ELECTRON_RUN_AS_NODE = "' + env.ELECTRON_RUN_AS_NODE + '" }');
   return lines.join('\n');
}
