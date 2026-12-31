import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

import { format, resolveConfig } from 'prettier';

import { fabric1211 } from '../../../../shared/mod-rules.ts';
import { declarations } from './declarations.ts';
import { resources } from './resources.ts';
import { inventory } from './schema.ts';
import { artifacts, inputs, yarn } from './sources.ts';

const data = inventory.parse({ artifacts, classes: declarations(), resources: resources() });
const coverage = artifacts.map(({ id, version, origin }) => {
   const classes = data.classes.filter((c) => c.module === id);
   const all = classes.flatMap((type) => type.members);
   const members = all.filter((m) => m.access & 5);
   const methods = members.filter((m) => m.descriptor.startsWith('('));
   const constructors = methods.filter((m) => m.name === '<init>').length;
   return {
      id,
      version,
      origin,
      classes: classes.length,
      methods: methods.length - constructors,
      constructors,
      fields: members.length - methods.length,
      restricted: all.length - members.length,
      widened: members.filter((m) => m.widened).length,
   };
});
const archive = brotliCompressSync(Buffer.from(JSON.stringify(data)), {
   params: { [constants.BROTLI_PARAM_QUALITY]: 7 },
});
const manifest = {
   target: fabric1211.id,
   java: fabric1211.java,
   loader: fabric1211.loader,
   fabricApi: fabric1211.fabricApi + '+' + fabric1211.version,
   yarn,
   sha256: createHash('sha256').update(archive).digest('hex'),
   resources: data.resources.length,
   coverage,
   inputs,
};
const path = join(import.meta.dirname, 'fabric-1.21.1.json');
const json = await format(JSON.stringify(manifest), {
   ...(await resolveConfig(path)),
   filepath: path,
});
writeFileSync(join(import.meta.dirname, 'fabric-1.21.1.br'), archive);
writeFileSync(path, json);
process.stdout.write(
   data.classes.length +
      ' classes, ' +
      data.resources.length +
      ' resources, ' +
      archive.length +
      ' bytes\n'
);
