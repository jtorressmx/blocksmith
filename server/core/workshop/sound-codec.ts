import { OggVorbisDecoder } from '@wasm-audio-decoders/ogg-vorbis';
import { z } from 'zod';

import type { Recording } from '../../../shared/sound-schema.ts';
import { UserError } from '../limits.ts';

export const recipe = z.strictObject({
   shape: z.enum(['sine', 'triangle', 'noise', 'impact', 'hum']),
   durationMs: z.int().min(10).max(30000),
   frequency: z.number().min(20).max(9000),
   endFrequency: z.number().min(20).max(9000).optional(),
   attackMs: z.int().min(0).max(10000).optional(),
   releaseMs: z.int().min(1).max(30000).optional(),
   noise: z.number().min(0).max(1).optional(),
   seed: z.int().min(0).max(4294967295).optional(),
});

/** Generate one bounded, reproducible mono effect with a shaped envelope.
 * @param input Procedural sound specification.
 * @param input.shape Source waveform.
 * @param input.frequency Starting frequency in hertz.
 * @param input.endFrequency Optional sweep target.
 * @param input.durationMs Length in milliseconds.
 * @param input.attackMs Initial ramp.
 * @param input.releaseMs Closing ramp.
 * @param input.noise Mix of filtered noise.
 * @param input.seed Optional noise seed.
 * @returns Original PCM at 24 kHz.
 */
export function synth(input: z.infer<typeof recipe>): Recording {
   const rate = 24000;
   const data = new Float32Array(input.durationMs * 24);
   let seed = input.seed ?? 1,
      phase = 0,
      noise = 0;
   const amount =
      input.noise ?? (input.shape === 'impact' ? 0.42 : input.shape === 'noise' ? 1 : 0);
   for (let i = 0; i < data.length; i++) {
      const t = i / data.length,
         ms = i / 24;
      const hz = input.frequency + ((input.endFrequency ?? input.frequency) - input.frequency) * t;
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      noise += (seed / 2147483648 - 1 - noise) * Math.min(0.98, (6 * hz) / rate);
      phase += (hz * Math.PI * 2) / rate;
      const tone =
         input.shape === 'triangle'
            ? (2 / Math.PI) * Math.asin(Math.sin(phase))
            : input.shape === 'hum'
              ? 0.72 * Math.sin(phase) + 0.28 * Math.sin(phase * 2)
              : Math.sin(phase);
      const envelope = Math.min(
         1,
         ms / Math.max(0.1, input.attackMs ?? 2),
         (input.durationMs - ms) / (input.releaseMs ?? 30)
      );
      data[i] =
         0.78 *
         envelope *
         (input.shape === 'impact' ? Math.exp(-5 * t) : 1) *
         ((1 - amount) * tone + amount * noise);
   }
   return { rate, channels: [data] };
}

/** Write an interleaved signed PCM16 WAV for storage, browser playback or MCP.
 * @param signal Bounded mono or stereo source.
 * @returns Canonical little-endian WAV bytes.
 */
export function wav(signal: Recording) {
   const { channels, rate } = signal,
      stride = channels.length * 2;
   const data = Buffer.alloc(44 + channels[0].length * stride);
   data.write('RIFF');
   data.writeUInt32LE(data.length - 8, 4);
   data.write('WAVEfmt ', 8);
   data.writeUInt32LE(16, 16);
   data.writeUInt16LE(1, 20);
   data.writeUInt16LE(channels.length, 22);
   data.writeUInt32LE(rate, 24);
   data.writeUInt32LE(rate * stride, 28);
   data.writeUInt16LE(stride, 32);
   data.writeUInt16LE(16, 34);
   data.write('data', 36);
   data.writeUInt32LE(data.length - 44, 40);
   channels.forEach((channel, j) => {
      for (let i = 0; i < channel.length; i++)
         data.writeInt16LE(
            Math.min(32767, Math.max(-32768, Math.round(channel[i] * 32768))),
            44 + i * stride + j * 2
         );
   });
   return data;
}

/** Validate signal dimensions before allocating channel buffers.
 * @param rate Samples per second.
 * @param count Number of channels.
 * @param length Frames per channel.
 * @returns Nothing.
 */
function check(rate: number, count: number, length: number) {
   if (
      rate < 8000 ||
      rate > 96000 ||
      ![1, 2].includes(count) ||
      !Number.isInteger(length) ||
      length < 1 ||
      length > 30 * rate ||
      count * length > 3000000
   )
      throw new UserError(
         'Usa audio mono o estéreo de 8 a 96 kHz, hasta 30 s y 3 millones de muestras.'
      );
}

/** Validate RIFF chunk boundaries and decode integer or floating-point PCM.
 * @param data Complete WAV resource.
 * @returns Finite samples, with original rate and channels.
 */
