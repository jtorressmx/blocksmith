import { UserError } from '../core/limits.ts';

const crc = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
   let value = i;
   for (let j = 0; j < 8; j++) value = (value >>> 1) ^ (value & 1 ? 0x82f63b78 : 0);
   crc[i] = value;
}

/** Compute LevelDB's masked CRC32C for a log fragment or table block.
 * @param bytes Payload including its record or compression type.
 * @returns Unsigned checksum.
 */
function checksum(bytes: Buffer) {
   let sum = -1;
   for (const byte of bytes) sum = crc[(sum ^ byte) & 255] ^ (sum >>> 8);
   sum = ~sum;
   return (((sum >>> 15) | (sum << 17)) + 0xa282ead8) >>> 0;
}

/** Prefix one key or value with a LevelDB unsigned length.
 * @param bytes Raw user bytes.
 * @returns Varint length followed by the original bytes.
 */
function field(bytes: Buffer) {
   const prefix = [];
   let size = bytes.length;
   while (size >= 128) {
      prefix.push(128 | (size & 127));
      size >>>= 7;
   }
   return Buffer.concat([Buffer.from([...prefix, size]), bytes]);
}

/** Write one logical log record split at LevelDB's 32 KiB page boundaries.
 * @param record Manifest edit or atomic write batch.
 * @returns Checksummed physical records suitable for recovery by Bedrock.
 */
function journal(record: Buffer) {
   const parts: Buffer[] = [];
   const capacity = 32768 - 7;
   for (let i = 0; i < record.length; i += capacity) {
      const end = Math.min(record.length, i + capacity);
      const fragment = Buffer.allocUnsafe(7 + end - i);
      fragment.writeUInt16LE(end - i, 4);
      fragment[6] = i === 0 ? (end === record.length ? 1 : 2) : end === record.length ? 4 : 3;
      record.copy(fragment, 7, i, end);
      fragment.writeUInt32LE(checksum(fragment.subarray(6)));
      parts.push(fragment);
   }
   return Buffer.concat(parts);
}

/** Assemble a new database in memory. No inputs.
 * @returns A record writer and a finalizer for an isolated, recoverable LevelDB.
 */
export function databaseFiles() {
   const header = Buffer.alloc(12);
   header.writeBigUInt64LE(1n);
   const parts = [header];
   let length = header.length;
   /** Add a unique binary record in insertion order.
    * @param key Raw user key.
    * @param value Uncompressed record payload.
    * @returns Nothing. Rejects saves exceeding the bounded journal reader.
    */
   function put(key: Buffer, value: Buffer) {
      const entry = Buffer.concat([Buffer.from([1]), field(key), field(value)]);
      length += entry.length;
      if (length > 63 * 1024 * 1024)
         throw new UserError('El mundo de Bedrock supera el límite de 63 MiB de datos de chunks.');
      parts.push(entry);
   }
   /** Encode one atomic write batch with no pre-existing tables. No inputs.
    * @returns Archive paths relative to the root of the mcworld.
    */
   function finish() {
      header.writeUInt32LE(parts.length - 1, 8);
      const edit = Buffer.concat([
         Buffer.from([1]),
         field(Buffer.from('leveldb.BytewiseComparator')),
         Buffer.from([2, 2, 3, 3, 4, 0]),
      ]);
      return {
         'db/CURRENT': Buffer.from('MANIFEST-000001\n'),
         'db/MANIFEST-000001': journal(edit),
         'db/000002.log': journal(Buffer.concat(parts)),
      };
   }
   return { put, finish };
}
