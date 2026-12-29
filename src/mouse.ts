export const defaultSensitivity = { orbit: 100, look: 100 } as const;
export const minimumSensitivity = 10;
export const maximumSensitivity = 200;
export type Sensitivity = Record<keyof typeof defaultSensitivity, number>;
const storageKey = 'camera-sensitivity';
let sensitivity = restore();

/** Read saved rotation percentages, ignoring invalid entries. No inputs.
 * @returns Speeds relative to the original camera movement.
 */
function restore(): Sensitivity {
   try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      const result: Sensitivity = { ...defaultSensitivity };
      if (!saved || typeof saved !== 'object') return result;
      for (const [key, value] of Object.entries(saved)) {
         if (
            (key === 'orbit' || key === 'look') &&
            typeof value === 'number' &&
            Number.isInteger(value) &&
            value >= minimumSensitivity &&
            value <= maximumSensitivity
         )
            result[key] = value;
      }
      return result;
   } catch {
      return defaultSensitivity;
   }
}

/** Read the current mouse speeds without accessing storage. No inputs.
 * @returns Cached percentages for orbit and first-person rotation.
 */
export function getSensitivity(): Readonly<Sensitivity> {
   return sensitivity;
}

/** Apply the selected mouse speeds for this session and future launches.
 * @param next Rotation percentages for both navigation modes.
 * @returns Whether the settings were saved locally.
 */
export function setSensitivity(next: Sensitivity) {
   sensitivity = next;
   try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      return true;
   } catch {
      return false;
   }
}
