import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, glob, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

import { mcpBuild } from '../../server/mcp-build.ts';
import type { runtime } from '../../server/runtime.ts';
import { dataDir } from '../../server/storage.ts';
import { isAppVersion } from '../../shared/map.ts';
import { readProfile } from './profiles.ts';
import { registryFiles } from './registry-files.ts';

const destinations = new WeakMap<typeof runtime, typeof runtime>();
const bundleLimit = 4 * 1024 * 1024;

/** Identify a pinned bundle by its source checkout and contents.
 * @param root Absolute source checkout.
 * @param source Bytes of the MCP bundle.
 * @returns The key used in the development snapshot path.
 */
function snapshotKey(root: string, source: Buffer): string {
   return createHash('sha256').update(root.toLowerCase()).update(source).digest('hex').slice(0, 16);
}

/** Resolve one immutable launch target per desktop process, even when two wrappers embed the same MCP.
 * @param server Trusted runtime of the current desktop window.
 * @returns Stable installed launcher or a versioned development snapshot outside the checkout.
 */
export function destination(server: typeof runtime) {
   const dev = server.checkout;
   if (!dev) return server;
   const cached = destinations.get(server);
   if (cached) return cached;
   const key = snapshotKey(dev.root, readFileSync(server.mcp));
   if (!isAppVersion(dev.registry) || !isAppVersion(mcpBuild))
      throw new Error('Versión no válida.');
   const target = {
      ...server,
      node: dev.node,
      mcp: join(dataDir, 'mcp', dev.registry, key, mcpBuild, 'agent', 'mcp.mjs'),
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

/** Pin the chosen development build, its Java bridge and shared registry without copying the player's files.
 * @param server Trusted runtime from the focused window.
 * @returns Durable launch parameters. Installed desktop builds already have a stable launcher.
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
   await publish(dirname(target.mcp), async (stage) => {
      await copyFile(source, join(stage, 'mcp.mjs'));
      await copyFile(bridge, join(stage, 'Overworld.java'));
   });
   const installed = await readProfile(target.mcp, bundleLimit);
   if (!installed || !installed.equals((await readProfile(source, bundleLimit)) ?? Buffer.alloc(0)))
      throw new Error('No se pudo verificar la copia del MCP.');
   return target;
}
