const DB_NAME = 'miniaturas-v1';
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('fotos')) db.createObjectStore('fotos');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const os = tx.objectStore(store);
    Promise.resolve(fn(os)).then(resolve, reject);
    tx.oncomplete = () => db.close();
    tx.onerror = () => reject(tx.error);
  });
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function kvGet(key) {
  return withStore('kv', 'readonly', (os) => reqToPromise(os.get(key)));
}

export async function kvSet(key, value) {
  return withStore('kv', 'readwrite', (os) => reqToPromise(os.put(value, key)));
}

export async function kvDel(key) {
  return withStore('kv', 'readwrite', (os) => reqToPromise(os.delete(key)));
}

export async function saveFoto(path, blob) {
  return withStore('fotos', 'readwrite', (os) => reqToPromise(os.put(blob, path)));
}

export async function loadFoto(path) {
  return withStore('fotos', 'readonly', (os) => reqToPromise(os.get(path)));
}

export async function deleteFoto(path) {
  return withStore('fotos', 'readwrite', (os) => reqToPromise(os.delete(path)));
}

const TOKEN_KEY = 'miniaturas.token';
const DEMO_KEY = 'miniaturas.demo';

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export function isDemoMode() {
  try {
    return localStorage.getItem(DEMO_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDemoMode(on) {
  if (on) localStorage.setItem(DEMO_KEY, '1');
  else localStorage.removeItem(DEMO_KEY);
}
