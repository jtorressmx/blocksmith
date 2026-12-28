interface Compound {
   [key: string]:
      | string
      | number
      | bigint
      | BigUint64Array
      | Float32Array
      | Float64Array
      | Compound
      | Compound[];
}

/**
 * Encode Java's modified UTF-8, including NUL and surrogate code units.
 * @param text Tag name or value subject to the 65535-byte NBT limit.
 * @returns A length-prefixed payload.
 */
function utf(text: string): Buffer {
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
 * Encode a signed integer in network byte order.
 * @param value A 32-bit count or tag.
 * @returns A four-byte payload.
 */
function int(value: number): Buffer {
   const bytes = Buffer.allocUnsafe(4);
   bytes.writeInt32BE(value);
   return bytes;
}

/**
 * Append one compound to the output stream.
 * @param parts Destination chunks, shared across nested compounds.
 * @param fields Named tags. Arrays contain unnamed compounds.
 * @returns Nothing.
 */
function encode(parts: Buffer[], fields: Compound): void {
   for (const [key, value] of Object.entries(fields)) {
      const name = utf(key);
      if (typeof value === 'string') {
         parts.push(Buffer.from([8]), name, utf(value));
      } else if (typeof value === 'number') {
         parts.push(Buffer.from([3]), name, int(value));
      } else if (typeof value === 'bigint') {
         const bytes = Buffer.allocUnsafe(8);
         bytes.writeBigInt64BE(value);
         parts.push(Buffer.from([4]), name, bytes);
      } else if (value instanceof BigUint64Array) {
         const bytes = Buffer.allocUnsafe(value.byteLength);
         for (let i = 0; i < value.length; i++) {
            bytes.writeBigUInt64BE(value[i], i * 8);
         }
         parts.push(Buffer.from([12]), name, int(value.length), bytes);
      } else if (value instanceof Float32Array || value instanceof Float64Array) {
         const double = value instanceof Float64Array;
         const bytes = Buffer.allocUnsafe(value.byteLength);
         for (const [index, item] of value.entries()) {
            if (double) bytes.writeDoubleBE(item, index * 8);
            else bytes.writeFloatBE(item, index * 4);
         }
         parts.push(
            Buffer.from([9]),
            name,
            Buffer.from([double ? 6 : 5]),
            int(value.length),
            bytes
         );
      } else if (Array.isArray(value)) {
         parts.push(Buffer.from([9]), name, Buffer.from([10]), int(value.length));
         for (const entry of value) encode(parts, entry);
      } else {
         parts.push(Buffer.from([10]), name);
         encode(parts, value);
      }
   }
   parts.push(Buffer.from([0]));
}

/**
 * Serialize a Java NBT document with an unnamed compound root.
 * @param fields Schematic tags including numeric position and rotation lists.
 * @returns Uncompressed big-endian bytes.
 */
export function nbt(fields: Compound): Buffer {
   const parts = [Buffer.from([10, 0, 0])];
   encode(parts, fields);
   return Buffer.concat(parts);
}
