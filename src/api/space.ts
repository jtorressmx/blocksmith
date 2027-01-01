let selected: string | undefined;

/** Bind actions and previews to the project whose data is ready to display.
 * @param id Existing workspace ID or legacy.
 * @returns Nothing.
 */
export function bindSpace(id: string) {
   selected = id;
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

/** Open a library URL in the current document.
 * @param href Relative gallery link, including the project when applicable.
 * @param replace Replace an entry that can no longer be opened.
 * @returns Nothing. The router handles this like a browser history traversal.
 */
export function navigateLibrary(href: string, replace = false) {
   if (replace) history.replaceState(null, '', href);
   else if (new URL(href, location.href).href !== location.href) history.pushState(null, '', href);
   window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Keep ordinary clicks on global and project links inside the application.
 * @param event Document click, possibly modified to open another tab.
 * @returns Nothing. Native hash links, downloads and external links remain untouched.
 */
export function followLibraryLink(event: MouseEvent) {
   if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      !(event.target instanceof Element)
   )
      return;
   const link = event.target.closest<HTMLAnchorElement>(
      'a[href="/"],a[href^="/#"],a[href^="?workspace="]'
   );
   if (!link || link.target || link.hasAttribute('download')) return;
   event.preventDefault();
   navigateLibrary(link.href);
}
