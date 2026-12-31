import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import ts from 'typescript';
import { z } from 'zod';

import type { BedrockRelease } from '../../../../../shared/mod-releases.ts';
import type { Resource } from '../schema.ts';
import type { Entry } from './schema.ts';

/** Collect the pinned npm modules without evaluating any of their JavaScript.
 * @param release Selected stable modules, including the vanilla identifier tables.
 * @returns Public signatures, inherited type edges and exact enum values.
 */
export function declarations(release: BedrockRelease) {
   const api: Entry[] = [],
      resources: Resource[] = [];
   const symbols = new Map<string, number>();
   const printer = ts.createPrinter({ removeComments: true });
   for (const [module, version] of Object.entries(release.modules)) {
      const dir = join('node_modules', module);
      z.object({
         name: z.literal(module),
         version: z.literal(version),
         license: z.literal('MIT'),
      }).parse(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')));
      const vanilla = module === '@minecraft/vanilla-data';
      const root = vanilla ? join(dir, 'lib') : dir;
      for (const name of readdirSync(root)
         .filter((n) => n.endsWith('.d.ts'))
         .sort()) {
         const file = ts.createSourceFile(
            name,
            readFileSync(join(root, name), 'utf8'),
            ts.ScriptTarget.Latest,
            true
         );
         /** Record one public declaration without copying documentation or implementation code.
          * @param node Exact declaration from the TypeScript syntax tree.
          * @param kind Searchable declaration category.
          * @param id Published spelling.
          * @param owner Optional containing type.
          * @param bases Direct base types or implemented contracts.
          * @param signature Override for type headers and implicit constructors.
          * @returns Nothing.
          */
         function add(
            node: ts.Node,
            kind: Entry['kind'],
            id: string,
            owner?: string,
            bases?: string[],
            signature?: string
         ) {
            const key = module + '#' + (owner ? owner + '.' : '') + id;
            const n = (symbols.get(key) ?? 0) + 1;
            symbols.set(key, n);
            const doc = node.getFullText().slice(0, node.getLeadingTriviaWidth());
            const restrictions = ['throws'].filter((w) => doc.includes(w));
            api.push({
               module,
               kind,
               name: id,
               owner,
               bases,
               signature:
                  signature ?? printer.printNode(ts.EmitHint.Unspecified, node, file).trim(),
               symbol: n === 1 ? key : key + '@' + n,
               deprecated: doc.includes('@deprecated') || undefined,
               restrictions: restrictions.length ? restrictions : undefined,
            });
         }
         for (const node of file.statements) {
            if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) continue;
            if (ts.isVariableStatement(node)) {
               for (const d of node.declarationList.declarations)
                  add(d, 'constant', d.name.getText());
               continue;
            }
            if (ts.isTypeAliasDeclaration(node)) {
               if (ts.isTypeLiteralNode(node.type) && node.type.members.length > 35) {
                  add(
                     node,
                     'type',
                     node.name.text,
                     undefined,
                     undefined,
                     'type ' + node.name.text + ' (' + node.type.members.length + ' fields)'
                  );
                  for (const m of node.type.members)
                     add(
                        m,
                        'field',
                        m.name?.getText().replace(/^['"]|['"]$/g, '') ?? '[index]',
                        node.name.text
                     );
               } else add(node, 'type', node.name.text);
               continue;
            }
            if (ts.isFunctionDeclaration(node) && node.name) {
               add(node, 'function', node.name.text);
               continue;
            }
            if (
               !ts.isInterfaceDeclaration(node) &&
               !ts.isClassDeclaration(node) &&
               !ts.isEnumDeclaration(node)
            )
               throw Error('Unsupported declaration in ' + name);
            const owner = node.name?.text;
            if (!owner) throw Error('Missing owner in ' + name);
            const header = node.getText().split('{')[0].trim();
            if (ts.isEnumDeclaration(node)) {
               add(node, 'enum', owner, undefined, undefined, header);
               for (const m of node.members) {
                  const key = ts.isStringLiteral(m.name) ? m.name.text : m.name.getText();
                  add(m, 'constant', key, owner);
                  if (vanilla && m.initializer && ts.isStringLiteral(m.initializer)) {
                     const registry = name
                        .slice(7, -5)
                        .replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())
                        .replace(/^entity$/, 'entity_type');
                     resources.push({
                        registry,
                        id: m.initializer.text,
                        name: key,
                        source: module,
                     });
                  }
               }
               continue;
            }
            const bases = node.heritageClauses?.flatMap((h) =>
               h.types.map((t) => t.expression.getText())
            );
            const cls = ts.isClassDeclaration(node);
            add(node, cls ? 'class' : 'interface', owner, undefined, bases, header);
            if (
               cls &&
               !node.members.some(ts.isConstructorDeclaration) &&
               !node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AbstractKeyword)
            )
               add(node, 'constructor', 'constructor', owner, undefined, 'constructor()');
            for (const m of node.members) {
               if (
                  ts.canHaveModifiers(m) &&
                  ts
                     .getModifiers(m)
                     ?.some(
                        (t) =>
                           t.kind === ts.SyntaxKind.PrivateKeyword ||
                           t.kind === ts.SyntaxKind.ProtectedKeyword
                     )
               )
                  continue;
               if (ts.isConstructorDeclaration(m)) {
                  add(m, 'constructor', 'constructor', owner);
                  continue;
               }
               const label =
                  m.name && ts.isStringLiteral(m.name)
                     ? m.name.text
                     : (m.name?.getText() ?? '[index]');
               const method = ts.isMethodSignature(m) || ts.isMethodDeclaration(m);
               const event = /EventSignal\b/.test(m.getText()) && !method;
               add(m, method ? 'method' : event ? 'event' : 'field', label, owner);
            }
         }
      }
   }
   return { api, resources };
}
