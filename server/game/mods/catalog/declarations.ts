import { readFileSync } from 'node:fs';

import { type Declaration, type Member, remap } from './schema.ts';
import { injections, scan, tiny, wideners } from './sources.ts';

/** Read Tiny v2 namespaces and Yarn documentation for the exact release. No inputs.
 * @returns Class names, propagated member names and comments keyed by the intermediary symbol.
 */
function mappings() {
   const named = new Map<string, string>();
   const intermediary = new Map<string, string>();
   const official = new Map<string, string>();
   const members = new Map<string, string>();
   const docs = new Map<string, string>();
   const lines = readFileSync(tiny, 'utf8').split(/\r?\n/);
   for (const line of lines) {
      if (!line.startsWith('c\t')) continue;
      const [, obfuscated, id, name] = line.split('\t');
      named.set(id, name);
      intermediary.set(name, id);
      official.set(obfuscated, id);
   }
   let owner = '',
      symbol = '';
   for (const line of lines) {
      const fields = line.split('\t');
      if (fields[0] === 'c') owner = fields[2];
      if (fields[1] === 'c') docs.set(owner, fields[2]);
      if (fields[1] === 'm' || fields[1] === 'f') {
         const [, , descriptor, , id, name] = fields;
         if (/^(method|field|comp)_\d+$/.test(id)) members.set(id, name);
         symbol = owner + ' ' + id + ' ' + remap(descriptor, official);
      }
      if (fields[2] === 'c' && fields[0] === '' && fields[1] === '') docs.set(symbol, fields[3]);
   }
   return { named, intermediary, members, docs };
}

/** Apply only access rules that Loom exposes to downstream mods.
 * @param item Class or member to enrich.
 * @param key Intermediary owner with optional member name and descriptor.
 * @param docs Yarn comments keyed by the same ID.
 * @returns Nothing. Consumes matched access changes for completeness checking.
 */
function enrich(item: Declaration | Member, key: string, docs: Map<string, string>) {
   item.documentation = docs.get(key)?.replaceAll('\\n', '\n');
   const changes = wideners.get(key);
   if (!changes) return;
   const extend = changes.has('extendable');
   const accessible = changes.has('accessible');
   if (changes.size !== Number(extend) + Number(accessible)) throw new Error(key);
   item.widened = extend ? (accessible ? 'both' : 'extendable') : 'accessible';
   const visibility = accessible || item.access & 1 || 'members' in item ? 1 : 4;
   item.access = (item.access & ~7) | visibility;
   if (extend) item.access &= ~16;
   wideners.delete(key);
}

/** Match every Minecraft declaration against its binary counterpart and translate API signatures. No inputs.
 * @returns All class declarations, including restricted members for access diagnostics.
 */
export function declarations() {
   const { named, intermediary, members, docs } = mappings();
   const binary = new Map<string, Declaration>();
   const result = new Map<string, Declaration>();
   for (const type of scan()) {
      if (type.name === 'module-info') continue;
      if (type.module === 'intermediary') {
         binary.set(type.name, type);
         continue;
      }
      if (result.has(type.name)) throw new Error('Duplicate class ' + type.name);
      if (type.module === 'minecraft') {
         const id = intermediary.get(type.name) ?? type.name;
         const original = binary.get(id);
         if (!original || original.members.length !== type.members.length)
            throw new Error('Missing class ' + id);
         type.intermediary = id;
         enrich(type, id, docs);
         type.injected = injections.get(id);
         injections.delete(id);
         for (const [index, member] of type.members.entries()) {
            const raw = original.members[index];
            if (remap(raw.descriptor, named) !== member.descriptor || raw.access !== member.access)
               throw new Error('Unmatched ' + id + ' ' + raw.name + ' ' + member.name);
            member.intermediary = raw.name;
            enrich(member, id + ' ' + raw.name + ' ' + raw.descriptor, docs);
         }
         binary.delete(id);
      } else {
         if (type.parent) type.parent = named.get(type.parent) ?? type.parent;
         type.interfaces = type.interfaces.map((name) => named.get(name) ?? name);
         if (type.signature) type.signature = remap(type.signature, named);
         for (const member of type.members) {
            member.descriptor = remap(member.descriptor, named);
            if (member.signature) member.signature = remap(member.signature, named);
            member.exceptions = member.exceptions?.map((name) => named.get(name) ?? name);
            if (members.has(member.name)) {
               member.intermediary = member.name;
               member.name = members.get(member.name) ?? member.name;
            }
         }
      }
      type.members = type.members.filter((member) => member.name !== '<clinit>');
      if (
         new Set(type.members.map((m) => m.name + ' ' + m.descriptor)).size !== type.members.length
      )
         throw new Error('Duplicate member in ' + type.name);
      result.set(type.name, type);
   }
   if (binary.size || injections.size || wideners.size)
      throw new Error(
         'Unmatched classes or extensions: ' +
            [...binary.keys(), ...injections.keys(), ...wideners.keys()].slice(0, 5)
      );
   return [...result.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}
