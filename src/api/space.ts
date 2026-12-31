let selected: string | undefined;

/** Set the page's project before loading any gallery resources.
 * @param id Existing workspace ID or legacy.
 * @returns Nothing. The selection stays fixed until a page reload.
 */
export function bindSpace(id: string) {
   selected ??= id;
}

/** Pin a local resource to this page's project, including cache keys.
 * @param route API route and optional query string.
 * @returns Same-origin URL with project scoping except native desktop actions.
 */
export function apiUrl(route: string) {
   const path = '/api/' + route;
   if (
      !selected ||
      ['agents', 'select-folder', 'select-world', 'spaces', 'assignment'].includes(route)
   )
      return path;
   return path + (route.includes('?') ? '&' : '?') + 'workspace=' + encodeURIComponent(selected);
}
