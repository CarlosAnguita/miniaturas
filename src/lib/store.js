import {
  emptyInventario,
  documentoInventario,
  documentoProyecto,
  documentoSolicitud,
  sanitizeInventario,
  sanitizeProyecto,
  sanitizeRespuesta,
  sanitizeSolicitud,
} from './contract.js';
import {
  clearStoredToken,
  createIdbFotoStorage,
  getStoredToken,
  isDemoMode,
  kvGet,
  kvSet,
  loadFoto,
  saveFoto,
  setDemoMode,
  setStoredToken,
} from './db.js';
import {
  demoClasificacion,
  demoGuiaRespuesta,
  demoInventario,
  demoProyectoListo,
  demoSolicitudGuia,
  seedDemoPhotos,
} from './demo.js';
import {
  encodeBase64,
  getBinaryFile,
  getJsonFile,
  listDir,
  validateToken,
  writeImmutable,
  writeJsonWithRetry,
} from './github.js';
import { mergeInventario, mergeProyecto } from './merge.js';
import { blobToBase64 } from './photos.js';
import { createFotoQueue } from './photo-queue.js';
import { nowIso } from './contract.js';

const listeners = new Set();

export const POLL_MS = 8000;

export function pollMs() {
  return window.__MINIATURAS_POLL_MS ?? POLL_MS;
}
export const WAIT_TOO_LONG_MS = 8 * 60 * 1000;

export const state = {
  ready: false,
  demo: false,
  token: '',
  inventario: emptyInventario(),
  proyectos: {},
  solicitudes: {},
  respuestas: {},
  fotosUrls: {},
  deletedPaintIds: [],
  dirtyInventario: false,
  dirtyProyectos: {},
  syncStatus: 'idle',
  syncError: '',
  lastPull: 0,
  pendingReview: null,
  pendingFotos: 0,
};

const fotoQueue = createFotoQueue(createIdbFotoStorage());
let fotoFlushTimer = null;

function isNetworkFailure(err) {
  if (!navigator.onLine) return true;
  if (err?.code === 'network') return true;
  const msg = String(err?.message || '');
  return /conexión|network|failed to fetch|offline/i.test(msg);
}

export async function refreshPendingFotos() {
  try {
    state.pendingFotos = await fotoQueue.count();
  } catch {
    state.pendingFotos = 0;
  }
  return state.pendingFotos;
}

async function enqueuePendingFoto(path, blob, error) {
  await fotoQueue.enqueue({ path, blob, error: error || '' });
  await refreshPendingFotos();
  emit();
  scheduleFotoFlush();
}

async function uploadQueuedFoto(item) {
  if (state.demo || !state.token) {
    if (!navigator.onLine) {
      throw new Error('No hay conexión con GitHub. Comprueba la red e inténtalo de nuevo.');
    }
    return;
  }
  const b64 = await blobToBase64(item.blob);
  await writeImmutable(state.token, item.path, b64, `Añade ${item.path}`);
}

let fotoFlushChain = Promise.resolve();

export function flushFotoQueue({ force = false } = {}) {
  const run = fotoFlushChain.then(() => doFlushFotoQueue(force), () => doFlushFotoQueue(force));
  fotoFlushChain = run.catch(() => {});
  return run;
}

async function doFlushFotoQueue(force) {
  const result = await fotoQueue.flush({ upload: uploadQueuedFoto, force });
  await refreshPendingFotos();
  emit();
  scheduleFotoFlush();
  return result;
}

export function scheduleFotoFlush() {
  clearTimeout(fotoFlushTimer);
  fotoQueue.msUntilNextRetry().then((wait) => {
    if (wait == null) return;
    const delay = Math.max(400, wait);
    fotoFlushTimer = setTimeout(() => {
      flushFotoQueue().catch(() => {});
    }, delay);
  }).catch(() => {});
}

