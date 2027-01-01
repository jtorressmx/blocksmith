import { gunzipSync, inflateSync } from 'node:zlib';

import { maxStructureBytes } from '../../../shared/versions.ts';
import { record } from '../../game/resources/json.ts';
import { UserError } from '../limits.ts';

/** A bounded cursor over the decompressed NBT stream. */
class Reader {
   offset = 0;
   budget = 250_000;
   bytes: Buffer;
   view: DataView;
   little: boolean;
   keepBytes = false;

   /**
    * Start at the root tag.
    * @param bytes Complete uncompressed document.
    * @param little Read Bedrock's little-endian numbers and compact integer lists.
    * @returns A fresh reader.
    */
   constructor(bytes: Buffer, little = false) {
      this.bytes = bytes;
      this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      this.little = little;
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
    * Read one string with the document's byte order. Registry names are ASCII.
    * No inputs.
    * @returns UTF-8 text, with unsupported modified code units replaced.
    */
   text(): string {
      const length = this.view.getUint16(this.take(2), this.little);
      const start = this.take(length);
      return this.bytes.toString('utf8', start, this.offset);
   }

   /** Read Bedrock index arrays in bulk without allocating one object per cell.
    * @param count Declared number of four-byte integers.
    * @returns A validated, native-order copy.
    */
   integers(count: number) {
      const start = this.take(count * 4);
      const data = new Int32Array(count);
      for (let i = 0; i < count; i++) data[i] = this.view.getInt32(start + i * 4, this.little);
      return data;
   }

   /**
    * Consume one tag with explicit nesting and allocation limits.
    * @param tag Numeric NBT tag.
    * @param depth Number of enclosing lists and compounds.
    * @returns An untrusted value for schema validation. Long arrays remain byte slices.
    */
   payload(tag: number, depth: number): unknown {
      if (depth > 32 || --this.budget < 0) throw new RangeError();
      switch (tag) {
         case 1:
            return this.bytes.readInt8(this.take(1));
         case 2:
            return this.view.getInt16(this.take(2), this.little);
         case 3:
            return this.view.getInt32(this.take(4), this.little);
         case 4:
            return this.view.getBigInt64(this.take(8), this.little);
         case 5:
            return this.view.getFloat32(this.take(4), this.little);
         case 6:
            return this.view.getFloat64(this.take(8), this.little);
         case 8:
            return this.text();
         case 9: {
            const child = this.bytes.readUInt8(this.take(1));
            const count = this.view.getInt32(this.take(4), this.little);
            if (this.little && child === 3) return this.integers(count);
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
            const count = this.view.getInt32(this.take(4), this.little);
            if (tag === 11 && (this.little || count === 3)) return this.integers(count);
            const start = this.take(width * count);
            return tag === 12 || (tag === 7 && (this.little || this.keepBytes))
               ? this.bytes.subarray(start, this.offset)
               : null;
         }
         default:
            throw new RangeError();
      }
   }

   /** Consume a root compound and optionally leave following records unread.
    * @param more Allow sibling compounds in Bedrock's subchunk palette.
    * @returns Decoded tags for edition-specific validation.
    */
   root(more = false): unknown {
      if (this.bytes.readUInt8(this.take(1)) !== 10) throw new RangeError();
      this.text();
      const root = this.payload(10, 0);
      if (!more && this.offset !== this.bytes.length) throw new RangeError();
      return root;
   }
}

/** Decode a decompressed Anvil record without permitting oversized or trailing data.
 * @param bytes A single Java NBT chunk payload.
 * @param keepBytes Retain byte arrays for explicit light probes.
 * @returns Untrusted tags for the Overworld reader.
 */
export function readRegionNbt(bytes: Buffer, keepBytes = false): unknown {
   if (bytes.length > 16 * 1024 * 1024) throw new RangeError();
   const reader = new Reader(bytes);
   reader.keepBytes = keepBytes;
   return reader.root();
}

/** Decode a consecutive Bedrock palette without copying the subchunk.
 * @param bytes Little-endian record starting at the first NBT compound.
 * @param count Number of palette entries declared by the storage layer.
 * @returns Untrusted compounds and bytes consumed.
 */
export function readBedrockPalette(bytes: Buffer, count: number) {
   if (!Number.isInteger(count) || count < 1 || count > 4096) throw new RangeError();
   const reader = new Reader(bytes, true);
   const blocks = Array.from({ length: count }, () => reader.root(true));
   return { blocks, length: reader.offset };
}

/** Decode uncompressed Bedrock NBT and version 2's nested zlib structure payload.
 * @param bytes Complete .mcstructure upload.
 * @returns Untrusted document for format validation, bounded before and after inflation.
 */
export function readStructure(bytes: Buffer): unknown {
   if (bytes.length > maxStructureBytes) throw new UserError('El archivo supera los 64 MiB.');
   try {
      const root = new Reader(bytes, true).root();
      if (record(root) && root.compression === 1 && Buffer.isBuffer(root.structure)) {
         const data = inflateSync(root.structure, { maxOutputLength: maxStructureBytes });
         root.structure = new Reader(data, true).root();
      }
      return root;
   } catch {
      throw new UserError(
         'Comprueba que el archivo .mcstructure sea válido y no supere los 64 MiB descomprimidos.'
      );
   }
}

/**
 * Open a size-limited Java gzip document and consume exactly one root compound.
 * @param bytes Uploaded schematic compressed to at most 16 MiB.
 * @returns Decoded tags for format-specific validation.
 */
export function readNbt(bytes: Buffer): unknown {
   if (bytes.length > 16 * 1024 * 1024) throw new UserError('El archivo supera los 16 MiB.');
   try {
      return new Reader(gunzipSync(bytes, { maxOutputLength: 64 * 1024 * 1024 })).root();
   } catch {
      throw new UserError(
         'No se pudo leer el archivo. Comprueba que sea un .litematic válido de hasta 64 MiB descomprimidos.'
      );
   }
}
