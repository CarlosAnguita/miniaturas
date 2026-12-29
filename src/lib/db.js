const DB_NAME = 'miniaturas-v1';
const DB_VERSION = 3;

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('fotos')) db.createObjectStore('fotos');
      if (!db.objectStoreNames.contains('cola-fotos')) db.createObjectStore('cola-fotos');
      if (!db.objectStoreNames.contains('cola-envios')) db.createObjectStore('cola-envios');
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
    let result;
    let opError = null;
    // La petición tiene que arrancar en este turno: si se aplaza, la transacción se cierra sola.
    Promise.resolve(fn(os)).then(
      (value) => { result = value; },
      (err) => { opError = err; },
    );
    tx.oncomplete = () => {
      db.close();
      if (opError) reject(opError);
      else resolve(result);
    };
    tx.onerror = () => {
      if (!opError) opError = tx.error;
    };
    tx.onabort = () => {
      db.close();
      reject(opError || tx.error || new Error('No se ha podido acceder al almacenamiento local.'));
    };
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

export function createIdbEnvioStorage() {
  return {
    async put(item) {
      return withStore('cola-envios', 'readwrite', (os) => reqToPromise(os.put(item, item.id)));
    },
    async get(id) {
      return withStore('cola-envios', 'readonly', (os) => reqToPromise(os.get(id)));
    },
    async getAll() {
      return withStore('cola-envios', 'readonly', (os) => reqToPromise(os.getAll()));
    },
    async delete(id) {
      return withStore('cola-envios', 'readwrite', (os) => reqToPromise(os.delete(id)));
    },
  };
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
