import { spawn } from 'node:child_process';
import { createHash, randomInt } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { link, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

import { type Overworld, terrainWidth } from '../../shared/overworld.ts';
import { UserError } from '../core/limits.ts';
import { bedrockSeed, bedrockArea } from './bedrock.ts';
import { bedrockStatus, executable, packs, root, serverVersion } from './bedrock-server.ts';

const digest = 'b291c6ad67f821e3fedef46a0b6f11a18c9168de7b4f321c7db8d69ad3680cd0';

/** Run an isolated server until the requested area has generated and been marked for saving.
 * @param cwd Private job directory with an empty player allowlist.
 * @param world Absolute northwest corner of the fragment.
 * @param signal Optional cancellation from the caller.
 * @param requested Row-major indices to materialize in the disposable world.
 * @returns Completion after a clean shutdown, never before the child releases the database.
 */
async function runServer(
   cwd: string,
   world: Overworld,
   signal: AbortSignal | undefined,
   requested: Set<number>
) {
   signal?.throwIfAborted();
   const width = terrainWidth(world);
   const side = width / 16;
   const jobs: { east: number; south: number; base: string; count: number }[] = [];
   const pending = new Set(requested);
   for (const index of requested) {
      if (!pending.has(index)) continue;
      const col = index % side,
         row = Math.floor(index / side);
      let dx = 1,
         dz = 1;
      while (col + dx < side && pending.has(index + dx)) dx++;
      while (
         row + dz < side &&
         Array.from({ length: dx }, (_, i) => index + dz * side + i).every((i) => pending.has(i))
      )
         dz++;
      for (let z = 0; z < dz; z++)
         for (let x = 0; x < dx; x++) pending.delete(index + z * side + x);
      const x = world.x + col * 16,
         z = world.z + row * 16,
         east = x + dx * 16 - 1,
         south = z + dz * 16 - 1;
      jobs.push({
         east,
         south,
         base: [x, -64, z, east, -64, south].join(' '),
         count: dx * dz * 256,
      });
   }
   let current = 0;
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
   /** Activate only the next rectangle of missing chunks. No inputs.
    * @returns Nothing. A successful floor probe starts the bounded save sequence.
    */
   function requestNext() {
      const { base, east, south } = jobs[current];
      marked = false;
      server.stdin.write('tickingarea add ' + base + ' site' + current + ' true\n');
      poll = setInterval(
         () => server.stdin.write('testforblock ' + east + ' -64 ' + south + ' bedrock\n'),
         500
      );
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
               server.stdin.write('gamerule randomtickspeed 0\ngamerule domobspawning false\n');
               requestNext();
            } else if (
               ready &&
               !marked &&
               !restored &&
               line.includes('Successfully found the block at')
            ) {
               server.stdin.write('fill ' + jobs[current].base + ' barrier replace bedrock\n');
            } else if (!restored && line.endsWith(' ' + jobs[current].count + ' blocks filled')) {
               if (!marked) {
                  clearInterval(poll);
                  marked = true;
                  server.stdin.write('fill ' + jobs[current].base + ' bedrock replace barrier\n');
               } else if (++current < jobs.length) {
                  if (current >= 9)
                     server.stdin.write('tickingarea remove site' + (current - 9) + '\n');
                  requestNext();
               } else {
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
 * @param requested Requested missing chunks in row order.
 * @returns The same packed cells as a read-only Bedrock save import.
 */
export async function generateBedrock(
   world: Overworld,
   requested: Set<number>,
   signal?: AbortSignal
) {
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
      await runServer(cwd, world, signal, requested);
      const path = join(cwd, 'worlds', 'site');
      if (bedrockSeed(path) !== world.seed)
         throw new UserError('Bedrock generó una semilla diferente. Se descartó la zona.');
      return await bedrockArea(join(path, 'db'), world, signal, requested);
   } finally {
      await rm(cwd, { recursive: true, force: true, maxRetries: 5 });
   }
}
