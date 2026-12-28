export const agents = [
   'codex',
   'vscode',
   'claude-code',
   'claude',
   'cursor',
   'gemini',
   'opencode',
] as const;
export type AgentId = (typeof agents)[number];
export type AgentStatus = {
   id: AgentId;
   name: string;
   state: 'available' | 'installed' | 'conflict' | 'error';
   detail?: string;
};

/** Describe the local stdio transport shared by manual and automatic registration.
 * @param node Absolute executable path for this installation.
 * @param mcp Absolute entry point of the bundled or development MCP process.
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
 * @param node Absolute executable path.
 * @param mcp Absolute Blocksmith server path.
 * @param desktop Whether to run Electron as Node.
 * @returns Command vector and optional process environment.
 */
export function openCodeSettings(node: string, mcp: string, desktop: boolean) {
   const { command, args, env } = mcpSettings(node, mcp, desktop);
   return { type: 'local', command: [command, ...args], environment: env };
}

/** Format a single named Codex server table for the user configuration.
 * @param node Absolute path to the runtime.
 * @param mcp Absolute server entry point.
 * @param desktop Whether to launch the desktop runtime in Node mode.
 * @returns TOML ready for insertion after existing tables.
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
