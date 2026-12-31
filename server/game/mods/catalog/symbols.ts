import { z } from 'zod';

import { UserError } from '../../../core/limits.ts';
import manifest from './fabric-1.21.1.json' with { type: 'json' };
import {
   type Catalog,
   label,
   normalize,
   page,
   pageQuery,
   profile,
   validateProfile,
} from './library.ts';
import { artifact, type Artifact, type Declaration, type Member, remap } from './schema.ts';
import { topics } from './topics.ts';

export const apiQuery = pageQuery.extend({
   origin: artifact.shape.origin.optional(),
   surface: z
      .enum(['game', 'api', 'implementation', 'library'])
      .optional()
      .describe(
         'API namespaces, implementation packages of Fabric and Loader, Minecraft game classes or supporting libraries.'
      ),
   synthetic: z.boolean().optional().describe('Set false to omit compiler-generated declarations.'),
   module: label.optional().describe('Exact artifact ID from get_mod_catalog.'),
   package: label.optional().describe('Package and its subpackages, e.g. net.fabricmc.fabric.api.'),
   owner: label
      .optional()
      .describe(
         'Exact simple or fully qualified declaring class in Yarn or intermediary names. Use $ for nested types.'
      ),
   ancestors: z
      .boolean()
      .optional()
      .describe('Also inspect declarations on supertypes and injected interfaces of owner.'),
   kind: z
      .enum(['class', 'method', 'constructor', 'field', 'event'])
      .optional()
      .describe('Event selects fields or methods returning Fabric Event.'),
   name: label
      .optional()
      .describe('Exact member or simple class name, including <init>, method_6025 or AFTER_DEATH.'),
   descriptor: z
      .string()
      .min(1)
      .max(2048)
      .optional()
      .describe('Exact JVM descriptor in either namespace.'),
   symbol: z
      .string()
      .min(1)
      .max(2560)
      .optional()
      .describe('Exact symbol copied from a previous result.'),
   visibility: z
      .enum(['exposed', 'public', 'protected', 'private', 'package', 'all'])
      .optional()
      .describe(
         'Default exposed includes public and protected declarations. Check owner access and internal markers.'
      ),
   side: z
      .enum(['client', 'server', 'unrestricted'])
      .optional()
      .describe(
         'Physical environment annotation or module constraint. Unrestricted does not imply logical thread safety.'
      ),
   status: z.enum(['discovered', 'integrated', 'verified']).optional(),
   profile: profile
      .optional()
      .describe('Evaluate direct export bindings against just this contract revision.'),
});
type Request = z.infer<typeof apiQuery>;
type Hit = { type: Declaration; module: Artifact; member?: Member };
const primitive: Record<string, string> = {
   B: 'byte',
   C: 'char',
   D: 'double',
   F: 'float',
   I: 'int',
   J: 'long',
   S: 'short',
   Z: 'boolean',
   V: 'void',
};
const event = 'Lnet/fabricmc/fabric/api/event/Event;';

/** Decode the exact erased signature, including synthetic constructor arguments.
 * @param member Field or callable to inspect.
 * @returns Readable parameter names, types and result, or a field type.
 */
