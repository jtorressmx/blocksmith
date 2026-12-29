export type Edition = 'java' | 'bedrock';
export const maxStructureBytes = 64 * 1024 * 1024;
export const formats = { java: 'litematic', bedrock: 'mcstructure' } as const;
export const editionNames = { java: 'Java', bedrock: 'Bedrock' } as const;

/** Split a stored version without changing the IDs used by existing Java projects.
 * @param version Installation key, qualified only for Bedrock.
 * @returns Edition and display release, even when the installation is unavailable.
 */
export function minecraftVersion(version: string): { edition: Edition; release: string } {
   return version.startsWith('bedrock:')
      ? { edition: 'bedrock', release: version.slice(8) }
      : { edition: 'java', release: version };
}

/** Format a project or installation key for the player.
 * @param version Stable installation key.
 * @returns Edition name and release without the storage prefix.
 */
export function versionLabel(version: string): string {
   const { edition, release } = minecraftVersion(version);
   return editionNames[edition] + ' ' + release;
}
