import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

import { strFromU8, unzipSync } from 'fflate';
import { format, resolveConfig } from 'prettier';
import { z } from 'zod';

import { declarations } from './declarations.ts';
import { resources } from './resources.ts';
import { catalogManifest, inventory } from './schema.ts';
import { artifacts, inputs, minecraft, pin, release } from './sources.ts';

const files = unzipSync(readFileSync(minecraft), {
   filter: (entry) => entry.name === 'version.json',
});
const {
   pack_version: pack,
   world_version: world,
   protocol_version: protocol,
} = z
   .object({
      id: z.literal(release.version),
      java_version: z.literal(release.java),
      world_version: z.int(),
      protocol_version: z.int(),
      pack_version: z.union([
         z.object({ resource: z.int(), data: z.int() }),
         z.object({
            resource_major: z.int(),
            resource_minor: z.int(),
            data_major: z.int(),
            data_minor: z.int(),
         }),
      ]),
   })
   .parse(JSON.parse(strFromU8(files['version.json'])));
const formats = {
   world,
   protocol,
   ...('data' in pack
      ? { dataPack: pack.data, resourcePack: pack.resource }
      : {
           dataPack: pack.data_major,
           dataPackMinor: pack.data_minor,
           resourcePack: pack.resource_major,
           resourcePackMinor: pack.resource_minor,
        }),
};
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
   target: release.id,
   java: release.java,
   loader: release.loader,
   fabricApi: release.fabricApi + '+' + release.version,
   yarn: release.yarn,
   formats,
   assetIndex: pin.assetIndex,
   development: Object.keys(pin.development),
   sha256: createHash('sha256').update(archive).digest('hex'),
   resources: data.resources.length,
   coverage,
   inputs,
};
catalogManifest.parse(manifest);
const base = join(import.meta.dirname, release.id.replace(':', '-'));
const path = base + '.json';
const json = await format(JSON.stringify(manifest), {
   ...(await resolveConfig(path)),
   filepath: path,
});
writeFileSync(base + '.br', archive);
writeFileSync(path, json);
process.stdout.write(
   data.classes.length +
      ' classes, ' +
      data.resources.length +
      ' resources, ' +
      archive.length +
      ' bytes\n'
);
