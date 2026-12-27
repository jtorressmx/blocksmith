import { createRoot } from 'react-dom/client';

import { App } from './App.tsx';

if (import.meta.hot) {
   const title = 'Blocksmith · Desarrollo';
   document.title = title;
   import.meta.hot.on('vite:afterUpdate', () => {
      document.title = title + ' · Actualizado a las ' + new Date().toLocaleTimeString('es-MX');
   });
   import.meta.hot.on('vite:ws:disconnect', () => {
      document.title = title + ' · Reconectando…';
   });
   import.meta.hot.on('vite:ws:connect', () => {
      document.title = title;
   });
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
