import { bootStore } from './lib/store.js';
import { startApp } from './app.js';
import './styles.css';

const root = document.getElementById('app');

bootStore()
  .then(() => startApp(root))
  .catch((err) => {
    root.textContent = `No se ha podido abrir la app: ${err.message}`;
  });

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