export async function retryPendingFotos() {
  return flushFotoQueue({ force: true });
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit() {
  for (const fn of listeners) fn(state);
}

function snapshotKey() {
  return state.demo ? 'demo-snapshot' : 'live-snapshot';
}

async function persistLocal() {
  await kvSet(snapshotKey(), {
    inventario: state.inventario,
    proyectos: state.proyectos,
    solicitudes: state.solicitudes,
    respuestas: state.respuestas,
    deletedPaintIds: state.deletedPaintIds,
    dirtyInventario: state.dirtyInventario,
    dirtyProyectos: state.dirtyProyectos,
    pendingReview: state.pendingReview,
  });
}

async function restoreLocal() {
  const snap = await kvGet(snapshotKey());
  if (!snap) return;
  if (snap.inventario) state.inventario = sanitizeInventario(snap.inventario);
  state.proyectos = {};
  for (const p of Object.values(snap.proyectos || {})) {
    const clean = sanitizeProyecto(p);
    if (clean) state.proyectos[clean.id] = clean;
  }
  state.solicitudes = {};
  for (const s of Object.values(snap.solicitudes || {})) {
    const clean = sanitizeSolicitud(s);
    if (clean) state.solicitudes[clean.id] = clean;
  }
  state.respuestas = {};
  for (const r of Object.values(snap.respuestas || {})) {
    const clean = sanitizeRespuesta(r);
    if (clean) state.respuestas[clean.solicitud_id] = clean;
  }
  state.deletedPaintIds = Array.isArray(snap.deletedPaintIds) ? snap.deletedPaintIds : [];
  state.dirtyInventario = Boolean(snap.dirtyInventario);
  state.dirtyProyectos = snap.dirtyProyectos || {};
  state.pendingReview = snap.pendingReview || null;
}

export function fotoUrl(path) {
  return state.fotosUrls[path] || '';
}

export async function ensureFoto(path) {
  if (!path) return '';
  if (state.fotosUrls[path]) return state.fotosUrls[path];
  let blob = await loadFoto(path);
  if (!blob && !state.demo && state.token) {
    try {
      const remote = await getBinaryFile(state.token, path);
      if (remote?.bytes) {
        blob = new Blob([remote.bytes], { type: 'image/jpeg' });
        await saveFoto(path, blob);
      }
    } catch (err) {
      state.syncError = err.message;
    }
  }
  if (!blob) return '';
  const url = URL.createObjectURL(blob);
  state.fotosUrls[path] = url;
  return url;
}

export async function rememberFoto(path, blob) {
  await saveFoto(path, blob);
  if (state.fotosUrls[path]) URL.revokeObjectURL(state.fotosUrls[path]);
  state.fotosUrls[path] = URL.createObjectURL(blob);
}

let syncTimer = null;
let pollTimer = null;

export function scheduleSync() {
  if (state.demo) {
    persistLocal();
    return;
  }
  state.syncStatus = 'pending';
  emit();
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    flushSync().catch((err) => {
      state.syncStatus = 'error';
      state.syncError = err.message;
      emit();
    });
  }, 700);
}

export async function flushSync() {
  if (state.demo || !state.token) {
    await persistLocal();
    return;
  }
  state.syncStatus = 'syncing';
  emit();
  try {
    if (state.dirtyInventario) {
      const written = await writeJsonWithRetry(
        state.token,
        'inventario.json',
        (remote) => documentoInventario(mergeInventario(state.inventario, remote, { deletedIds: state.deletedPaintIds })),
        { message: 'Actualiza inventario' },
      );
      state.inventario = sanitizeInventario(written.json);
      state.dirtyInventario = false;
      state.deletedPaintIds = [];
    }
    for (const id of Object.keys(state.dirtyProyectos)) {
      const local = state.proyectos[id];
      if (!local) continue;
      const written = await writeJsonWithRetry(
        state.token,
        `proyectos/${id}.json`,
        (remote) => documentoProyecto(mergeProyecto(local, remote)),
        { message: `Actualiza proyecto ${id}` },
      );
      state.proyectos[id] = sanitizeProyecto(written.json);
      delete state.dirtyProyectos[id];
    }
    await persistLocal();
    state.syncStatus = 'ok';
    state.syncError = '';
  } catch (err) {
    state.syncStatus = 'error';
    state.syncError = err.message;
    throw err;
  } finally {
    emit();
  }
}

