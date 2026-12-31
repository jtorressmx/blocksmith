export interface Compound {
   [key: string]:
      | string
      | string[]
      | number
      | boolean
      | Int8Array
      | bigint
      | Int32Array
      | Uint32Array
      | Int32Array[]
      | BigUint64Array
      | Float32Array
      | Float64Array
      | Compound
      | Compound[];
}

/**
 * Encode a Bedrock UTF-8 string or Java's modified UTF-8 with surrogate code units.
 * @param text Tag name or value subject to the 65535-byte NBT limit.
 * @param little Use Bedrock byte order and standard UTF-8.
 * @returns A length-prefixed payload.
 */
function utf(text: string, little: boolean): Buffer {
   if (little) {
      const bytes = Buffer.allocUnsafe(2 + Buffer.byteLength(text));
      bytes.writeUInt16LE(bytes.length - 2);
      bytes.write(text, 2);
      return bytes;
   }
   const bytes = Buffer.allocUnsafe(2 + text.length * 3);
   let offset = 2;
   for (let i = 0; i < text.length; i++) {
      const unit = text.charCodeAt(i);
      if (unit > 0 && unit <= 127) {
         bytes[offset++] = unit;
      } else {
         if (unit > 2047) {
            bytes[offset++] = 224 | (unit >> 12);
            bytes[offset++] = 128 | ((unit >> 6) & 63);
         } else {
            bytes[offset++] = 192 | (unit >> 6);
         }
         bytes[offset++] = 128 | (unit & 63);
      }
   }
   bytes.writeUInt16BE(offset - 2);
   return bytes.subarray(0, offset);
}

/**
 * Encode a signed integer in the selected byte order.
 * @param value A 32-bit count or tag.
 * @param little Use Bedrock byte order.
 * @returns A four-byte payload.
 */
function int(value: number, little: boolean): Buffer {
   const bytes = Buffer.allocUnsafe(4);
   if (little) bytes.writeInt32LE(value);
   else bytes.writeInt32BE(value);
   return bytes;
}

/**
 * Encode a list of coordinates or indices without per-cell buffers.
 * @param values Signed integers.
 * @param little Use Bedrock byte order.
 * @returns List payload including element type and length.
 */
function integers(values: Int32Array, little: boolean): Buffer {
   const bytes = Buffer.allocUnsafe(5 + values.byteLength);
   const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
   bytes[0] = 3;
   view.setInt32(1, values.length, little);
   for (let i = 0; i < values.length; i++) view.setInt32(5 + 4 * i, values[i], little);
   return bytes;
}

/**
 * Append one compound to the output stream.
 * @param parts Destination chunks, shared across nested compounds.
 * @param fields Named tags. Unsigned words preserve the bits of Java int arrays, signed ones encode lists.
 * @param little Use Bedrock encoding, with booleans as bytes and nested index lists.
 * @returns Nothing.
 */
function encode(parts: Buffer[], fields: Compound, little: boolean): void {
   for (const [key, value] of Object.entries(fields)) {
      const name = utf(key, little);
      if (typeof value === 'string') {
         parts.push(Buffer.from([8]), name, utf(value, little));
      } else if (typeof value === 'boolean' || value instanceof Int8Array) {
         parts.push(
            Buffer.from([1]),
            name,
            Buffer.from([typeof value === 'boolean' ? Number(value) : value[0]])
         );
      } else if (typeof value === 'number') {
         parts.push(Buffer.from([3]), name, int(value, little));
      } else if (value instanceof Int32Array) {
         parts.push(Buffer.from([9]), name, integers(value, little));
      } else if (value instanceof Uint32Array) {
         const bytes = Buffer.allocUnsafe(value.byteLength);
         const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
         for (const [index, word] of value.entries()) view.setUint32(index * 4, word, little);
         parts.push(Buffer.from([11]), name, int(value.length, little), bytes);
      } else if (typeof value === 'bigint') {
         const bytes = Buffer.allocUnsafe(8);
         if (little) bytes.writeBigInt64LE(value);
         else bytes.writeBigInt64BE(value);
         parts.push(Buffer.from([4]), name, bytes);
      } else if (value instanceof BigUint64Array) {
         const bytes = Buffer.allocUnsafe(value.byteLength);
         for (let i = 0; i < value.length; i++) {
            if (little) bytes.writeBigUInt64LE(value[i], i * 8);
            else bytes.writeBigUInt64BE(value[i], i * 8);
         }
         parts.push(Buffer.from([12]), name, int(value.length, little), bytes);
      } else if (value instanceof Float32Array || value instanceof Float64Array) {
         const double = value instanceof Float64Array;
         const bytes = Buffer.allocUnsafe(value.byteLength);
         const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
         for (const [index, item] of value.entries())
            if (double) view.setFloat64(index * 8, item, little);
            else view.setFloat32(index * 4, item, little);
         parts.push(
            Buffer.from([9]),
            name,
            Buffer.from([double ? 6 : 5]),
            int(value.length, little),
            bytes
         );
      } else if (Array.isArray(value)) {
         const child = typeof value[0] === 'string' ? 8 : value[0] instanceof Int32Array ? 9 : 10;
         parts.push(Buffer.from([9]), name, Buffer.from([child]), int(value.length, little));
         for (const entry of value)
            if (typeof entry === 'string') parts.push(utf(entry, little));
            else if (entry instanceof Int32Array) parts.push(integers(entry, little));
            else encode(parts, entry, little);
      } else {
         parts.push(Buffer.from([10]), name);
         encode(parts, value, little);
      }
   }
   parts.push(Buffer.from([0]));
}

/**
 * Serialize a Minecraft NBT document with an unnamed compound root.
 * @param fields Schematic tags including numeric position and rotation lists.
 * @param little Encode Bedrock structures instead of Java schematics.
 * @returns Uncompressed NBT bytes.
 */
export function nbt(fields: Compound, little = false): Buffer {
   const parts = [Buffer.from([10, 0, 0])];
   encode(parts, fields, little);
   return Buffer.concat(parts);
}
