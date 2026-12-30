/** Suggest a single local filename without a supported extension.
 * @param name Project title or user-entered file name.
 * @returns A basename safe for Windows, or an empty string when no name remains.
 */
export function exportName(name: string) {
   const base = name
      .trim()
      .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]+/gu, '_')
      .replace(/(?:\.(?:litematic|mcstructure|bsmap|zip|mcworld)|[. ])+$/i, '');
   return /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(base) ? '_' + base : base;
}
