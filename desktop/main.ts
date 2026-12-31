import { app, BrowserWindow, dialog, Menu, protocol, session, shell } from 'electron';

import { runtime } from '../server/runtime.ts';
import { bedrockLinks } from '../shared/api.ts';
import { projectLinks } from '../shared/github.ts';
import { agentRequest, updateConfiguredAgents } from './agents/index.ts';
import { appId, productName } from './brand.ts';
import { nativeAction } from './guard.ts';

const home = 'app://blocksmith/';
const development = import.meta.env.DEV && !app.isPackaged;
let main: BrowserWindow | undefined;

protocol.registerSchemesAsPrivileged([
   {
      scheme: 'app',
      privileges: {
         standard: true,
         secure: true,
         supportFetchAPI: true,
         corsEnabled: true,
         stream: true,
      },
   },
]);

/** Restore the existing window when the app is launched again. No inputs.
 * @returns Nothing.
 */
function focus() {
   if (!main || main.isDestroyed()) return;
   if (main.isMinimized()) main.restore();
   main.show();
   main.focus();
}

/** Update global MCP registrations only in installed builds, then open the project library. No inputs.
 * @returns Completion when the first document loads.
 */
async function launch() {
   await app.whenReady();
   Menu.setApplicationMenu(null);
   const agentUpdates = development ? undefined : updateConfiguredAgents(runtime);
   const { handle } = await import('../server/web/handler.ts');
   const windows = process.platform === 'win32';
   const window = new BrowserWindow({
      title: productName,
      titleBarStyle: windows ? 'hidden' : 'default',
      titleBarOverlay: windows && {
         height: 32,
         color: '#1c1f22',
         symbolColor: '#f5f6f7',
      },
      width: 1370,
      height: 910,
      minWidth: 820,
      minHeight: 580,
      show: false,
      backgroundColor: '#101214',
      autoHideMenuBar: true,
      webPreferences: {
         sandbox: true,
         contextIsolation: true,
         nodeIntegration: false,
         webSecurity: true,
         webviewTag: false,
      },
   });
   main = window;
   const contents = window.webContents;

   /** Handle window shortcuts on the first key press.
    * @param event Electron event used to consume a handled shortcut.
    * @param input Keyboard event from the window's web contents.
    * @returns Nothing.
    */
   function handleShortcut(event: Electron.Event, input: Electron.Input): void {
      if (input.type !== 'keyDown' || input.isAutoRepeat) return;
      if (input.key === 'F11') {
         event.preventDefault();
         window.setFullScreen(!window.isFullScreen());
      } else if (development && input.key === 'F12') {
         event.preventDefault();
         contents.toggleDevTools();
      } else if (development && input.control && input.code === 'KeyR') {
         event.preventDefault();
         contents.reloadIgnoringCache();
      }
   }

   contents.on('before-input-event', handleShortcut);

   /** Forward native Back commands from devices that bypass DOM mouse events.
    * @param _event Native window notification.
    * @param command Electron's normalized application command.
    * @returns Nothing. A closing renderer can discard the command.
    */
   function handleAppCommand(_event: Electron.Event, command: string) {
      if (
         command !== 'browser-backward' ||
         contents.isDestroyed() ||
         !contents.getURL().startsWith(home)
      )
         return;
      void contents
         .executeJavaScriptInIsolatedWorld(
            999,
            [{ code: "window.dispatchEvent(new Event('blocksmith:back'))" }],
            true
         )
         .catch(() => undefined);
   }
   window.on('app-command', handleAppCommand);

   /** Match native caption buttons to the application's selected palette.
    * @param _event Electron theme change notification.
    * @param color Background reported by the document's theme-color metadata.
    * @returns Nothing.
    */
   function syncTheme(_event: Electron.Event, color: string | null) {
      if (window.isDestroyed()) return;
      const light = color?.toLowerCase() === '#eff2eb';
      window.setBackgroundColor(light ? '#eff2eb' : '#101214');
      if (windows)
         window.setTitleBarOverlay({
            color: light ? '#fbfcf8' : '#1c1f22',
            symbolColor: light ? '#1d2922' : '#f5f6f7',
         });
   }

   contents.on('did-change-theme-color', syncTheme);

   /** Reflect the native fullscreen state in the Windows title bar layout. No inputs.
    * @returns Nothing.
    */
   function syncCaption(): void {
      if (contents.isDestroyed() || !contents.getURL().startsWith(home)) return;
      const fullscreen = window.isFullScreen();
      void contents
         .executeJavaScriptInIsolatedWorld(999, [
            {
               code: `document.documentElement.toggleAttribute('data-window-fullscreen', ${fullscreen})`,
            },
         ])
         .catch(() => undefined);
   }

   if (windows) {
      window.on('enter-full-screen', syncCaption);
      window.on('leave-full-screen', syncCaption);
      contents.on('dom-ready', syncCaption);
   }
   /** Send the project's fixed GitHub links to the default browser.
    * @param details New window request from the renderer.
    * @param details.url Destination requested by the link.
    * @returns A denial to keep all new windows outside Electron.
    */
   function openProjectLink({ url }: Electron.HandlerDetails): Electron.WindowOpenHandlerResponse {
      if (
         contents.getURL().startsWith(home) &&
         [...Object.values(projectLinks), ...Object.values(bedrockLinks)].includes(url)
      ) {
         void shell.openExternal(url).catch(() => {
            dialog.showErrorBox(
               productName,
               'No se pudo abrir el navegador. Enlace externo\n' + url
            );
         });
      }
      return { action: 'deny' };
   }
   contents.setWindowOpenHandler(openProjectLink);
   contents.on('will-navigate', (event, url) => {
      if (!url.startsWith(home)) event.preventDefault();
   });
   session.defaultSession.setPermissionRequestHandler((sender, permission, decide) => {
      decide(
         sender === contents &&
            sender.getURL().startsWith(home) &&
            ['fullscreen', 'pointerLock', 'clipboard-sanitized-write'].includes(permission)
      );
   });
   session.defaultSession.setPermissionCheckHandler((sender, permission) => {
      return (
         sender === contents &&
         sender.getURL().startsWith(home) &&
         ['fullscreen', 'pointerLock', 'clipboard-sanitized-write'].includes(permission)
      );
   });
   protocol.handle('app', async (request) => {
      if (!request.url.startsWith(home)) return new Response(null, { status: 403 });
      if (development && request.method === 'GET' && !request.url.startsWith(home + 'api/')) {
         const asset = request.url.slice(home.length);
         const origin = 'http://127.0.0.1:' + import.meta.env.VITE_PREVIEW_PORT;
         return fetch(origin + '/' + asset, {
            headers: { Accept: request.headers.get('accept') || '*/*' },
            redirect: 'error',
         });
      }
      if (request.url === home + 'api/agents')
         return agentRequest(
            request,
            window.isFocused() && contents.getURL().startsWith(home),
            runtime,
            agentUpdates
         );
      if (request.url === home + 'api/select-world' && request.method === 'POST') {
         if (!nativeAction(request, window.isFocused() && contents.getURL().startsWith(home)))
            return new Response(null, { status: 403 });
         const choice = await dialog.showOpenDialog(window, {
            title: 'Selecciona la carpeta con level.dat',
            properties: ['openDirectory'],
         });
         if (choice.canceled) return Response.json(null);
         const { openWorld } = await import('../server/world/archive.ts');
         try {
            return Response.json(await openWorld(choice.filePaths[0], request.signal));
         } catch {
            return Response.json(
               { error: 'Selecciona una partida con level.dat y la carpeta region o db.' },
               { status: 400 }
            );
         }
      }
      if (request.url === home + 'api/select-folder' && request.method === 'POST') {
         if (!nativeAction(request, window.isFocused() && contents.getURL().startsWith(home)))
            return new Response(null, { status: 403 });
         const choice = await dialog.showOpenDialog(window, {
            title: 'Selecciona la carpeta de Minecraft Java',
            properties: ['openDirectory'],
         });
         return Response.json(choice.canceled ? null : choice.filePaths[0]);
      }
      return handle(request);
   });
   window.once('ready-to-show', () => window.show());
   window.on('closed', () => {
      main = undefined;
   });
   await window.loadURL(home);
}

if (!app.requestSingleInstanceLock()) {
   app.quit();
} else {
   app.setAppUserModelId(development ? appId + '.dev' : appId);
   if (development) process.once('disconnect', () => app.quit());
   app.on('second-instance', focus);
   app.on('window-all-closed', () => app.quit());
   void launch().catch(() => {
      dialog.showErrorBox(
         productName,
         'No se pudo iniciar Blocksmith. Comprueba los permisos de tu carpeta de usuario o vuelve a instalar la aplicación.'
      );
      app.quit();
   });
}
