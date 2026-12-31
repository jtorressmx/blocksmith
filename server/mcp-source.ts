import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';

import { z } from 'zod';

import { modCatalogs } from '../shared/mod-releases.ts';

/** Identify the MCP from its local inputs without consulting Git, the app release or a client profile.
 * @param root Trusted Blocksmith checkout containing the server source.
 * @returns Independent SemVer build, guides, mod inventories, their encoded byte count and watched inputs.
 */
export function mcpSource(root: string) {
   const files = new Map<string, string>();
   /** Normalize line endings before hashing and follow local server imports once.
    * @param path Repository-relative source path.
    * @returns Normalized file contents.
    */
   function read(path: string): string {
      const cached = files.get(path);
      if (cached !== undefined) return cached;
      const source = readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');
      files.set(path, source);
      if (path.endsWith('.ts')) {
         for (const [, file] of source.matchAll(
            /\b(?:from\s+|import\s*\(?\s*)['"](\.{1,2}\/[^'"]+\.(?:ts|json))['"]/g
         )) {
            const dep = posix.join(posix.dirname(path), file);
            if (dep.startsWith('server/') || dep.startsWith('shared/')) read(dep);
         }
      }
      return source;
   }
   const release = z
      .object({
         version: z
            .string()
            .regex(
               /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*)?$/
            )
            .max(48),
         contract: z.int().positive().max(9999),
      })
      .parse(JSON.parse(read('mcp.json')));
   read('server/mcp.ts');
   read('server/world/Overworld.java');
   const modArchives: Record<string, { manifest: string; archive: string }> = {};
   let catalogBytes = 0;
   for (const { id } of modCatalogs) {
      const base = 'server/game/mods/catalog/' + id.replace(':', '-');
      const archive = readFileSync(join(root, base + '.br'), 'base64');
      files.set(base + '.br', archive);
      modArchives[id] = { manifest: read(base + '.json'), archive };
      catalogBytes += archive.length + Buffer.byteLength(modArchives[id].manifest);
   }
   const skill = '.agents/skills/minecraft-architect/';
   const guideSources = {
      build: read(skill + 'SKILL.md'),
      review: read(skill + 'references/review.md'),
      worlds: read(skill + 'references/worlds.md'),
      workshop: [
         read('server/mcp/workshop-guide.md'),
         read('.agents/skills/minecraft-workshop/SKILL.md'),
      ].join('\n\n'),
   };
   const lock = z
      .object({
         packages: z.record(
            z.string(),
            z.object({
               version: z.string().optional(),
               integrity: z.string().optional(),
               dev: z.boolean().optional(),
            })
         ),
      })
      .parse(JSON.parse(read('package-lock.json')));
   files.set(
      'package-lock.json',
      JSON.stringify(Object.entries(lock.packages).filter(([name, pkg]) => name && !pkg.dev))
   );
   const hash = createHash('sha256');
   for (const path of [...files.keys()].sort())
      hash
         .update(path)
         .update('\0')
         .update(files.get(path) ?? '')
         .update('\0');
   const mcpBuild =
      release.version + '+c' + release.contract + '.' + hash.digest('hex').slice(0, 16);
   return {
      mcpBuild,
      guideSources,
      modArchives,
      catalogBytes,
      watchFiles: [...files.keys()].map((path) => join(root, path)),
   };
}