function signature(member: Member) {
   const types = [...member.descriptor.matchAll(/(\[*)(L[^;]+;|[BCDFIJSZV])/g)].map(
      ([, array, type]) =>
         (primitive[type] ?? type.slice(1, -1).replaceAll('/', '.')) + '[]'.repeat(array.length)
   );
   const result = types.pop();
   if (!member.descriptor.startsWith('(')) return { type: result };
   return {
      parameters: types.map((type, index) => ({
         type,
         name: member.parameters?.[index] ?? undefined,
      })),
      returns: result,
   };
}

/** Translate JVM access bits into Java visibility.
 * @param flags Class or member flags.
 * @returns Declared visibility after Fabric transitive widening.
 */
function visibility(flags: number) {
   return flags & 1 ? 'public' : flags & 4 ? 'protected' : flags & 2 ? 'private' : 'package';
}

/** Identify a binary surface without treating public implementation details as an API contract.
 * @param type Declaring class.
 * @param module Exact artifact.
 * @returns The source of the stability expectation.
 */
function surface(type: Declaration, module: Artifact) {
   if (module.origin === 'minecraft') return 'game';
   if (module.origin === 'loader' || module.origin === 'fabric-api')
      return /^net\/fabricmc\/(?:fabric\/|loader\/)?api\//.test(type.name)
         ? 'api'
         : 'implementation';
   return 'library';
}

/** Read the physical environment declared by the module, class or individual member.
 * @param hit Matching class and optional member.
 * @returns A client, dedicated server or unrestricted physical environment.
 */
function environment({ type, member, module }: Hit) {
   const side = member?.side ?? type.side ?? module.environment?.toUpperCase();
   return side === 'CLIENT' ? 'client' : side === 'SERVER' ? 'server' : 'unrestricted';
}

/** Identify an overload independently of result ordering.
 * @param type Declaring class.
 * @param member Optional field, method or constructor.
 * @returns A stable qualified ID within this release.
 */
export function symbol(type: Declaration, member?: Member) {
   const owner = type.name.replaceAll('/', '.');
   return member
      ? owner +
           '#' +
           member.name +
           (member.descriptor.startsWith('(') ? '' : ':') +
           member.descriptor
      : owner;
}

/** Traverse declared supertypes and Loom's injected interfaces with cycle protection.
 * @param catalog Release indexes.
 * @param roots Initial declarations.
 * @returns All reachable declarations, with each owner listed once.
 */
function hierarchy(catalog: Catalog, roots: Declaration[]) {
   const found = new Set(roots);
   for (const type of found) {
      for (const id of [type.parent, ...type.interfaces, ...(type.injected ?? [])]) {
         const parent = id && catalog.types.get(id.split('<')[0]);
         if (parent) found.add(parent);
      }
   }
   return [...found];
}

/** Resolve a Fabric event's listener type and the actual callback payload.
 * @param catalog Versioned class inventory.
 * @param member Event field or factory.
 * @returns Listener methods with precise parameters, when the callback is a concrete type.
 */
function listener(catalog: Catalog, member: Member) {
   const name = member.signature?.match(/Lnet\/fabricmc\/fabric\/api\/event\/Event<L([^;<]+)/)?.[1];
   const callback = name && catalog.types.get(name);
   if (!callback) return;
   return {
      owner: symbol(callback),
      methods: hierarchy(catalog, [callback]).flatMap((type) =>
         type.members
            .filter((m) => m.access & 1024 && m.descriptor.startsWith('('))
            .map((m) => ({ symbol: symbol(type, m), ...signature(m) }))
      ),
   };
}

/** Resolve native export fields for one overload under the optional profile pin.
 * @param catalog Loaded release.
 * @param member Member to check.
 * @param pin Requested profile, if supplied.
 * @returns Direct bindings only, excluding use in unrelated implementation code.
 */
function links(catalog: Catalog, member?: Member, pin?: Request['profile']) {
   const rows = member && catalog.links.get(member);
   return pin
      ? rows?.filter((row) => row.kind === pin.kind && row.rulesVersion === pin.rulesVersion)
      : rows;
}

/** Translate one matching declaration to a bounded developer-facing record.
 * @param catalog Loaded release.
 * @param hit Declaring class, source artifact and optional member.
 * @param request Output depth and optional rules pin.
 * @returns Identity, visibility, export status and optionally exact signatures and metadata.
 */
function describe(catalog: Catalog, hit: Hit, request: Request) {
   const { type, module, member } = hit;
   const item = member ?? type;
   const { access } = item;
   const method = member?.descriptor.startsWith('(');
   const bindings = links(catalog, member, request.profile);
   const kind = !member
      ? 'class'
      : !method
        ? 'field'
        : member.name === '<init>'
          ? 'constructor'
          : 'method';
   const summary = {
      symbol: symbol(type, member),
      kind,
      origin: module.origin,
      module: module.id,
      surface: surface(type, module),
      visibility: visibility(access),
      ownerVisibility: visibility(type.access),
      side: environment(hit),
      static: !!(access & 8),
      abstract: !!(access & 1024),
      final: !!(access & 16),
      deprecated: !!((type.access | access) & 131072) || module.lifecycle === 'deprecated',
      experimental: module.lifecycle === 'experimental' || undefined,
      synthetic: !!(access & 4096) || undefined,
      bridge: method && access & 64 ? true : undefined,
      widened: item.widened,
      status: bindings?.length ? 'integrated' : 'discovered',
      bindings,
      event: member?.descriptor.endsWith(event) ? listener(catalog, member) : undefined,
      ...(member
         ? {
              name: member.name,
              owner: symbol(type),
              descriptor: member.descriptor,
              ...signature(member),
           }
         : {}),
   };
   if (!request.detail && !request.symbol) return summary;
   return {
      ...summary,
      version: module.version,
      accessFlags: access,
      intermediary: {
         owner: (type.intermediary ?? type.name).replaceAll('/', '.'),
         name: member?.intermediary ?? member?.name,
         descriptor: member && remap(member.descriptor, catalog.binary),
      },
      genericSignature: item.signature,
      throws: member?.exceptions?.map((name) => name.replaceAll('/', '.')),
      parent: type.parent?.replaceAll('/', '.'),
      interfaces: type.interfaces.map((name) => name.replaceAll('/', '.')),
      injected: type.injected?.map((name) => name.replaceAll('/', '.')),
      yarnDocumentation: item.documentation,
      javadoc:
         module.origin === 'minecraft'
            ? 'https://maven.fabricmc.net/docs/yarn-' +
              manifest.yarn +
              '/' +
              type.name.replaceAll('$', '.') +
              '.html'
            : undefined,
   };
}

/** Restrict results to exact owner aliases before expanding inheritance.
 * @param catalog Named and intermediary declarations.
 * @param request Validated owner and hierarchy controls.
 * @returns Candidate classes in deterministic order.
 */
function owners(catalog: Catalog, request: Request) {
   const { owner, ancestors } = request;
   if (!owner) {
      if (ancestors)
         throw new UserError('Indica owner para consultar las clases e interfaces superiores.');
      return catalog.classes;
   }
   const id = owner.replaceAll('.', '/');
   const roots = catalog.classes.filter((t) =>
      [t.name, t.intermediary].some((n) => n === id || n?.endsWith('/' + id))
   );
   return ancestors ? hierarchy(catalog, roots) : roots;
}

/** Search exact symbols or intersect case-insensitive terms over both JVM namespaces.
 * @param catalog Verified classes and adapter bindings.
 * @param request Parsed filters and page controls from apiQuery.
 * @returns One stable page. Overloads and bridge methods retain their distinct descriptors.
 */
export function searchApi(catalog: Catalog, request: Request) {
   validateProfile(request.profile);
   const { topic, origin, kind, name, descriptor, visibility: access = 'exposed', query } = request;
   const words = query ? normalize(query).split(/\s+/) : [];
   const matches: Hit[] = [],
      exact: Hit[] = [];
   const prefix = request.package?.replaceAll('.', '/');
   for (const type of owners(catalog, request)) {
      const module = catalog.modules.get(type.module);
      if (
         !module ||
         (origin && module.origin !== origin) ||
         (request.module && request.module !== type.module)
      )
         continue;
      if (request.surface && request.surface !== surface(type, module)) continue;
      if (prefix && !type.name.startsWith(prefix + '/')) continue;
      if (topic && !topics[topic].classes.test(type.name)) continue;
      const owner = type.name.split('/').at(-1);
      const alias = type.intermediary?.split('/').at(-1);
      const classText = words.length
         ? normalize(type.name + ' ' + (type.intermediary ?? '') + ' ' + type.module)
         : '';
      for (const member of kind === 'class'
         ? [undefined]
         : kind
           ? type.members
           : [undefined, ...type.members]) {
         const item = member ?? type;
         if (request.synthetic !== undefined && request.synthetic !== !!(item.access & 4096))
            continue;
         if (
            access === 'exposed'
               ? !(item.access & 5)
               : access !== 'all' && visibility(item.access) !== access
         )
            continue;
         const key = member?.name ?? owner;
         if (name && name !== key && name !== (member ? member.intermediary : alias)) continue;
         if (request.symbol && request.symbol !== symbol(type, member)) continue;
         if (kind === 'event' && !member?.descriptor.endsWith(event)) continue;
         if (kind === 'field' && member?.descriptor.startsWith('(')) continue;
         if (kind === 'constructor' && key !== '<init>') continue;
         if (kind === 'method' && (!member?.descriptor.startsWith('(') || key === '<init>'))
            continue;
         if (
            descriptor &&
            (!member ||
               !(
                  member.descriptor === descriptor ||
                  remap(member.descriptor, catalog.binary) === descriptor
               ))
         )
            continue;
         const hit = { type, module, member };
         if (request.side && environment(hit) !== request.side) continue;
         if (
            request.status &&
            request.status !==
               (links(catalog, member, request.profile)?.length ? 'integrated' : 'discovered')
         )
            continue;
         if (words.length) {
            const text = member
               ? classText +
                 ' ' +
                 normalize(
                    [
                       type.name + '.' + key,
                       member.intermediary
                          ? (type.intermediary ?? type.name) + '.' + member.intermediary
                          : '',
                       member.descriptor,
                       member.signature,
                       ...(member.parameters ?? []),
                    ].join(' ')
                 )
               : classText;
            if (!words.every((word) => text.includes(word))) continue;
            if (key && words.includes(normalize(key))) {
               exact.push(hit);
               continue;
            }
         }
         matches.push(hit);
      }
   }
   return page(exact.concat(matches), request, (hit) => describe(catalog, hit, request));
}
