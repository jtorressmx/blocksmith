export type Weather = 'clear' | 'rain' | 'thunder' | 'snow';

export type Climate = Readonly<{
   minute: number;
   playing: boolean;
   speed: number;
   brightness: number;
   weather: Weather;
   clouds: number;
   intensity: number;
   animate: boolean;
}>;

export const dayMinutes = 24 * 60;
export const cycleSeconds = 20 * 60;
export const defaultBrightness = 0.5;
const cloudCover = { clear: 0.3, rain: 0.75, thunder: 1, snow: 0.6 };

const night = ['#080f28', '#213156', '#10192c', '#7994bd'];
const twilight = ['#232952', '#a16f9b', '#373452', '#b4a1c0'];
export const skyColors = [
   [0, night],
   [4.5, night],
   [5.3, twilight],
   [6, ['#797ec0', '#ffc398', '#a68f9e', '#514263']],
   [7.5, ['#80b1f1', '#dde8f4', '#bfcdd7', '#546b78']],
   [12, ['#78a7ff', '#c0d8ff', '#b7cbdc', '#48647c']],
   [16.5, ['#79aae8', '#ffedd2', '#cbbeb4', '#655965']],
   [18, ['#665a9e', '#ff935d', '#976677', '#412e52']],
   [18.7, twilight],
   [19.5, night],
   [24, night],
] as const;

/**
 * Keep one clock, brightness and weather selection for the lifetime of a 3D view.
 * @param redraw Request a frame without arguments after a manual edit.
 * @param reducedMotion Whether precipitation should start still.
 * @returns Frame advancement, panel subscriptions and controls for this view only.
 */
export function createClimate(redraw: () => void, reducedMotion: boolean) {
   const initial: Climate = {
      minute: 12 * 60,
      playing: false,
      speed: 1,
      brightness: defaultBrightness,
      weather: 'clear',
      clouds: cloudCover.clear,
      intensity: 0.7,
      animate: !reducedMotion,
   };
   const listeners = new Set<() => void>();
   let state = initial;
   let minute = state.minute;

   /** Read the most recent controls. Takes no inputs.
    * @returns A stable snapshot with whole minutes since midnight.
    */
   function read() {
      return state;
   }

   /** Follow manual changes and whole-minute transitions.
    * @param listener Called without arguments when the snapshot changes.
    * @returns A function taking no inputs that removes the subscription.
    */
   function subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
   }

   /** Publish an immutable snapshot to the panel.
    * @param next New control values.
    * @returns Nothing.
    */
   function publish(next: Climate) {
      state = next;
      for (const listener of listeners) listener();
   }

   /** Edit the environment, restoring the preset cloud cover when weather changes.
    * @param values Only the controls being edited.
    * @param values.minute Whole minutes since midnight in [0, 1440).
    * @param values.playing Whether to advance the clock.
    * @param values.speed Positive multiplier for the 20-minute cycle.
    * @param values.brightness Shadow brightness from zero to one.
    * @param values.weather Sky and precipitation preset.
    * @param values.clouds Cloud cover from zero to one, overriding the preset.
    * @param values.intensity Precipitation density from zero to one.
    * @param values.animate Whether the rain or snow moves independently of the clock.
    * @returns Nothing.
    */
   function change(values: Partial<Climate>) {
      if (values.minute !== undefined) minute = values.minute;
      const clouds =
         values.weather && values.weather !== state.weather
            ? cloudCover[values.weather]
            : state.clouds;
      publish({ ...state, clouds, ...values });
      redraw();
   }

   /** Restore a still, clear noon at the default brightness. Takes no inputs.
    * @returns Nothing.
    */
   function reset() {
      change(initial);
   }

   /** Advance the repeating clock independently of the precipitation animation.
    * @param seconds Elapsed time while the viewport was visible, in seconds.
    * @returns Fractional minutes since midnight for smooth sky transitions.
    */
   function advance(seconds: number) {
      if (state.playing) {
         minute = (minute + (seconds * dayMinutes * state.speed) / cycleSeconds) % dayMinutes;
         if (Math.floor(minute) !== state.minute) publish({ ...state, minute: Math.floor(minute) });
      }
      return minute;
   }

   return { read, subscribe, change, reset, advance };
}
