import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, glob, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { mcpBuild } from '../../server/mcp-build.ts';
import type { runtime } from '../../server/runtime.ts';
import { dataDir } from '../../server/storage.ts';
import { mcpSettings } from '../../shared/agents.ts';
import { isAppVersion } from '../../shared/map.ts';
import { registeredMcp } from './agent-version.ts';
import { compatibility } from './mcp-compatibility.ts';
import { readProfile } from './profiles.ts';
import { registryFiles } from './registry-files.ts';

const destinations = new WeakMap<typeof runtime, typeof runtime>();
const bundleLimit = 4 * 1024 * 1024;

/** Locate the stable development launcher for a checkout.
 * @param root Absolute checkout path.
 * @returns The persistent launch path shared by successive builds.
 */
function developmentLauncher(root: string): string {
   const key = createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 16);
   return join(dataDir, 'mcp', 'development', key, 'agent', 'mcp.mjs');
}

/** Identify a pinned bundle by its source checkout and contents.
 * @param root Absolute source checkout.
 * @param source Bytes of the MCP bundle.
 * @returns The key used in the development snapshot path.
 */
function snapshotKey(root: string, source: Buffer): string {
   return createHash('sha256').update(root.toLowerCase()).update(source).digest('hex').slice(0, 16);
}

/** Resolve one stable launch target for the installed app or the development checkout.
 * @param server Trusted runtime of the current desktop window.
 * @returns The persistent client launcher.
 */
export function destination(server: typeof runtime) {
   const dev = server.checkout;
   if (!dev) return server;
   const cached = destinations.get(server);
   if (cached) return cached;
   if (!isAppVersion(dev.registry) || !isAppVersion(mcpBuild))
      throw new Error('Versión no válida.');
   const target = {
      ...server,
      node: dev.node,
      mcp: developmentLauncher(dev.root),
   };
   destinations.set(server, target);
   return target;
}

/** Recognize a snapshot previously pinned from this checkout under the current data directory.
 * @param file Normalized launch script from an existing registration.
 * @param root Absolute checkout used by the desktop instance.
 * @returns Whether the stored bundle matches its checkout-specific path key.
 */
export async function pinnedForCheckout(file: string, root: string): Promise<boolean> {
   if (dataDir === ':memory:') return false;
   const parts = relative(join(dataDir, 'mcp'), file).split(sep);
   const [registry, key, build, agent, script] = parts;
   if (
      parts.length !== 5 ||
      !isAppVersion(registry) ||
      !/^[a-f0-9]{16}$/.test(key) ||
      !isAppVersion(build) ||
      agent.toLowerCase() !== 'agent' ||
      script.toLowerCase() !== 'mcp.mjs'
   )
      return false;
   try {
      const bytes = await readProfile(file, bundleLimit);
      return bytes !== null && snapshotKey(root, bytes) === key;
   } catch {
      return false;
   }
}

/** Publish only complete directories, accepting another window winning the same installation race.
 * @param target Version-specific destination.
 * @param fill Callback writing the staged files into a new empty directory.
 * @returns Completion after publication or cleanup of the private staging directory.
 */
async function publish(target: string, fill: (dir: string) => Promise<void>) {
   if (existsSync(target)) return;
   const parent = dirname(target);
   await mkdir(parent, { recursive: true });
   const stage = await mkdtemp(join(parent, '.install-'));
   try {
      await fill(stage);
      await rename(stage, target).catch((error: unknown) => {
         if (!existsSync(target)) throw error;
      });
   } finally {
      await rm(stage, { recursive: true, force: true });
   }
}

/** Stage a development build and atomically switch its stable launcher after verification.
 * @param server Trusted runtime from the focused window.
 * @returns Durable launch parameters. Existing connections keep their running snapshot.
 */
export async function pinServer(server: typeof runtime) {
   const dev = server.checkout;
   if (!dev) return server;
   const target = destination(server);
   if (dataDir === ':memory:' || !existsSync(dev.node))
      throw new Error('Falta Node.js o el perfil local.');
   const source = server.mcp;
   const bridge = join(dev.root, 'server', 'world', 'Overworld.java');
   const registry = join(dev.root, 'node_modules', 'minecraft-data', 'minecraft-data', 'data');
   const folder = join(
      dataDir,
      'mcp',
      dev.registry,
      'node_modules',
      'minecraft-data',
      'minecraft-data',
      'data'
   );
   await publish(folder, async (stage) => {
      for await (const file of glob(registryFiles, { cwd: registry })) {
         const dest = join(stage, file);
         await mkdir(dirname(dest), { recursive: true });
         await copyFile(join(registry, file), dest);
      }
      if (!existsSync(join(stage, 'dataPaths.json')))
         throw new Error('Falta el catálogo de bloques.');
   });
   const key = snapshotKey(dev.root, readFileSync(source));
   const snapshot = join(dataDir, 'mcp', dev.registry, key, mcpBuild, 'agent', 'mcp.mjs');
   await publish(dirname(snapshot), async (stage) => {
      await copyFile(source, join(stage, 'mcp.mjs'));
      await copyFile(bridge, join(stage, 'Overworld.java'));
   });
   const installed = await readProfile(snapshot, bundleLimit);
   if (!installed || !installed.equals((await readProfile(source, bundleLimit)) ?? Buffer.alloc(0)))
      throw new Error('No se pudo verificar la copia del MCP.');
   const identity = await registeredMcp(mcpSettings(target.node, snapshot, true));
   if (!identity || compatibility(identity, mcpBuild).compatibility !== 'current')
      throw new Error('No se pudo verificar la compilación del MCP.');
   const path = relative(dirname(target.mcp), snapshot).split(sep).join('/');
   const launcher = 'await import(new URL(' + JSON.stringify(path) + ', import.meta.url).href);\n';
   if ((await readProfile(target.mcp, 4096))?.toString('utf8') === launcher) return target;
   const parent = dirname(target.mcp);
   await mkdir(parent, { recursive: true });
   const stage = await mkdtemp(join(parent, '.launcher-'));
   try {
      const staged = join(stage, 'mcp.mjs');
      await writeFile(staged, launcher, { flag: 'wx' });
      await rename(staged, target.mcp);
   } finally {
      await rm(stage, { recursive: true, force: true });
   }
   return target;
}