export function readWav(data: Buffer): Recording {
   const invalid = new UserError(
      'WAV inválido. Usa PCM de 8, 16, 24 o 32 bits o flotante de 32 bits.'
   );
   if (
      data.length < 44 ||
      data.toString('latin1', 0, 4) !== 'RIFF' ||
      data.readUInt32LE(4) !== data.length - 8 ||
      data.toString('latin1', 8, 12) !== 'WAVE'
   )
      throw invalid;
   let fmt: Buffer | undefined, pcm: Buffer | undefined;
   for (let pos = 12; pos < data.length;) {
      if (pos + 8 > data.length) throw invalid;
      const type = data.toString('latin1', pos, pos + 4),
         size = data.readUInt32LE(pos + 4);
      pos += 8;
      if (pos + size > data.length) throw invalid;
      if (type === 'fmt ') {
         if (fmt) throw invalid;
         fmt = data.subarray(pos, pos + size);
      }
      if (type === 'data') {
         if (pcm) throw invalid;
         pcm = data.subarray(pos, pos + size);
      }
      pos += size + (size % 2);
   }
   if (!fmt || fmt.length < 16 || !pcm) throw invalid;
   const kind = fmt.readUInt16LE(),
      count = fmt.readUInt16LE(2),
      rate = fmt.readUInt32LE(4),
      unit = fmt.readUInt16LE(14) / 8,
      stride = unit * count;
   if (
      ![1, 2, 3, 4].includes(unit) ||
      !(kind === 1 || (kind === 3 && unit === 4)) ||
      fmt.readUInt16LE(12) !== stride ||
      fmt.readUInt32LE(8) !== stride * rate
   )
      throw invalid;
   const length = pcm.length / stride;
   check(rate, count, length);
   const channels = Array.from({ length: count }, () => new Float32Array(length));
   for (let i = 0; i < length; i++)
      for (let c = 0; c < count; c++) {
         const pos = i * stride + c * unit;
         const value =
            kind === 3
               ? pcm.readFloatLE(pos)
               : unit === 1
                 ? (pcm[pos] - 128) / 128
                 : pcm.readIntLE(pos, unit) / 2 ** (unit * 8 - 1);
         if (!Number.isFinite(value) || Math.abs(value) > 1) throw invalid;
         channels[c][i] = value;
      }
   return { rate, channels };
}

/** Validate a single Vorbis logical stream and its page checksums before decoding.
 * @param data Bounded Ogg container.
 * @returns Expected stream metadata including final granule count.
 */
function vorbisHeader(data: Buffer) {
   const pages: number[] = [];
   const invalid = new UserError('El recurso OGG Vorbis está dañado o no es compatible.');
   let pos = 0,
      seq = 0,
      length = 0,
      rate = 0,
      count = 0;
   while (pos < data.length) {
      if (
         pos + 27 > data.length ||
         data.toString('latin1', pos, pos + 5) !== 'OggS\0' ||
         data.readUInt32LE(pos + 18) !== seq++ ||
         data.readUInt32LE(pos + 14) !== data.readUInt32LE(14)
      )
         throw invalid;
      const end = pos + 27 + data[pos + 26];
      let next = end;
      for (let i = pos + 27; i < end; i++) next += data[i];
      if (
         end > data.length ||
         next > data.length ||
         Boolean(data[pos + 5] & 4) !== (next === data.length)
      )
         throw invalid;
      let crc = 0;
      for (let i = pos; i < next; i++) {
         if (i < pos + 22 || i >= pos + 26) crc ^= data[i] << 24;
         for (let bit = 0; bit < 8; bit++) crc = crc < 0 ? (crc << 1) ^ 0x04c11db7 : crc << 1;
      }
      if (crc >>> 0 !== data.readUInt32LE(pos + 22)) throw invalid;
      if (!pos) {
         if (next - end !== 30 || data.toString('latin1', end, end + 7) !== '\x01vorbis')
            throw invalid;
         count = data[end + 11];
         rate = data.readUInt32LE(end + 12);
         check(rate, count, 1);
      }
      length = Number(data.readBigInt64LE(pos + 6));
      if (length > rate * 30) throw invalid;
      pages.push(next);
      if (pages.length > 8192) throw invalid;
      pos = next;
   }
   check(rate, count, length);
   return { rate, count, length, pages };
}

/** Decode a validated WAV or Vorbis asset, releasing the WASM decoder after import.
 * @param data Untrusted file bytes, never a path.
 * @returns Valid PCM for the managed store.
 */
export async function decode(data: Buffer): Promise<Recording> {
   if (data.length > 6291456) throw new UserError('El archivo supera 6 MiB.');
   if (data.toString('latin1', 0, 4) !== 'OggS') return readWav(data);
   const { rate, count, length, pages } = vorbisHeader(data);
   const decoder = new OggVorbisDecoder();
   await decoder.ready;
   try {
      const channels = Array.from({ length: count }, () => new Float32Array(length));
      let start = 0,
         frames = 0;
      for (const end of [...pages, undefined]) {
         const result =
            end === undefined
               ? await decoder.flush()
               : await decoder.decode(data.subarray(start, end));
         start = end ?? data.length;
         if (result.errors.length) throw new Error();
         if (!result.samplesDecoded) continue;
         if (
            result.sampleRate !== rate ||
            result.channelData.length !== count ||
            result.samplesDecoded + frames > length
         )
            throw new Error();
         for (const [i, channel] of result.channelData.entries()) {
            if (channel.length !== result.samplesDecoded || !channel.every(Number.isFinite))
               throw new Error();
            channels[i].set(channel, frames);
         }
         frames += result.samplesDecoded;
      }
      if (frames !== length) throw new Error();
      return { rate, channels };
   } catch {
      throw new UserError('No se pudo decodificar el efecto Vorbis.');
   } finally {
      decoder.free();
   }
}
