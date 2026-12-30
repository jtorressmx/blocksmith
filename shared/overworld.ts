export const worldTypes = ['flat', 'void'] as const;
export type WorldType = (typeof worldTypes)[number];

export const worldVersion = '26.4.1';
/** Select the compatible save layout for an installed project release.
 * @param version Qualified installation key from the project library.
 * @returns Native world extension, or undefined for unsupported Java formats.
 */
export function worldFormat(version: string): 'mcworld' | 'zip' | undefined {
   if (version.startsWith('bedrock:')) return 'mcworld';
   if (version === worldVersion || /^1\.(?:18|19|20|21)(?:\.[1-8])?$/.test(version)) return 'zip';
}