export async function pullRemote() {
  if (state.demo || !state.token) return;
  const inv = await getJsonFile(state.token, 'inventario.json');
  if (inv?.json) {
    state.inventario = state.dirtyInventario
      ? mergeInventario(state.inventario, inv.json, { deletedIds: state.deletedPaintIds })
      : sanitizeInventario(inv.json);
  }
  const projFiles = await listDir(state.token, 'proyectos');
  for (const file of projFiles) {
    if (file.type !== 'file' || !file.name.endsWith('.json')) continue;
    const got = await getJsonFile(state.token, `proyectos/${file.name}`);
    const clean = sanitizeProyecto(got?.json);
    if (!clean) continue;
    const local = state.proyectos[clean.id];
    state.proyectos[clean.id] = state.dirtyProyectos[clean.id] && local
      ? mergeProyecto(local, clean)
      : clean;
  }
  const solFiles = await listDir(state.token, 'solicitudes');
  for (const file of solFiles) {
    if (file.type !== 'file' || !file.name.endsWith('.json')) continue;
    const got = await getJsonFile(state.token, `solicitudes/${file.name}`);
    const clean = sanitizeSolicitud(got?.json);
    if (clean) state.solicitudes[clean.id] = clean;
  }
  const respFiles = await listDir(state.token, 'respuestas');
  for (const file of respFiles) {
    if (file.type !== 'file' || !file.name.endsWith('.json')) continue;
    const got = await getJsonFile(state.token, `respuestas/${file.name}`);
    const clean = sanitizeRespuesta(got?.json);
    if (clean) state.respuestas[clean.solicitud_id] = clean;
  }
  state.lastPull = Date.now();
  await persistLocal();
  emit();
}

export function pendingSolicitudes() {
  return Object.values(state.solicitudes).filter((s) => !state.respuestas[s.id]);
}

export function hasPending() {
  return pendingSolicitudes().length > 0;
}

async function pollOnce() {
  if (!hasPending() || document.hidden) return;
  if (state.demo) {
    maybeFinishDemoRequests();
    return;
  }
  if (!state.token) return;
  let changed = false;
  for (const sol of pendingSolicitudes()) {
    try {
      const got = await getJsonFile(state.token, `respuestas/${sol.id}.json`);
      const clean = sanitizeRespuesta(got?.json);
      if (clean) {
        state.respuestas[clean.solicitud_id] = clean;
        changed = true;
      }
    } catch (err) {
      state.syncError = err.message;
    }
  }
  if (!changed) return;
  await persistLocal();
  emit();
}

export function startPolling() {
  stopPolling();
  if (!hasPending() || document.hidden) return;
  pollOnce();
  pollTimer = setInterval(() => {
    if (!hasPending() || document.hidden) {
      stopPolling();
      return;
    }
    pollOnce();
  }, pollMs());
}

export function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function maybeFinishDemoRequests() {
  const delay = window.__MINIATURAS_DEMO_DELAY_MS ?? 1800;
  if (window.__MINIATURAS_DEMO_HOLD) return;
  let changed = false;
  for (const sol of pendingSolicitudes()) {
    const age = Date.now() - Date.parse(sol.creada);
    if (age < delay) continue;
    if (sol.tipo === 'pinturas') {
      state.respuestas[sol.id] = sanitizeRespuesta({
        schema_version: 1,
        solicitud_id: sol.id,
        tipo: 'pinturas',
        creada: nowIso(),
        estado: 'ok',
        pinturas: demoClasificacion('fotos/demo-botes.jpg'),
      });
    } else {
      state.respuestas[sol.id] = sanitizeRespuesta(demoGuiaRespuesta(sol.id));
    }
    changed = true;
  }
  if (!changed) return;
  persistLocal();
  emit();
}

export async function uploadFotoThen(path, blob) {
  await rememberFoto(path, blob);
  if (state.demo || !state.token) {
    if (!navigator.onLine) {
      await enqueuePendingFoto(path, blob, 'Sin conexión');
    } else {
      await fotoQueue.remove(path);
      await refreshPendingFotos();
    }
    return;
  }
  try {
    const b64 = await blobToBase64(blob);
    await writeImmutable(state.token, path, b64, `Añade ${path}`);
    await fotoQueue.remove(path);
    await refreshPendingFotos();
  } catch (err) {
    if (isNetworkFailure(err)) {
      await enqueuePendingFoto(path, blob, err.message);
    }
    throw err;
  }
}

