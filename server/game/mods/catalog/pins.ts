import type { FabricTarget } from '../../../../shared/mod-releases.ts';

type Inputs = {
   server: string;
   mappings: string;
   api: string;
   loader: string;
   assetIndex: number;
   spanish: string;
   development: Record<string, string>;
   injectionOwners: Record<string, string>;
   mojang: Record<string, string>;
   mixin: string;
};
const loader = '73eed8c34bbad0320a2a3cba5346351e822f74f82b3f3c060574068474132958';
const mixin = '0.17.3+mixin.0.8.7';
export const pins: Record<FabricTarget, Inputs> = {
   'fabric:1.21.1': {
      server: 'e3bc55693e93cda0188f2e60aea28113fc647c5e85a15fa3d1b347349231b4bb',
      mappings: 'abf653bbc2cf9b6424f7f474e72cd78f210871990f47d76a07380393971aa8cc',
      api: 'adaa7d67d7b5a9dd2d19f3e2139bf3e63480e09c005c77ada014067443741863',
      loader,
      mixin,
      injectionOwners: {},
      assetIndex: 17,
      spanish: '39447210560c56d6f2aea728bcf6fe94e7da7b9a',
      development: { 'fabric-gametest-api-v1': '2.0.5+6fc22b9919' },
      mojang: {
         authlib: '6.0.54',
         blocklist: '1.0.10',
         brigadier: '1.3.10',
         datafixerupper: '8.0.16',
         logging: '1.2.7',
         patchy: '2.2.10',
         text2speech: '1.17.9',
      },
   },
   'fabric:1.21.11': {
      server: 'f83b8e093865806f931c7e34aae41b177d4c076335263dd124c75d6d65dd1726',
      mappings: 'd2495bcc4b96ff81d985fa403a3a65a2891d4df31ad71f36a19338aa66daa89a',
      api: '63bcf20cf433fd6eade427be0303827b0b84c2bc48669a40037276c5e339c6be',
      loader,
      mixin,
      injectionOwners: {
         'net/minecraft/server/packs/resources/Resource': 'net/minecraft/class_3298',
      },
      assetIndex: 29,
      spanish: '6c349a6ca6db732c04f82a3ceddf9e270e1adfe1',
      development: {
         'fabric-gametest-api-v1': '3.1.28+4fc5413f3e',
         'fabric-client-gametest-api-v1': '4.3.5+bfe9fcf43e',
      },
      mojang: {
         authlib: '7.0.61',
         blocklist: '1.0.10',
         brigadier: '1.3.10',
         datafixerupper: '9.0.19',
         jtracy: '1.0.37',
         logging: '1.6.11',
         patchy: '2.2.10',
         text2speech: '1.18.11',
      },
   },
};
