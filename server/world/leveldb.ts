import { type FileHandle, lstat, open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { inflateRawSync, inflateSync } from 'node:zlib';

const limit = 64 * 1024 * 1024;
const crc = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
   let value = i;
   for (let j = 0; j < 8; j++) value = (value >>> 1) ^ (value & 1 ? 0x82f63b78 : 0);
   crc[i] = value;
}

/** Check the masked CRC32C stored with a LevelDB block or log fragment.
 * @param bytes Payload including its record or compression type.
 * @param expected Little-endian checksum from disk.
 * @returns Nothing. Rejects truncated or damaged records.
 */
function verify(bytes: Buffer, expected: number) {
   let sum = -1;
   for (const byte of bytes) sum = crc[(sum ^ byte) & 255] ^ (sum >>> 8);
   sum = ~sum;
   if ((((sum >>> 15) | (sum << 17)) + 0xa282ead8) >>> 0 !== expected) throw new RangeError();
}

/** Decode bounded LevelDB byte strings and variable-length unsigned integers. */
class Cursor {
   offset = 0;
   bytes: Buffer;

   /** Start at the first byte of a record.
    * @param bytes Uncompressed record.
    * @returns A new cursor.
    */
   constructor(bytes: Buffer) {
      this.bytes = bytes;
   }

   /** Read one non-negative safe integer. No inputs.
    * @returns Decoded value, rejecting overflows and incomplete encodings.
    */
   number() {
      let value = 0;
      for (let shift = 0; shift < 53; shift += 7) {
         const b = this.bytes.readUInt8(this.offset++);
         value += (b & 127) * 2 ** shift;
         if (b < 128 && Number.isSafeInteger(value)) return value;
      }
      throw new RangeError();
   }

   /** Consume an exact slice within this record.
    * @param size Byte count or a prefixed length when omitted.
    * @returns A borrowed buffer.
    */
   take(size = this.number()) {
      const start = this.offset;
      this.offset += size;
      if (this.offset > this.bytes.length) throw new RangeError();
      return this.bytes.subarray(start, this.offset);
   }
}

/** Assemble complete write batches or manifest edits from 32 KiB log pages.
 * @param bytes One manifest or write-ahead log.
 * @returns Ordered logical records, rejecting partial writes.
 */
function* records(bytes: Buffer) {
   let parts: Buffer[] = [];
   for (let pos = 0; pos < bytes.length;) {
      const left = 32768 - (pos % 32768);
      if (left < 7) {
         pos += left;
         continue;
      }
      const length = bytes.readUInt16LE(pos + 4);
      const type = bytes.readUInt8(pos + 6);
      const end = pos + 7 + length;
      if (!type && !length && !bytes.readUInt32LE(pos)) {
         pos += left;
         continue;
      }
      if (
         length + 7 > left ||
         end > bytes.length ||
         type < 1 ||
         type > 4 ||
         type <= 2 !== !parts.length
      )
         throw new RangeError();
      verify(bytes.subarray(pos + 6, end), bytes.readUInt32LE(pos));
      parts.push(bytes.subarray(pos + 7, end));
      if (type === 1 || type === 4) {
         yield parts.length === 1 ? parts[0] : Buffer.concat(parts);
         parts = [];
      }
      pos = end;
   }
   if (parts.length) throw new RangeError();
}

/** Recover active table ranges and log numbers without acquiring a database lock.
 * @param bytes Current manifest.
 * @returns Live files only, excluding obsolete tables from earlier compactions.
 */
function manifest(bytes: Buffer) {
   const tables = new Map<number, { size: number; min: Buffer; max: Buffer }>();
   let log = 0,
      previous = 0;
   for (const raw of records(bytes)) {
      const input = new Cursor(raw);
      while (input.offset < raw.length) {
         switch (input.number()) {
            case 1:
               if (input.take().toString() !== 'leveldb.BytewiseComparator') throw new RangeError();
               break;
            case 2:
               log = input.number();
               break;
            case 3:
            case 4:
               input.number();
               break;
            case 5:
               input.number();
               input.take();
               break;
            case 6:
               input.number();
               tables.delete(input.number());
               break;
            case 7: {
               input.number();
               const id = input.number(),
                  size = input.number();
               const min = input.take().subarray(0, -8),
                  max = input.take().subarray(0, -8);
               tables.set(id, { size, min, max });
               break;
            }
            case 9:
               previous = input.number();
               break;
            default:
               throw new RangeError();
         }
      }
   }
   return { tables, log, previous };
}

/** Read an exact bounded range from a regular database file.
 * @param file Read-only file handle.
 * @param offset Absolute byte offset.
 * @param length Byte count.
 * @returns An owned buffer, rejecting short reads.
 */
async function range(file: FileHandle, offset: number, length: number) {
   if (length > limit || length < 0 || offset < 0) throw new RangeError();
   const data = Buffer.allocUnsafe(length);
   let read = 0;
   while (read < length) {
      const result = await file.read(data, read, length - read, offset + read);
      if (!result.bytesRead) throw new RangeError();
      read += result.bytesRead;
   }
   return data;
}

/** Decode the index or one matching data block, including Mojang's two deflate variants.
 * @param file Read-only table.
 * @param handle Offset and length encoded as varints.
 * @returns A bounded, checksummed block.
 */
