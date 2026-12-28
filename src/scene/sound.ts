type Effect = { buffer: AudioBuffer; pitch: number; volume: number };

/** Decode one installation effect, using a quiet tap when local audio is unavailable.
 * @param context Audio device unlocked by a viewer gesture.
 * @param query Version, event and sample number for the local service.
 * @param signal Cancels outstanding reads when leaving the project.
 * @returns A decoded clip or a short percussive fallback.
 */
async function sample(context: AudioContext, query: string, signal: AbortSignal): Promise<Effect> {
   try {
      const response = await fetch('/api/sound?' + query, { signal });
      if (response.ok && response.status !== 204) {
         const buffer = await context.decodeAudioData(await response.arrayBuffer());
         return {
            buffer,
            pitch: Number(response.headers.get('X-Sound-Pitch') ?? 1),
            volume: Number(response.headers.get('X-Sound-Volume') ?? 1),
         };
      }
   } catch {
      signal.throwIfAborted();
   }
   const buffer = context.createBuffer(1, 1800, 24000);
   const data = buffer.getChannelData(0);
   for (let i = 0; i < data.length; i++) {
      data[i] = (Math.sin(i * 0.065) + Math.random() - 0.5) * Math.exp(-i / 280);
   }
   return { buffer, pitch: 1, volume: 0.35 };
}

/** Mix short local effects for one viewer, with bounded caching and no autoplay.
 * @param version Project installation ID.
 * @returns Gesture activation, playback, visibility, mute and cleanup controls.
 */
export function soundscape(version: string) {
   const abort = new AbortController();
   const cache = new Map<string, Promise<Effect>>();
   const playing = new Set<AudioBufferSourceNode>();
   let context: AudioContext | undefined;
   let visible = false;
   let muted = false;
   let generation = 0;

   /** Open or resume the device inside a user gesture. No inputs.
    * @returns Nothing. Navigation stays available on silent devices.
    */
   function unlock() {
      if (!visible || muted || abort.signal.aborted) return;
      try {
         context ??= new AudioContext();
         if (context.state === 'suspended') void context.resume().catch(() => undefined);
      } catch {
         context = undefined;
      }
   }

   /** Play a single effect and ignore stale requests after hiding the scene.
    * @param event Local sound event name.
    * @param gain Relative loudness from zero to one.
    * @param rate Optional pitch multiplier.
    * @returns Completion after scheduling playback or skipping a stale clip.
    */
   async function play(event: string, gain = 0.6, rate = 1) {
      if (!context || !visible || muted || gain <= 0 || playing.size >= 12) return;
      const ticket = generation;
      const variant = String(Math.floor(Math.random() * 3));
      const query = new URLSearchParams({ version, event, variant }).toString();
      let pending = cache.get(query);
      if (!pending) {
         const oldest = cache.keys().next().value;
         if (cache.size >= 64 && oldest) cache.delete(oldest);
         pending = sample(context, query, abort.signal);
         cache.set(query, pending);
      }
      const clip = await pending.catch(() => undefined);
      if (!clip || ticket !== generation || playing.size >= 12) return;
      const source = context.createBufferSource();
      const volume = context.createGain();
      volume.gain.value = gain * clip.volume;
      source.buffer = clip.buffer;
      source.playbackRate.value = rate * clip.pitch;
      source.connect(volume).connect(context.destination);
      playing.add(source);
      source.onended = () => playing.delete(source);
      source.start();
   }

   /** Stop active clips and invalidate outstanding playback. No inputs.
    * @returns Nothing.
    */
   function silence() {
      generation++;
      for (const source of playing) source.stop();
      playing.clear();
   }

   /** Pause sound while the viewer is hidden.
    * @param value Whether the scene is on screen.
    * @returns Nothing.
    */
   function show(value: boolean) {
      visible = value;
      if (!visible) silence();
   }

   /** Set the viewer's sound preference.
    * @param value Whether all effects should be suppressed.
    * @returns Nothing.
    */
   function mute(value: boolean) {
      muted = value;
      if (muted) silence();
      else unlock();
   }

   /** Release the audio device and cancel reads. No inputs.
    * @returns Nothing.
    */
   function dispose() {
      show(false);
      abort.abort();
      cache.clear();
      void context?.close();
   }

   return { unlock, play, mute, show, dispose };
}

/** Classify the material for ordinary taps and walking sounds.
 * @param state Canonical Java block state.
 * @returns A Java sound family with stone as the default hard surface.
 */
export function materialSound(state: string) {
   const id = state.split('[')[0].replace(/^minecraft:/, '');
   if (/glass|ice$/.test(id)) return 'glass';
   if (/wool|carpet|_bed$/.test(id)) return 'wool';
   if (/iron|gold|metal|anvil|chain/.test(id)) return 'metal';
   if (id.includes('copper')) return 'copper';
   if (/grass|leaves|moss|hay|flower|vine/.test(id)) return 'grass';
   if (/dirt|gravel|farmland|path$/.test(id)) return 'gravel';
   if (/sand$/.test(id)) return 'sand';
   if (id.includes('snow')) return 'snow';
   if (id.includes('amethyst')) return 'amethyst_block';
   if (
      /oak|spruce|birch|jungle|acacia|mangrove|cherry|bamboo|warped|crimson|wood|planks|_log|bookshelf|crafting_table|ladder|sign|chest|barrel/.test(
         id
      )
   )
      return 'wood';
   return 'stone';
}
