import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

import { context } from 'esbuild';

import { bundle } from './bundle.ts';

/** Watch the native entry points independently of React's hot updates.
 * @param port Port of the already listening local renderer server.
 * @returns Completion when the preview is closed or the process is interrupted.
 */
export async function preview(port: number): Promise<void> {
   const root = resolve(import.meta.dirname, '..');
   const output = join(root, '.desktop', 'dev');
   const binary: unknown = createRequire(import.meta.url)('electron');
   if (typeof binary !== 'string') throw new Error('No se encontró Electron.');
   const executable = binary;
   const events = new EventEmitter();
   let child: ChildProcess | undefined;
   let stopping = false;

   /** End the session when the window closes or the terminal is interrupted. No inputs.
    * @returns Nothing.
    */
   function finish() {
      events.emit('close');
   }

   /** Close just the current preview before rebuilding or stopping. No inputs.
    * @returns Completion after Electron has released its profile.
    */
   async function close() {
      const current = child;
      child = undefined;
      if (!current || current.exitCode !== null || current.signalCode !== null) return;
      const exited = once(current, 'exit');
      if (current.connected) current.disconnect();
      const fallback = setTimeout(() => current.kill(), 2500);
      try {
         await exited;
      } finally {
         clearTimeout(fallback);
      }
   }

   /** Launch the newest complete build without disturbing a running installed app. No inputs.
    * @returns Completion after dispatching the replacement window.
    */
   async function restart() {
      await close();
      if (stopping) return;
      const main = join(output, 'app/server/main.mjs');
      const instance = spawn(executable, [main, '--user-data-dir=' + join(output, 'profile')], {
         cwd: root,
         stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
      });
      child = instance;
      instance.once('error', (error) => events.emit('error', error));
      instance.once('exit', (code) => {
         if (child !== instance) return;
         if (code) events.emit('error', new Error('Electron terminó con código ' + code));
         else finish();
      });
   }

   const options = bundle(root, output, port);
   const watcher = await context({
      ...options,
      logLevel: 'warning',
      plugins: [
         ...(options.plugins ?? []),
         {
            name: 'blocksmith-preview',
            /** Restart only after the watcher produces valid outputs.
             * @param build Plugin context for both desktop entries.
             * @returns Nothing.
             */
            setup(build) {
               build.onEnd(async ({ errors }) => {
                  if (!errors.length) await restart();
               });
            },
         },
      ],
   });
   process.once('SIGINT', finish);
   process.once('SIGTERM', finish);
   try {
      const closed = once(events, 'close');
      await watcher.watch();
      await closed;
   } finally {
      stopping = true;
      await watcher.dispose();
      await close();
      process.off('SIGINT', finish);
      process.off('SIGTERM', finish);
   }
}
