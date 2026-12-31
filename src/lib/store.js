import {
  emptyInventario,
  documentoInventario,
  documentoPintura,
  documentoProyecto,
  documentoSolicitud,
  sanitizeInventario,
  sanitizeProyecto,
  sanitizeRespuesta,
  sanitizeSolicitud,
} from './contract.js';
import {
  clearStoredToken,
  createIdbEnvioStorage,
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
  demoPaleta,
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
import { inventariosMismasPinturas, mergeInventario, mergeProyecto } from './merge.js';
import { sanitizePaleta } from './paleta.js';
import { blobToBase64 } from './photos.js';
import { createFotoQueue, documentosDeEnvio, ejecutarEnvio, isRetryableSendError } from './photo-queue.js';
import { clasificacionesPinturasPendientes } from './pinturas-pendientes.js';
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
  paleta: null,
  proyectos: {},
  solicitudes: {},
  respuestas: {},
  fotosUrls: {},
  deletedPaintIds: [],
  dirtyPaintIds: [],
  dirtyInventario: false,
  dirtyProyectos: {},
  syncStatus: 'idle',
  syncError: '',
  lastPull: 0,
  pendingReview: null,
  pendingFotos: 0,
  pendingEnvios: [],
  completedEnvios: [],
  resolvedPinturas: [],
};

const envioQueue = createFotoQueue(createIdbEnvioStorage());
let fotoFlushTimer = null;
let fotoFlushChain = Promise.resolve();

function currentMode() {
  return state.demo ? 'demo' : 'live';
}

function acceptCurrentMode(item) {
  return item?.mode === currentMode();
}

export async function refreshPendingFotos() {
  try {
    const items = (await envioQueue.list()).filter(acceptCurrentMode);
    state.pendingEnvios = items.map((item) => ({
      id: item.id,
      tipo: item.solicitud?.tipo || '',
      nombre: item.proyecto?.nombre || '',
      fotos: (item.fotos || []).length,
      createdAt: item.createdAt || 0,
      blocked: Boolean(item.blocked),
      lastError: item.lastError || '',
    }));
    state.pendingFotos = items.length;
  } catch {
    state.pendingEnvios = [];
    state.pendingFotos = 0;
  }
  return state.pendingFotos;
}

async function putFotoLive(foto) {
  await rememberFoto(foto.path, foto.blob);
  if (!state.token) throw new Error('Hace falta conectar este dispositivo para enviar.');
  const b64 = await blobToBase64(foto.blob);
  await writeImmutable(state.token, foto.path, b64, `Añade ${foto.path}`);
}

async function putProyectoLive(proyecto) {
  const clean = sanitizeProyecto({ ...proyecto, actualizado: nowIso() });
  if (!clean) throw new Error('El proyecto no es válido.');
  state.proyectos[clean.id] = clean;
  if (!state.token) throw new Error('Hace falta conectar este dispositivo para enviar.');
  const written = await writeJsonWithRetry(
    state.token,
    `proyectos/${clean.id}.json`,
    (remote) => documentoProyecto(mergeProyecto(clean, remote)),
    { message: `Actualiza proyecto ${clean.id}` },
  );
  state.proyectos[clean.id] = sanitizeProyecto(written.json);
  delete state.dirtyProyectos[clean.id];
  await persistLocal();
}

async function putSolicitudLive(solicitud) {
  const clean = documentoSolicitud(solicitud);
  if (!clean) throw new Error('La solicitud no cumple el contrato.');
  if (!state.token) throw new Error('Hace falta conectar este dispositivo para enviar.');
  const json = `${JSON.stringify(clean, null, 2)}\n`;
  const b64 = encodeBase64(new TextEncoder().encode(json));
  await writeImmutable(state.token, `solicitudes/${clean.id}.json`, b64, `Solicitud ${clean.id}`);
  state.solicitudes[clean.id] = clean;
  await persistLocal();
  startPolling();
}

async function completeDemoEnvio(entry) {
  if (!navigator.onLine) {
    throw new Error('No hay conexión. El envío se reintentará al volver.');
  }
  for (const foto of entry.fotos || []) await rememberFoto(foto.path, foto.blob);
  if (entry.proyecto) {
    const clean = sanitizeProyecto({ ...entry.proyecto, actualizado: nowIso() });
    if (clean) state.proyectos[clean.id] = clean;
  }
  const sol = documentoSolicitud(entry.solicitud);
  if (!sol) throw new Error('La solicitud no cumple el contrato.');
  state.solicitudes[sol.id] = sol;
  await persistLocal();
  startPolling();
}

