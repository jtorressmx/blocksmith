import { local } from '../server/web/http.ts';

/** Require the focused application and a non-simple header on native writes.
 * Electron can omit Origin on same-origin custom protocol requests.
 * @param request Request received by the private protocol handler.
 * @param focused Whether the active window displays the trusted application.
 * @returns Whether the renderer may initiate a native action.
 */
export function nativeAction(request: Request, focused: boolean): boolean {
   return (
      focused &&
      request.method === 'POST' &&
      request.url.startsWith('app://blocksmith/') &&
      request.headers.get('x-blocksmith-desktop') === '1' &&
      local(request, new URL(request.url))
   );
}
