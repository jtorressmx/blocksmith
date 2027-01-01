import { createRoot } from 'react-dom/client';

import '@/styles/theme.css';
import '@/components/controls.css';
import { App } from './App.tsx';
import { applyTheme, readTheme } from '@/styles/theme.ts';

applyTheme(readTheme());
const name = document.title;
const caption = location.protocol === 'app:' ? document.getElementById('window-title') : null;

/** Keep the native caption and the task switcher in sync.
 * @param title Application name with optional development status.
 * @returns Nothing.
 */
function setTitle(title: string) {
   document.title = title;
   if (caption) caption.textContent = title;
}

if (import.meta.hot) {
   const branch = import.meta.env.VITE_GIT_BRANCH;
   const title = name + ' · Desarrollo' + (branch ? ' · ' + branch : '');
   setTitle(title);
   import.meta.hot.on('vite:afterUpdate', () => {
      setTitle(title + ' · Actualizado a las ' + new Date().toLocaleTimeString('es-MX'));
   });
   import.meta.hot.on('vite:ws:disconnect', () => {
      setTitle(title + ' · Reconectando…');
   });
   import.meta.hot.on('vite:ws:connect', () => {
      setTitle(title);
   });
} else {
   setTitle(name);
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
