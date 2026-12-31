import { z } from 'zod';

const header = {
   name: z.string(),
   access: z.int(),
   signature: z.string().optional(),
   side: z.enum(['CLIENT', 'SERVER']).optional(),
   intermediary: z.string().optional(),
   widened: z.enum(['accessible', 'extendable', 'both']).optional(),
   documentation: z.string().optional(),
};
const member = z.object({
   ...header,
   descriptor: z.string(),
   parameters: z.array(z.string().nullable()).optional(),
   exceptions: z.array(z.string()).optional(),
});
export const declaration = z.object({
   ...header,
   module: z.string(),
   parent: z.string().optional(),
   interfaces: z.array(z.string()),
   injected: z.array(z.string()).optional(),
   members: z.array(member),
});
export const artifact = z.object({
   id: z.string(),
   version: z.string(),
   origin: z.enum(['minecraft', 'fabric-api', 'loader', 'mixin', 'asm', 'mojang']),
   lifecycle: z.string().optional(),
   environment: z.string().optional(),
   depends: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
});
export const resource = z.object({
   registry: z.string(),
   id: z.string(),
   source: z.string(),
   name: z.string().optional(),
   spanish: z.string().optional(),
   references: z.array(z.string()).optional(),
   details: z.record(z.string(), z.unknown()).optional(),
});
const count = z.int().nonnegative();
export const catalogManifest = z.object({
   target: z.string(),
   java: z.int(),
   loader: z.string(),
   fabricApi: z.string(),
   yarn: z.string(),
   formats: z.object({
      world: count,
      protocol: count,
      dataPack: count,
      resourcePack: count,
      dataPackMinor: count.optional(),
      resourcePackMinor: count.optional(),
   }),
   assetIndex: count,
   development: z.array(z.string()),
   sha256: z.string().regex(/^[0-9a-f]{64}$/),
   resources: count,
   coverage: z.array(
      artifact.pick({ id: true, version: true, origin: true }).extend({
         classes: count,
         methods: count,
         constructors: count,
         fields: count,
         restricted: count,
         widened: count,
      })
   ),
});
export const inventory = z.object({
   artifacts: z.array(artifact),
   classes: z.array(declaration),
   resources: z.array(resource),
});
export type Artifact = z.infer<typeof artifact>;
export type Declaration = z.infer<typeof declaration>;
export type Member = z.infer<typeof member>;
export type Resource = z.infer<typeof resource>;

/** Translate every class token in a JVM descriptor or generic signature.
 * @param value JVM field, method or generic signature.
 * @param names Internal class names in the source and target namespaces.
 * @returns The signature retaining external classes and generic arguments.
 */
export function remap(value: string, names: Map<string, string>) {
   return value.replace(/L([\w$/]+)/g, (token, name: string) =>
      names.has(name) ? 'L' + names.get(name) : token
   );
}