async function block(file: FileHandle, handle: Cursor) {
   const start = handle.number(),
      size = handle.number();
   const bytes = await range(file, start, size + 5);
   verify(bytes.subarray(0, size + 1), bytes.readUInt32LE(size + 1));
   const data = bytes.subarray(0, size);
   const options = { maxOutputLength: 8 * 1024 * 1024 };
   switch (bytes[size]) {
      case 0:
         return data;
      case 2:
         return inflateSync(data, options);
      case 4:
         return inflateRawSync(data, options);
      default:
         throw new RangeError();
   }
}

/** Restore prefix-compressed internal keys and their values before the restart array.
 * @param data Uncompressed table block.
 * @returns Entries in comparator order, including sequence numbers and deletions.
 */
function* entries(data: Buffer) {
   const end = data.length - 4 - data.readUInt32LE(data.length - 4) * 4;
   if (end < 0) throw new RangeError();
   const input = new Cursor(data.subarray(0, end));
   let key: Buffer = Buffer.alloc(0);
   while (input.offset < end) {
      const common = input.number(),
         extra = input.number(),
         size = input.number();
      if (common > key.length || common + extra > 65536 || common + extra < 8)
         throw new RangeError();
      key = Buffer.concat([key.subarray(0, common), input.take(extra)]);
      yield {
         key: key.subarray(0, -8),
         tag: key.readBigUInt64LE(key.length - 8),
         value: input.take(size),
      };
   }
}

/** Read only requested Overworld keys from a closed Bedrock save, never opening LevelDB for writing.
 * @param directory Verified db directory of a selected save.
 * @param keys Exact binary user keys in any order.
 * @param signal Optional cancellation between table reads.
 * @returns Values by hexadecimal key, with the latest log or table operation winning.
 */
export async function readKeys(directory: string, keys: Buffer[], signal?: AbortSignal) {
   const observed = new Map<string, string>();
   const results = new Map<string, Buffer>();
   const latest = new Map<string, bigint>();
   const wanted = new Set(keys.map((key) => key.toString('hex')));
   /** Remember the latest write for requested keys, including tombstones.
    * @param key User key without its sequence suffix.
    * @param tag Packed sequence and value type.
    * @param value Borrowed record data.
    * @returns Nothing.
    */
   function accept(key: Buffer, tag: bigint, value: Buffer) {
      if (key.length !== 9 && key.length !== 10) return;
      const id = key.toString('hex');
      if (!wanted.has(id) || tag <= (latest.get(id) ?? -1n)) return;
      latest.set(id, tag);
      if ((tag & 255n) === 0n) results.delete(id);
      else if ((tag & 255n) === 1n && value.length <= 2 * 1024 * 1024)
         results.set(id, Buffer.from(value));
      else throw new RangeError();
   }
   /** Check identity and modification time to reject concurrent save changes.
    * @param path Database file within the selected directory.
    * @returns Current size in bytes.
    */
   async function check(path: string) {
      const stat = await lstat(path, { bigint: true });
      const stamp = [stat.size, stat.ino, stat.mtimeNs].join('/');
      if (!stat.isFile() || (observed.has(path) && observed.get(path) !== stamp))
         throw new RangeError();
      observed.set(path, stamp);
      return Number(stat.size);
   }
   /** Read a small metadata file or active journal.
    * @param name Validated file name within the database.
    * @returns File contents for one pass.
    */
   async function metadata(name: string) {
      const path = join(directory, name);
      const size = await check(path);
      const file = await open(path, 'r');
      try {
         return await range(file, 0, size);
      } finally {
         await file.close();
      }
   }
   const current = (await metadata('CURRENT')).toString().trim();
   if (!/^MANIFEST-\d+$/.test(current)) throw new RangeError();
   const { tables, log, previous } = manifest(await metadata(current));
   const logs = (await readdir(directory)).filter(
      (name) =>
         /^\d+\.log$/.test(name) && (parseInt(name, 10) >= log || parseInt(name, 10) === previous)
   );
   for (const name of logs) {
      signal?.throwIfAborted();
      for (const raw of records(await metadata(name))) {
         const input = new Cursor(raw);
         let sequence = input.take(8).readBigUInt64LE();
         const count = input.take(4).readUInt32LE();
         for (let i = 0; i < count; i++) {
            const kind = input.number(),
               key = input.take();
            if (kind > 1) throw new RangeError();
            accept(key, sequence++ * 256n + BigInt(kind), kind ? input.take() : Buffer.alloc(0));
         }
         if (input.offset !== raw.length) throw new RangeError();
      }
   }
   const sorted = keys.slice().sort(Buffer.compare);
   for (const [id, { size, min, max }] of tables) {
      signal?.throwIfAborted();
      const requested = sorted.filter((key) => key.compare(min) >= 0 && key.compare(max) <= 0);
      if (!requested.length) continue;
      const path = join(directory, String(id).padStart(6, '0') + '.ldb');
      if ((await check(path)) !== size) throw new RangeError();
      const file = await open(path, 'r');
      try {
         const footer = new Cursor(await range(file, size - 48, 48));
         if (footer.bytes.readBigUInt64LE(40) !== 0xdb4775248b80fb57n) throw new RangeError();
         footer.number();
         footer.number();
         let first = 0;
         for (const boundary of entries(await block(file, footer))) {
            if (first === requested.length) break;
            if (requested[first].compare(boundary.key) > 0) continue;
            for (const { key, tag, value } of entries(
               await block(file, new Cursor(boundary.value))
            ))
               accept(key, tag, value);
            while (first < requested.length && requested[first].compare(boundary.key) < 0) first++;
         }
      } finally {
         await file.close();
      }
   }
   for (const path of observed.keys()) await check(path);
   return results;
}
