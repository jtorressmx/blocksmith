import { app, BrowserWindow, dialog, Menu, protocol, session } from 'electron';

import { runtime } from '../server/runtime.ts';
import { agentRequest } from './agents.ts';
import { appId, productName } from './brand.ts';
import { nativeAction } from './guard.ts';

const home = 'app://blocksmith/';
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

/** Register the in-process API and open the local, sandboxed project library. No inputs.
 * @returns Completion when the first document loads.
 */
async function launch() {
   await app.whenReady();
   Menu.setApplicationMenu(null);
   const { handle } = await import('../server/handler.ts');
   const window = new BrowserWindow({
      title: productName,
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
   contents.setWindowOpenHandler(() => ({ action: 'deny' }));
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
      if (request.url === home + 'api/agents')
         return agentRequest(
            request,
            window.isFocused() && contents.getURL().startsWith(home),
            runtime
         );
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
   app.setAppUserModelId(appId);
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