async function uploadQueuedEnvio(entry) {
  if (entry.mode === 'demo') {
    if (!state.demo) throw new Error('Este envío de demostración no se sube a GitHub.');
    await completeDemoEnvio(entry);
    return;
  }
  if (entry.mode !== 'live') throw new Error('Envío no válido.');
  if (state.demo || !state.token) {
    throw new Error('Hace falta conectar este dispositivo para enviar.');
  }
  await ejecutarEnvio(entry, {
    putFoto: putFotoLive,
    putProyecto: putProyectoLive,
    putSolicitud: putSolicitudLive,
  });
}

export function flushFotoQueue({ force = false } = {}) {
  const run = fotoFlushChain.then(() => doFlushFotoQueue(force), () => doFlushFotoQueue(force));
  fotoFlushChain = run.catch(() => {});
  return run;
}

async function doFlushFotoQueue(force) {
  const before = state.pendingFotos;
  const beforeIds = state.pendingEnvios.map((item) => item.id).join(',');
  const result = await envioQueue.flush({
    upload: uploadQueuedEnvio,
    force,
    accept: acceptCurrentMode,
    block: (err) => !isRetryableSendError(err),
  });
  await refreshPendingFotos();
  const afterIds = state.pendingEnvios.map((item) => item.id).join(',');
  if (result.uploaded || result.failed || before !== state.pendingFotos || beforeIds !== afterIds) {
    if (result.uploaded) {
      state.completedEnvios = [...(state.completedEnvios || [])];
    }
    emit();
  }
  scheduleFotoFlush();
  return result;
}

