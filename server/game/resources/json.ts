import { lstatSync, readFileSync } from 'node:fs';

/**
 * Recognize a JSON object without assuming any fields are valid.
 * @param value Deserialized input.
 * @returns Whether named values may be read from this object.
 */
export function record(value: unknown): value is Record<string, unknown> {
   return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Decode a JSON object from the launcher or a client archive.
 * @param bytes UTF-8 data, or undefined for a missing optional asset.
 * @returns A dictionary, empty if missing or malformed.
 */
export function json(bytes: Uint8Array | undefined): Record<string, unknown> {
   if (!bytes) return {};
   try {
      const value: unknown = JSON.parse(new TextDecoder().decode(bytes));
      return record(value) ? value : {};
   } catch {
      return {};
   }
}

/**
 * Read small optional manifests without following symbolic links or special files.
 * @param file Absolute path to the manifest.
 * @returns Parsed object or an empty dictionary when unavailable.
 */
export function manifest(file: string): Record<string, unknown> {
   try {
      const stat = lstatSync(file);
      return stat.isFile() && stat.size <= 8_388_608 ? json(readFileSync(file)) : {};
   } catch {
      return {};
   }
}
