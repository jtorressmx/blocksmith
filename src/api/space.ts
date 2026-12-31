let selected: string | undefined;

/** Set the page's project before loading any gallery resources.
 * @param id Existing workspace ID or legacy.
 * @returns Nothing. The selection stays fixed until a page reload.
 */
export function bindSpace(id: string) {
   selected ??= id;
}

/** Resolve the open page's project for persistent thumbnail keys. No inputs.
 * @returns Current project ID or the original library.
 */
export function pageSpace() {
   return selected ?? 'legacy';
}

/** Pin a local resource to this page's project, including cache keys.
 * @param route API route and optional query string.
 * @param workspace Explicit project for a directory preview, otherwise the open page.
 * @returns Same-origin URL with project scoping except native desktop actions.
 */
export function apiUrl(route: string, workspace = selected) {
   const path = '/api/' + route;
   if (!workspace || ['agents', 'select-folder', 'select-world', 'spaces'].includes(route))
      return path;
   return path + (route.includes('?') ? '&' : '?') + 'workspace=' + encodeURIComponent(workspace);
}
