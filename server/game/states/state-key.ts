/** Format a palette key for the supplied properties only.
 * @param id Namespaced vanilla ID.
 * @param fields Explicit overrides or the complete effective state.
 * @returns Stable command syntax with sorted property names.
 */
export function formatState(id: string, fields: Record<string, string>): string {
   const parts = Object.keys(fields)
      .sort()
      .map((key) => key + '=' + fields[key]);
   return id + (parts.length ? '[' + parts.join(',') + ']' : '');
}
