import { spawn } from 'node:child_process';
import { createHash, randomInt } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

import { type Overworld, terrainWidth } from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { bedrockSeed, bedrockTerrain } from './bedrock.ts';
import { bedrockStatus, executable, packs, root, serverVersion } from './bedrock-server.ts';

const digest = 'b291c6ad67f821e3fedef46a0b6f11a18c9168de7b4f321c7db8d69ad3680cd0';

/** Run an isolated server until the requested area has generated and been marked for saving.
 * @param cwd Private job directory with an empty player allowlist.
 * @param world Absolute northwest corner of the fragment.
 * @param signal Optional cancellation from the caller.
 * @returns Completion after a clean shutdown, never before the child releases the database.
 */
async function runServer(cwd: string, world: Overworld, signal?: AbortSignal) {
   signal?.throwIfAborted();
   const width = terrainWidth(world);
   const { x, z } = world;
   const east = x + width - 1,
      south = z + width - 1;
   const base = [x, -64, z, east, -64, south].join(' ');
   const server = spawn(join(cwd, executable), [], {
      cwd,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
   });
   const lines = createInterface({ input: server.stdout });
   let ready = false,
      marked = false,
      restored = false;
   let poll: ReturnType<typeof setInterval> | undefined;
   /** Stop a cancelled or unresponsive job. No inputs.
    * @returns Nothing. Cleanup waits for the close event.
    */
   function terminate() {
      server.kill();
   }
   const timeout = setTimeout(terminate, 150000);
   signal?.addEventListener('abort', terminate, { once: true });
   server.stdin.on('error', terminate);
   try {
      const status = await new Promise<number | null>((done) => {
         server.once('error', terminate);
         server.once('close', done);
         lines.on('line', (line) => {
            if (!ready && line.includes('Server started.')) {
               ready = true;
               server.stdin.write(
                  'gamerule randomtickspeed 0\ngamerule domobspawning false\ntickingarea add ' +
                     [x, 0, z, east, 0, south].join(' ') +
                     ' site true\n'
               );
               poll = setInterval(
                  () => server.stdin.write('testforblock ' + east + ' -64 ' + south + ' bedrock\n'),
                  750
               );
            } else if (ready && !marked && line.includes('Successfully found the block at')) {
               server.stdin.write('fill ' + base + ' barrier replace bedrock\n');
            } else if (line.endsWith(' ' + width * width + ' blocks filled')) {
               if (!marked) {
                  clearInterval(poll);
                  marked = true;
                  server.stdin.write('fill ' + base + ' bedrock replace barrier\n');
               } else if (!restored) {
                  restored = true;
                  poll = setTimeout(() => {
                     server.stdin.write('save hold\n');
                     poll = setInterval(() => server.stdin.write('save query\n'), 500);
                  }, 4000);
               }
            } else if (restored && line.includes('Files are now ready to be copied')) {
               clearInterval(poll);
               server.stdin.write('save resume\nstop\n');
            }
         });
      });
      signal?.throwIfAborted();
      if (status !== 0 || !restored)
         throw new UserError(
            'Bedrock no terminó la zona solicitada. Comprueba la memoria y vuelve a intentarlo.'
         );
   } finally {
      clearTimeout(timeout);
      clearInterval(poll);
      signal?.removeEventListener('abort', terminate);
      lines.close();
   }
}

/** Generate vanilla chunks in a disposable world, validating both seed and restored bedrock floor.
 * @param world Signed decimal seed, aligned origin and exact target.
 * @param signal Optional cancellation during setup, generation or database reads.
 * @returns The same packed cells as a read-only Bedrock save import.
 */
export async function generateBedrock(world: Overworld, signal?: AbortSignal) {
   if (world.seed === undefined || !bedrockStatus().installed)
      throw new UserError(
         'Para generar semillas instala Bedrock Dedicated Server ' +
            serverVersion +
            ' desde Ajustes > Librería > Minecraft Bedrock.'
      );
   const cwd = await mkdtemp(join(dirname(root), 'blocksmith-bedrock-'));
   try {
      const binary = join(cwd, executable);
      await link(join(root, executable), binary);
      const hash = createHash('sha256');
      for await (const bytes of createReadStream(binary, { signal })) hash.update(bytes);
      if (hash.digest('hex') !== digest)
         throw new UserError(
            'El ejecutable no coincide con Bedrock Dedicated Server ' +
               serverVersion +
               ' para Windows.'
         );
      for (const name of packs) await symlink(join(root, name), join(cwd, name), 'junction');
      const port = randomInt(49152, 65535);
      const config = [
         'server-name=Blocksmith',
         'level-name=site',
         'level-seed=' + world.seed,
         'allow-cheats=true',
         'online-mode=true',
         'allow-list=true',
         'enable-lan-visibility=false',
         'max-players=1',
         'server-port=' + port,
         'server-portv6=' + (port + 1),
         'view-distance=5',
         'tick-distance=4',
         'max-threads=2',
      ];
      await writeFile(join(cwd, 'server.properties'), config.join('\n') + '\n');
      await writeFile(join(cwd, 'allowlist.json'), '[]');
      await runServer(cwd, world, signal);
      const path = join(cwd, 'worlds', 'site');
      if (bedrockSeed(path) !== world.seed)
         throw new UserError('Bedrock generó una semilla diferente. Se descartó la zona.');
      return await bedrockTerrain(join(path, 'db'), world, signal);
   } finally {
      await rm(cwd, { recursive: true, force: true, maxRetries: 5 });
   }
}