export async function uploadSolicitud(solicitud) {
  const clean = documentoSolicitud(solicitud);
  if (!clean) throw new Error('La solicitud no cumple el contrato.');
  state.solicitudes[clean.id] = clean;
  await persistLocal();
  emit();
  if (state.demo || !state.token) {
    startPolling();
    return clean;
  }
  const json = `${JSON.stringify(clean, null, 2)}\n`;
  const b64 = encodeBase64(new TextEncoder().encode(json));
  await writeImmutable(state.token, `solicitudes/${clean.id}.json`, b64, `Solicitud ${clean.id}`);
  startPolling();
  return clean;
}

export function saveInventarioLocal(pinturas, deletedIds = []) {
  state.inventario = {
    schema_version: 1,
    actualizado: nowIso(),
    pinturas,
  };
  state.deletedPaintIds = [...new Set([...state.deletedPaintIds, ...deletedIds])];
  state.dirtyInventario = true;
  scheduleSync();
  persistLocal();
  emit();
}

export function saveProyectoLocal(proyecto) {
  const clean = sanitizeProyecto({ ...proyecto, actualizado: nowIso() });
  if (!clean) throw new Error('El proyecto no es válido.');
  state.proyectos[clean.id] = clean;
  state.dirtyProyectos[clean.id] = true;
  scheduleSync();
  persistLocal();
  emit();
  return clean;
}

export async function connectWithToken(token) {
  const result = await validateToken(token);
  state.token = token.trim();
  state.demo = false;
  setDemoMode(false);
  setStoredToken(state.token);
  await restoreLocal();
  await pullRemote();
  startPolling();
  emit();
  return result;
}

export async function enterDemo() {
  state.demo = true;
  state.token = '';
  setDemoMode(true);
  clearStoredToken();
  await restoreLocal();
  const guiaDemo = state.respuestas['demo-sol-guia'];
  const demoAntigua = !guiaDemo?.pasos?.some((paso) => paso.id === 'paso-borde-escudo');
  if (!state.inventario.pinturas.length || demoAntigua) {
    await seedDemoPhotos(saveFoto);
    state.inventario = demoInventario();
    const proyecto = demoProyectoListo();
    const solicitud = demoSolicitudGuia();
    state.proyectos = { [proyecto.id]: proyecto };
    state.solicitudes = { [solicitud.id]: solicitud };
    state.respuestas = { [solicitud.id]: sanitizeRespuesta(demoGuiaRespuesta(solicitud.id)) };
    await persistLocal();
  }
  await ensureFoto('fotos/demo-frontal.jpg');
  await ensureFoto('fotos/demo-trasera.jpg');
  await ensureFoto('fotos/demo-botes.jpg');
  emit();
}

export async function disconnect() {
  stopPolling();
  state.token = '';
  state.demo = false;
  clearStoredToken();
  setDemoMode(false);
  emit();
}

export async function bootStore() {
  state.demo = isDemoMode();
  state.token = getStoredToken();
  if (state.demo) {
    await enterDemo();
  } else if (state.token) {
    await restoreLocal();
    try {
      await pullRemote();
    } catch (err) {
      state.syncError = err.message;
    }
    startPolling();
  }
  await refreshPendingFotos();
  state.ready = true;
  emit();
  flushFotoQueue({ force: true }).catch(() => {});
}

export function waitTooLongMs() {
  return window.__MINIATURAS_ESPERA_MS ?? WAIT_TOO_LONG_MS;
}

export function isWaitTooLong(solicitud) {
  if (!solicitud?.creada) return false;
  return Date.now() - Date.parse(solicitud.creada) > waitTooLongMs();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopPolling();
  else {
    startPolling();
    flushFotoQueue().catch(() => {});
  }
});

window.addEventListener('online', () => {
  flushFotoQueue({ force: true }).catch(() => {});
});
