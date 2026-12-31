import type { InteractionEvent, SoundEvent } from '../../../shared/sounds.ts';
import { minecraftVersion } from '../../../shared/versions.ts';

/** Smooth transitions without queuing a new ramp on every render.
 * @param context Clock for this audio graph.
 * @param target Audio parameter to adjust.
 * @param initial Initial parameter value.
 * @param seconds Time constant of the exponential transition.
 * @returns A setter receiving the next target value.
 */
export function smooth(
   context: BaseAudioContext,
   target: AudioParam,
   initial: number,
   seconds: number
) {
   let current = initial;
   target.value = initial;
   return (next: number) => {
      if (next === current || (Math.abs(next - current) < 0.001 && next !== 0)) return;
      current = next;
      target.setTargetAtTime(next, context.currentTime, seconds);
   };
}

/** Balance differently mastered effects without amplifying loud transients.
 * @param buffer Decoded local sound.
 * @returns Playback gain capped by the peak and a target RMS of about -27 dB.
 */
function balance(buffer: AudioBuffer) {
   let energy = 0;
   let peak = 0;
   for (let c = 0; c < buffer.numberOfChannels; c++) {
      const samples = buffer.getChannelData(c);
      for (const sample of samples) {
         peak = Math.max(peak, Math.abs(sample));
         energy += sample * sample;
      }
   }
   const rms = Math.sqrt(energy / (buffer.length * buffer.numberOfChannels));
   return Math.min(16, 0.045 / rms, 0.75 / peak);
}

/** Load effects on demand and reuse decoded variants across all sound channels.
 * @param context Scene audio clock and decoder.
 * @param version Project version key. Java audio is optional for Bedrock.
 * @param signal Cancels fetches and scheduled effects when the viewer closes.
 * @param warn Receives a localized message for unavailable game files.
 * @returns Timed auditions, short interaction triggers and recurring positional sources.
 */
export function sampler(
   context: AudioContext,
   version: string,
   signal: AbortSignal,
   warn: (message: string) => void
) {
   const cache = new Map<string, ReturnType<typeof load>>();
   const playing = new Set<AudioBufferSourceNode>();
   let generation = 0;

   /** Decode one sample, allowing silent Bedrock previews without a Java sound library.
    * @param query Encoded version, event and variant parameters.
    * @returns The clip with its playback gain and pitch or undefined if unavailable.
    */
   async function load(query: string) {
      try {
         const response = await fetch('/api/sound?' + query, { signal });
         if (response.status === 204 && minecraftVersion(version).edition === 'bedrock') return;
         if (response.status === 200) {
            const buffer = await context.decodeAudioData(await response.arrayBuffer());
            const volume = Number(response.headers.get('X-Sound-Volume') ?? 1);
            const pitch = Number(response.headers.get('X-Sound-Pitch') ?? 1);
            return { buffer, gain: balance(buffer) * volume, pitch };
         }
      } catch {
         if (signal.aborted) return;
      }
      if (!signal.aborted)
         warn(
            'Faltan efectos de sonido. Abre esta versión desde Minecraft Launcher y vuelve a cargar el proyecto.'
         );
   }

   /** Play one variant unless the view or originating event has become inactive.
    * @param event Local event identifier.
    * @param output Destination channel or spatial gain.
    * @param level Linear gain relative to the balanced sample.
    * @param variants Number of alternatives to choose from.
    * @param active Called without arguments to check for cancellation after decoding.
    * @param rate Explicit playback rate for discrete effects, randomized for recurring sounds.
    * @returns Playback duration in seconds, or zero when skipped.
    */
   async function play(
      event: SoundEvent | InteractionEvent,
      output: AudioNode,
      level: number,
      variants: number,
      active: () => boolean,
      rate?: number
   ) {
      const variant = String(Math.floor(Math.random() * variants));
      const key = new URLSearchParams({ version, event, variant }).toString();
      const entry = cache.get(key) ?? load(key);
      cache.delete(key);
      cache.set(key, entry);
      const oldest = cache.keys().next().value;
      if (oldest && cache.size > 48) cache.delete(oldest);
      const clip = await entry;
      if (!clip || signal.aborted || context.state !== 'running' || !active()) return 0;
      const gain = context.createGain();
      gain.gain.value = level * clip.gain;
      const source = context.createBufferSource();
      source.buffer = clip.buffer;
      source.playbackRate.value = (rate ?? 0.96 + Math.random() * 0.08) * clip.pitch;
      if (rate !== undefined) {
         playing.add(source);
         source.onended = () => playing.delete(source);
      }
      source.connect(gain).connect(output);
      source.start();
      return source.buffer.duration / source.playbackRate.value;
   }

   /** Play a short effect while its gesture is still current and voice capacity remains.
    * @param event Local interaction, figure, step or water event.
    * @param output Destination volume channel.
    * @param level Gain relative to the balanced clip.
    * @param rate Playback speed relative to the installed pitch.
    * @param active Optional check for a short-lived condition after decoding.
    * @returns Nothing.
    */
   function trigger(
      event: SoundEvent | InteractionEvent,
      output: AudioNode,
      level: number,
      rate = 1,
      active?: () => boolean
   ) {
      if (level <= 0 || playing.size >= 12) return;
      const ticket = generation;
      const deadline = performance.now() + 200;
      void play(
         event,
         output,
         level,
         4,
         () =>
            ticket === generation &&
            playing.size < 12 &&
            performance.now() < deadline &&
            (!active || active()),
         rate
      );
   }

   /** Discard short effects on pause or mute, including unfinished loads. No inputs.
    * @returns Nothing.
    */
   function stop() {
      generation++;
      for (const source of playing) source.stop();
      playing.clear();
   }

   /** Blend successive samples without keeping the renderer awake.
    * @param event Local sound to repeat while audible.
    * @param output Volume bus for this source.
    * @param variants Number of local alternatives.
    * @param spacing Receives the last clip duration and returns seconds until the next onset.
    * @returns A setter for linear volume and optional stereo position from -1 to 1.
    */
   function repeat(
      event: SoundEvent,
      output: AudioNode,
      variants: number,
      spacing: (duration: number) => number
   ) {
      const gain = context.createGain();
      const stereo = context.createStereoPanner();
      gain.connect(stereo).connect(output);
      const setLevel = smooth(context, gain.gain, 0, 0.12);
      const setPan = smooth(context, stereo.pan, 0, 0.06);
      let audible = false;
      let timer: number | undefined;
      let generation = 0;
      let due = 0;

      /** Schedule another clip only while this playback session remains active. No inputs.
       * @returns Completion once the clip is scheduled or skipped.
       */
      async function next() {
         const start = generation;
         const duration = await play(event, gain, 1, variants, () => generation === start);
         if (duration && generation === start && !signal.aborted) {
            const delay = spacing(duration);
            due = context.currentTime + delay;
            timer = window.setTimeout(next, 1000 * delay);
         }
      }

      /** Cancel obsolete timers and pending samples when playback changes. No inputs.
       * @returns Nothing.
       */
      function sync() {
         generation++;
         window.clearTimeout(timer);
         if (audible && context.state === 'running' && !signal.aborted) {
            const remaining = due - context.currentTime;
            if (remaining > 0) timer = window.setTimeout(next, 1000 * remaining);
            else void next();
         }
      }

      signal.addEventListener('abort', sync);
      context.addEventListener('statechange', sync, { signal });
      return (level: number, pan = 0) => {
         setLevel(level);
         setPan(pan);
         const enabled = level > 0;
         if (audible === enabled) return;
         audible = enabled;
         sync();
      };
   }

   return { play, trigger, stop, repeat };
}
