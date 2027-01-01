import { existsSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';

import { json, record } from '../../server/game/resources/json.ts';
import { catalogBytes } from '../../server/mcp-build.ts';
import { isAppVersion } from '../../shared/map.ts';
import { legacyTools, type McpIdentity } from './mcp-compatibility.ts';
import { readProfile } from './profiles.ts';

export type AgentEntry = {
   state: 'available' | 'installed' | 'conflict';
   next?: string;
   configured?: unknown;
};
export type McpVersionCache = Map<string, Promise<McpIdentity | undefined>>;

export const bundleLimit = 8 * 1024 * 1024 + catalogBytes;

/** Accept an absolute local Windows path without network, device or stream syntax.
 * @param value Path from an untrusted client profile.
 * @returns A normalized filesystem path or undefined.
 */
function localPath(value: string): string | undefined {
   if (!/^[a-z]:[\\/][^:*?"<>|\r\n]+$/i.test(value) || value.includes('\0')) return;
   return normalize(value);
}

/** Extract the version from an esbuild Blocksmith manifest without loading the module.
 * @param source Bounded launcher or server bundle text.
 * @returns Its manifest binding and validated version when present.
 */
function bundledManifest(source: string) {
   const match =
      /^\/\/ package\.json\r?\nvar ([$\w]+) = \{\s*name: "blocksmith",\s*version: "([^"\r\n]+)"/m.exec(
         source
      );
   if (!match || !isAppVersion(match[2])) return;
   return { binding: match[1], version: match[2] };
}

/** Check that the bundle declares the reported version on the MCP host.
 * @param source Bounded server bundle text.
 * @returns Verified server version or undefined.
 */
function serverVersion(source: string): string | undefined {
   const independent = /^var mcpBuild = "([^"\r\n]+)";/m.exec(source)?.[1];
   if (
      independent &&
      isAppVersion(independent) &&
      source.includes('new McpServer({ name: "blocksmith", version: mcpBuild }')
   )
      return independent;
   const manifest = bundledManifest(source);
   if (
      manifest &&
      source.includes(
         'new McpServer({ name: ' +
            manifest.binding +
            '.name, version: ' +
            manifest.binding +
            '.version }'
      )
   )
      return manifest.version;
}

/** Inspect literal tool registrations without importing or executing configured code.
 * @param version Verified host version.
 * @param source Local tool modules or bundled server.
 * @param development Whether the launch points to development files.
 * @param contract Storage generation from an independent source manifest.
 * @returns Observed tools, falling back to the tagged baseline for opaque legacy hosts.
 */
