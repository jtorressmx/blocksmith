import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

import { z } from 'zod';

import { forest } from './forest.ts';
import { playable } from './pack.ts';
import { giant, places } from './tree.ts';

const root = resolve(import.meta.dirname, '../..');
const lab = mkdtempDisposableSync(join(tmpdir(), 'blocksmith-flor-'));
const client = spawn(process.execPath, [join(root, 'server/mcp.ts')], {
   cwd: root,
   env: { ...process.env, MB_DATA_DIR: lab.path },
   windowsHide: true,
   stdio: ['pipe', 'pipe', 'inherit'],
});
const lines = createInterface({ input: client.stdout })[Symbol.asyncIterator]();
let sequence = 0;
const envelope = z.object({
   id: z.number().optional(),
   result: z.unknown(),
   error: z.unknown().optional(),
});

/** Send a single request on the same isolated MCP channel.
 * @param method JSON-RPC method.
 * @param params Named arguments.
 * @returns Matching response after any notifications.
 */
async function rpc(method: string, params: object) {
   const id = ++sequence;
   client.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
   for (;;) {
      const line = await lines.next();
      if (line.done) throw Error('MCP closed');
      const out = envelope.parse(JSON.parse(line.value));
      if (out.id !== id) continue;
      if (out.error) throw Error(JSON.stringify(out.error).slice(0, 450));
      return out.result;
   }
}

/** Invoke a tool expecting a JSON text result.
 * @param name Registered MCP tool.
 * @param args Tool arguments.
 * @returns Parsed JSON for the caller to validate.
 */
async function call(name: string, args: object): Promise<unknown> {
   const out = z
      .object({
         isError: z.boolean().optional(),
         content: z.array(z.object({ text: z.string().optional() })),
      })
      .parse(await rpc('tools/call', { name, arguments: args }));
   const value = out.content.find((row) => row.text)?.text;
   if (!value || out.isError) throw Error(name + ': ' + value?.slice(0, 580));
   return JSON.parse(value);
}

/** Rebuild the reviewed route and export its landscape entirely through MCP. No inputs.
 * @returns Importable Bedrock archive before applying the gameplay packs.
 */
async function build() {
   await rpc('initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'Cempasúchil', version: '1.0.0' },
   });
   client.stdin.write(
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n'
   );
   const version = 'bedrock:1.26.70';
   await call('create_workspace', { name: 'Bosque de cempasúchil', target: version });
   await call('set_session_task', { title: 'Componiendo el bosque de cempasúchil' });
   const project = z.object({ id: z.uuid(), revision: z.number() });
   const created = project.parse(
      await call('create_project', {
         name: 'Cempasúchil · El Árbol del Sol',
         version,
         guide: false,
      })
   );
   const { project: base } = z.object({ project }).parse(
      await call('edit_map', {
         ...created,
         points: places,
         zones: [
            {
               id: 'bosque',
               name: 'Bosque de cempasúchil',
               from: [-250, 54, -250],
               to: [249, 140, 249],
            },
            { id: 'arbol', name: 'Árbol del Sol', from: [-52, 64, -52], to: [52, 138, 52] },
         ],
      })
   );
   const { operations, blocks } = giant();
   const { previewId } = z.object({ previewId: z.uuid() }).parse(
      await call('edit_blocks', {
         ...base,
         operations,
         zone: 'arbol',
         compact: true,
         dryRun: true,
      })
   );
   const draft = { id: base.id, previewId };
   const report = z.object({
      failedRoute: z.literal(false),
      placement: z.object({ errors: z.array(z.unknown()).length(0) }),
      designChecks: z.array(z.object({ at: z.array(z.number()) })),
      access: z.object({
         destinations: z.array(z.object({ status: z.literal('reachable') })).length(2),
      }),
   });
   const review = report.parse(
      await call('review_project', {
         ...draft,
         cutaway: false,
         walkthrough: 0,
         route: { entrance: 'umbral', destinations: ['raiz', 'cenit'] },
      })
   );
   const intentional = [
      {
         at: [0, 65, -36],
         purpose:
            'Paseo exterior entre luminarias. Se deja libre para caminar desde la entrada hasta la escalera.',
      },
   ];
   for (const check of review.designChecks) assert.deepEqual(check.at, intentional[0].at);
   await call('render_project', { ...draft, throughY: 66, view: 'top' });
   const { project: saved } = z
      .object({
         project: project.extend({ count: z.literal(blocks.length) }),
         verified: z.literal(true),
      })
      .parse(await call('commit_preview', { ...base, previewId, intentional, compact: true }));
   const { landscape, trees, water } = forest();
   const result = z
      .object({ path: z.string(), spawn: z.array(z.number()), offsetY: z.literal(0) })
      .parse(await call('export_world', { ...saved, type: 'void', landscape }));
   assert.deepEqual(result.spawn, places[0].at);
   process.stdout.write(
      JSON.stringify({ trees, water, spawn: result.spawn, blocks: blocks.length }) + '\n'
   );
   return readFileSync(result.path);
}
try {
   const world = await build();
   writeFileSync(join(import.meta.dirname, 'bosque.mcworld'), playable(world));
} finally {
   client.stdin.end();
   if (client.exitCode === null)
      await new Promise<void>((done) => client.once('close', () => done()));
   lab.remove();
}
