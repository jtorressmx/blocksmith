import { gunzipSync } from 'node:zlib';

import { UserError } from './limits.ts';

/** A bounded cursor over the decompressed NBT stream. */
class Reader {
   offset = 0;
   budget = 250_000;
   bytes: Buffer;

   /**
    * Start at the root tag.
    * @param bytes Complete uncompressed document.
    * @returns A fresh reader.
    */
   constructor(bytes: Buffer) {
      this.bytes = bytes;
   }

   /**
    * Reserve a bounded slice in the input.
    * @param length Number of bytes to consume.
    * @returns The slice's starting offset.
    */
   take(length: number): number {
      const start = this.offset;
      this.offset += length;
      if (length < 0 || this.offset > this.bytes.length) throw new RangeError();
      return start;
   }

   /**
    * Read one string. Structural keys and Minecraft registry names are ASCII.
    * No inputs.
    * @returns UTF-8 text, with unsupported modified code units replaced.
    */
   text(): string {
      const length = this.bytes.readUInt16BE(this.take(2));
      const start = this.take(length);
      return this.bytes.toString('utf8', start, this.offset);
   }

   /**
    * Consume one tag with explicit nesting and allocation limits.
    * @param tag Numeric Java NBT tag.
    * @param depth Number of enclosing lists and compounds.
    * @returns An untrusted value for schema validation. Long arrays remain byte slices.
    */
   payload(tag: number, depth: number): unknown {
      if (depth > 32 || --this.budget < 0) throw new RangeError();
      switch (tag) {
         case 1:
            return this.bytes.readInt8(this.take(1));
         case 2:
            return this.bytes.readInt16BE(this.take(2));
         case 3:
            return this.bytes.readInt32BE(this.take(4));
         case 4:
            return this.bytes.readBigInt64BE(this.take(8));
         case 5:
            return this.bytes.readFloatBE(this.take(4));
         case 6:
            return this.bytes.readDoubleBE(this.take(8));
         case 8:
            return this.text();
         case 9: {
            const child = this.bytes.readUInt8(this.take(1));
            const count = this.bytes.readInt32BE(this.take(4));
            if (count < 0 || count > this.budget) throw new RangeError();
            const list: unknown[] = [];
            for (let i = 0; i < count; i++) list.push(this.payload(child, depth + 1));
            return list;
         }
         case 10: {
            const fields: Record<string, unknown> = Object.create(null);
            for (;;) {
               const child = this.bytes.readUInt8(this.take(1));
               if (child === 0) return fields;
               const key = this.text();
               if (Object.hasOwn(fields, key)) throw new RangeError();
               fields[key] = this.payload(child, depth + 1);
            }
         }
         case 7:
         case 11:
         case 12: {
            const width = tag === 7 ? 1 : tag === 11 ? 4 : 8;
            const count = this.bytes.readInt32BE(this.take(4));
            const start = this.take(width * count);
            return tag === 12 ? this.bytes.subarray(start, this.offset) : null;
         }
         default:
            throw new RangeError();
      }
   }
}

/**
 * Open a size-limited gzip document and consume exactly one root compound.
 * @param bytes Uploaded schematic compressed to at most 16 MiB.
 * @returns Decoded tags for format-specific validation.
 */
export function readNbt(bytes: Buffer): unknown {
   if (bytes.length > 16 * 1024 * 1024) throw new UserError('El archivo supera los 16 MiB.');
   try {
      const reader = new Reader(gunzipSync(bytes, { maxOutputLength: 64 * 1024 * 1024 }));
      if (reader.bytes.readUInt8(reader.take(1)) !== 10) throw new RangeError();
      reader.text();
      const root = reader.payload(10, 0);
      if (reader.offset !== reader.bytes.length) throw new RangeError();
      return root;
   } catch {
      throw new UserError(
         'No se pudo leer el archivo. Comprueba que sea un .litematic válido de hasta 64 MiB descomprimidos.'
      );
   }
}