function identify(
   version: string,
   source: string,
   development: boolean,
   contract?: number
): McpIdentity {
   const tools = new Set(
      [...source.matchAll(/\.registerTool\(\s*['"]([a-z0-9_]+)['"]/g)].map((match) => match[1])
   );
   const tag = /\+c(\d+)\.[a-f0-9]{16}$/.exec(version);
   return {
      version,
      development,
      contract: tag ? Number(tag[1]) : contract,
      tools: tools.size ? tools : new Set(legacyTools(version)),
   };
}

/** Read the MCP identity from a known entry point, including delegated tool registrations.
 * @param file Normalized local path to the registered script.
 * @returns Version verified from the server code or package manifest.
 */
async function localVersion(file: string): Promise<McpIdentity | undefined> {
   const parent = dirname(file);
   const name = basename(file).toLowerCase();
   if (name === 'mcp.ts' && basename(parent).toLowerCase() === 'server') {
      const source = (await readProfile(file, 64 * 1024))?.toString('utf8');
      if (!source?.includes('new McpServer(')) return;
      const modules = [source];
      const files = new Set(
         [...source.matchAll(/from ['"]\.\/((?:core|mcp)\/[a-z-]+\.ts)['"]/g)].map((m) => m[1])
      );
      if (files.size > 32) return;
      for (const fileName of files) {
         const module = await readProfile(join(parent, fileName), 512 * 1024);
         if (!module) return;
         const text = module.toString('utf8');
         modules.push(text);
         // A registrar can delegate to a sibling module, such as the workshop's sound tools.
         for (const [, sibling] of text.matchAll(/from ['"]\.\/([a-z-]+-tools\.ts)['"]/g)) {
            files.add(join(dirname(fileName), sibling));
            if (files.size > 32) return;
         }
      }
      const tools = modules.join('\n');
      if (source?.includes("name: 'blocksmith', version: mcpBuild")) {
         const release = json(
            (await readProfile(join(dirname(parent), 'mcp.json'), 4096)) ?? undefined
         );
         if (isAppVersion(release.version) && typeof release.contract === 'number')
            return identify(release.version, tools, true, release.contract);
         return;
      }
      if (!source?.includes('version: manifest.version')) return;
      const manifest = json(
         (await readProfile(join(dirname(parent), 'package.json'), 64 * 1024)) ?? undefined
      );
      if (manifest.name === 'blocksmith' && isAppVersion(manifest.version))
         return identify(manifest.version, tools, true);
      return;
   }
   if (
      name !== 'mcp.mjs' ||
      (basename(parent).toLowerCase() !== 'agent' &&
         !(isAppVersion(basename(parent)) && basename(dirname(parent)).toLowerCase() === 'agent'))
   )
      return;

   const source = (await readProfile(file, bundleLimit))?.toString('utf8') ?? '';
   const direct = serverVersion(source);
   const development = !file.toLowerCase().includes('\\resources\\agent\\');
   if (direct) return identify(direct, source, development);
   const pinned =
      /^await import\(new URL\("\.\.\/\.\.\/\.\.\/([\w.+-]+)\/([a-f0-9]{16})\/([\w.+-]+)\/agent\/mcp\.mjs", import\.meta\.url\)\.href\);\r?\n$/.exec(
         source
      );
   if (
      pinned &&
      /^[a-f0-9]{16}$/.test(basename(dirname(parent))) &&
      basename(dirname(dirname(parent))) === 'development' &&
      isAppVersion(pinned[1]) &&
      isAppVersion(pinned[3])
   ) {
      const target = await readProfile(
         join(parent, '..', '..', '..', pinned[1], pinned[2], pinned[3], 'agent', 'mcp.mjs'),
         bundleLimit
      );
      const body = target?.toString('utf8');
      if (body && serverVersion(body) === pinned[3]) return identify(pinned[3], body, true);
      return;
   }
   const modern = /^\/\/ mcp\.json\r?\nvar ([$\w]+) = \{\s*version: "([^"\r\n]+)"/m.exec(source);
   const launcher =
      modern && isAppVersion(modern[2])
         ? { binding: modern[1], version: modern[2] }
         : bundledManifest(source);
   if (
      !launcher ||
      !source.includes(
         'new URL("./" + ' + launcher.binding + '.version + "/mcp.mjs", import.meta.url)'
      )
   )
      return;
   const target = await readProfile(join(parent, launcher.version, 'mcp.mjs'), bundleLimit);
   const version = target && serverVersion(target.toString('utf8'));
   if (target && version && (modern ? version.split('+')[0] : version) === launcher.version)
      return identify(version, target.toString('utf8'), development);
}

/** Extract the launch parameters of an enabled local stdio registration.
 * @param configured Untrusted connection settings from the client profile.
 * @returns The executable, script and environment when the transport is recognized.
 */
function stdioLaunch(configured: unknown) {
   if (
      !record(configured) ||
      (configured.enabled !== undefined && configured.enabled !== true) ||
      (configured.disabled !== undefined && configured.disabled !== false) ||
      'url' in configured ||
      'httpUrl' in configured ||
      'serverUrl' in configured
   )
      return;

   const local = configured.type === 'local';
   const command = configured.command;
   const vector = local && Array.isArray(command);
   const executable: unknown = vector ? command[0] : command;
   const args: unknown = vector ? command.slice(1) : configured.args;
   const env = vector ? configured.environment : configured.env;
   if (
      (!local && configured.type !== undefined && configured.type !== 'stdio') ||
      typeof executable !== 'string' ||
      !Array.isArray(args) ||
      args.length !== 1
   )
      return;
   const script: unknown = args[0];
   if (typeof script !== 'string') return;
   return { executable, script, env };
}

/** Read the normalized script path of an enabled local registration.
 * @param configured Launch settings parsed from a client profile.
 * @returns Local script path or undefined for other transports.
 */
export function registeredScript(configured: unknown): string | undefined {
   const launch = stdioLaunch(configured);
   return launch && localPath(launch.script);
}

/** Match the effective executable and script while preserving extra client environment variables.
 * @param configured Parsed client registration.
 * @param node Expected local runtime.
 * @param mcp Expected server entry.
 * @returns Whether this registration already selects the requested build.
 */
export function selectsServer(configured: unknown, node: string, mcp: string) {
   const launch = stdioLaunch(configured);
   return (
      !!launch &&
      localPath(launch.executable)?.toLowerCase() === node.toLowerCase() &&
      localPath(launch.script)?.toLowerCase() === mcp.toLowerCase()
   );
}

/** Detect a missing launcher from a Blocksmith desktop development registration.
 * @param configured Untrusted connection settings from the client profile.
 * @returns Whether the expected development launcher is absent from its original checkout.
 */
export async function missingDevMcp(configured: unknown): Promise<boolean> {
   const launch = stdioLaunch(configured);
   if (!launch || !record(launch.env) || launch.env.ELECTRON_RUN_AS_NODE !== '1') return false;
   const executable = localPath(launch.executable);
   const script = localPath(launch.script);
   if (!executable || !script) return false;

   const suffix = '\\.desktop\\dev\\agent\\mcp.mjs';
   if (!script.toLowerCase().endsWith(suffix)) return false;
   const root = script.slice(0, -suffix.length);
   if (
      executable.toLowerCase() !==
      root.toLowerCase() + '\\node_modules\\electron\\dist\\electron.exe'
   )
      return false;

   try {
      return (await readProfile(script, bundleLimit)) === null;
   } catch {
      return false;
   }
}

/** Inspect the local script used by an enabled stdio registration without running it.
 * @param configured Untrusted connection settings from the client profile.
 * @param cache Optional per-scan cache of reads shared by clients using the same entry point.
 * @returns Verified version or undefined when the launch cannot be identified.
 */
export async function registeredMcp(
   configured: unknown,
   cache?: McpVersionCache
): Promise<McpIdentity | undefined> {
   const launch = stdioLaunch(configured);
   if (!launch) return;
   const { executable, script, env } = launch;

   const binary = basename(executable).toLowerCase();
   const absolute = localPath(executable);
   const node = binary === 'node' || binary === 'node.exe';
   const electron =
      (binary === 'electron.exe' || binary === 'blocksmith.exe') &&
      record(env) &&
      env.ELECTRON_RUN_AS_NODE === '1';
   if (!(
      (node && executable.toLowerCase() === binary) ||
      ((node || electron) && absolute && existsSync(absolute))
   ))
      return;

   const entry = localPath(script);
   if (!entry) return;
   try {
      const version = cache?.get(entry) ?? localVersion(entry);
      cache?.set(entry, version);
      return await version;
   } catch {
      return undefined;
   }
}