export function scheduleFotoFlush() {
  clearTimeout(fotoFlushTimer);
  envioQueue.msUntilNextRetry(acceptCurrentMode).then((wait) => {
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

export async function discardPendingEnvio(id) {
  await envioQueue.remove(id);
  await refreshPendingFotos();
  emit();
}

export async function enqueueEnvio(entry) {
  const { solicitud, proyecto } = documentosDeEnvio(entry);
  const saved = await envioQueue.enqueue({
    ...entry,
    solicitud,
    proyecto,
    mode: currentMode(),
    createdAt: Date.now(),
    blocked: false,
  });
  await refreshPendingFotos();
  emit();
  scheduleFotoFlush();
  return saved;
}

export async function submitEnvio(entry) {
  await enqueueEnvio(entry);
  try {
    await flushFotoQueue({ force: true });
  } catch (err) {
    if (!isRetryableSendError(err)) throw err;
  }
  const still = (await envioQueue.list()).some((item) => item.id === entry.id && item.mode === currentMode());
  return { pending: still, id: entry.solicitud.id };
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
    paleta: state.paleta,
    proyectos: state.proyectos,
    solicitudes: state.solicitudes,
    respuestas: state.respuestas,
    deletedPaintIds: state.deletedPaintIds,
    dirtyPaintIds: state.dirtyPaintIds,
    dirtyInventario: state.dirtyInventario,
    dirtyProyectos: state.dirtyProyectos,
    pendingReview: state.pendingReview,
    resolvedPinturas: state.resolvedPinturas,
  });
}

async function restoreLocal() {
  const snap = await kvGet(snapshotKey());
  if (!snap) return;
  if (snap.inventario) state.inventario = sanitizeInventario(snap.inventario);
  state.paleta = snap.paleta ? sanitizePaleta(snap.paleta) : null;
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
  state.dirtyPaintIds = Array.isArray(snap.dirtyPaintIds)
    ? snap.dirtyPaintIds.filter((id) => typeof id === 'string')
    : [];
  state.dirtyInventario = Boolean(snap.dirtyInventario);
  if (state.dirtyInventario && !state.dirtyPaintIds.length && state.inventario?.pinturas?.length) {
    state.dirtyPaintIds = state.inventario.pinturas.map((p) => p.id);
  }
  state.dirtyProyectos = snap.dirtyProyectos || {};
  state.pendingReview = snap.pendingReview || null;
  state.resolvedPinturas = Array.isArray(snap.resolvedPinturas)
    ? snap.resolvedPinturas.filter((id) => typeof id === 'string')
    : [];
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

function opcionesMergeInventario() {
  return { deletedIds: state.deletedPaintIds, dirtyIds: state.dirtyPaintIds };
}

function limpiarSuciedadInventario() {
  state.dirtyInventario = false;
  state.deletedPaintIds = [];
  state.dirtyPaintIds = [];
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
      const current = await getJsonFile(state.token, 'inventario.json');
      const merged = documentoInventario(
        mergeInventario(state.inventario, current?.json, opcionesMergeInventario()),
      );
      const remotoIgual = current?.json && inventariosMismasPinturas(merged, current.json)
        && state.deletedPaintIds.every((id) => !(current.json.pinturas || []).some((p) => p.id === id));
      if (remotoIgual) {
        state.inventario = sanitizeInventario(current.json);
      } else {
        const written = await writeJsonWithRetry(
          state.token,
          'inventario.json',
          (remote) => documentoInventario(mergeInventario(state.inventario, remote, opcionesMergeInventario())),
          { message: 'Actualiza inventario' },
        );
        state.inventario = sanitizeInventario(written.json);
      }
      limpiarSuciedadInventario();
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
      ? mergeInventario(state.inventario, inv.json, opcionesMergeInventario())
      : sanitizeInventario(inv.json);
  }
  await pullPaleta();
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

export async function pullPaleta() {
  if (state.demo || !state.token) return state.paleta;
  try {
    const got = await getJsonFile(state.token, 'paleta.json');
    state.paleta = got?.json ? sanitizePaleta(got.json) : null;
  } catch (err) {
    if (err?.status !== 404) state.syncError = err.message;
  }
  return state.paleta;
}

export function pendingSolicitudes() {
  return Object.values(state.solicitudes).filter((s) => !state.respuestas[s.id]);
}

export function pendingPaletaSolicitudes() {
  const queued = (state.pendingEnvios || [])
    .filter((item) => item.tipo === 'paleta')
    .map((item) => ({ id: item.id, creada: item.createdAt ? new Date(item.createdAt).toISOString() : '' }));
  const sent = pendingSolicitudes().filter((s) => s.tipo === 'paleta');
  const seen = new Set(queued.map((item) => item.id));
  return [...queued, ...sent.filter((s) => !seen.has(s.id))];
}

export function pendingPinturasClasificaciones() {
  return clasificacionesPinturasPendientes({
    solicitudes: state.solicitudes,
    respuestas: state.respuestas,
    inventario: state.inventario.pinturas,
    resolvedIds: state.resolvedPinturas,
    pendingEnvios: state.pendingEnvios,
  });
}

export function resolvePinturasSolicitud(id) {
  if (!id || state.resolvedPinturas.includes(id)) return;
  state.resolvedPinturas = [...state.resolvedPinturas, id];
  persistLocal();
  emit();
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
        if (clean.tipo === 'paleta' && clean.estado === 'ok') {
          await pullPaleta();
        }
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
    } else if (sol.tipo === 'paleta') {
      state.paleta = sanitizePaleta(demoPaleta({
        inventarioActualizado: state.inventario.actualizado,
        solicitudId: sol.id,
      }));
      state.respuestas[sol.id] = sanitizeRespuesta({
        schema_version: 1,
        solicitud_id: sol.id,
        tipo: 'paleta',
        creada: nowIso(),
        estado: 'ok',
        mensaje: 'Paleta de ejemplo actualizada.',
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

function firmaPintura(pintura) {
  return JSON.stringify(documentoPintura(pintura));
}

export function saveInventarioLocal(pinturas, deletedIds = []) {
  const prev = new Map((state.inventario.pinturas || []).map((p) => [p.id, p]));
  const dirty = new Set(state.dirtyPaintIds || []);
  for (const pintura of pinturas) {
    const antes = prev.get(pintura.id);
    if (!antes || firmaPintura(antes) !== firmaPintura(pintura)) dirty.add(pintura.id);
  }
  for (const id of deletedIds) dirty.delete(id);
  state.inventario = sanitizeInventario({
    schema_version: 1,
    actualizado: nowIso(),
    pinturas,
  });
  state.deletedPaintIds = [...new Set([...state.deletedPaintIds, ...deletedIds])];
  state.dirtyPaintIds = [...dirty];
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
  await refreshPendingFotos();
  emit();
  flushFotoQueue({ force: true }).catch(() => {});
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
    state.paleta = sanitizePaleta(demoPaleta({ inventarioActualizado: state.inventario.actualizado }));
    const proyecto = demoProyectoListo();
    const solicitud = demoSolicitudGuia();
    state.proyectos = { [proyecto.id]: proyecto };
    state.solicitudes = { [solicitud.id]: solicitud };
    state.respuestas = { [solicitud.id]: sanitizeRespuesta(demoGuiaRespuesta(solicitud.id)) };
    await persistLocal();
  } else if (!state.paleta) {
    state.paleta = sanitizePaleta(demoPaleta({ inventarioActualizado: state.inventario.actualizado }));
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
