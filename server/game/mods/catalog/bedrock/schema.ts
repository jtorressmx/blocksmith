import { z } from 'zod';

import { bedrockCatalogs } from '../../../../../shared/mod-releases.ts';
import { resource } from '../schema.ts';

export const bedrockId = z.enum(bedrockCatalogs.map((release) => release.id));
export const kinds = z.enum([
   'class',
   'interface',
   'type',
   'enum',
   'constant',
   'function',
   'method',
   'constructor',
   'field',
   'event',
]);
const entry = z.object({
   module: z.string(),
   kind: kinds,
   owner: z.string().optional(),
   name: z.string(),
   symbol: z.string(),
   signature: z.string(),
   bases: z.array(z.string()).optional(),
   deprecated: z.boolean().optional(),
   restrictions: z.array(z.string()).optional(),
   privileges: z.record(z.string(), z.string().array()).optional(),
});
export type Entry = z.infer<typeof entry>;
export const bedrockIndex = z.object({ api: entry.array(), resources: resource.array() });
export const bedrockManifest = z.object({
   target: bedrockId,
   samples: z.string(),
   sourceHash: z.string(),
   sha256: z.string(),
   license: z.string(),
   modules: z.record(z.string(), z.string()),
   declarations: z.int(),
   resources: z.int(),
   registries: z.record(z.string(), z.int()),
   kinds: z.record(z.string(), z.int()),
});
