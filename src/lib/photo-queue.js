import { documentoProyecto, documentoSolicitud } from './contract.js';

export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_MAX_MS = 60_000;

export function documentosDeEnvio(entry) {
  const solicitud = documentoSolicitud(entry?.solicitud);
  if (!solicitud) throw new Error('La solicitud no cumple el contrato.');
  let proyecto = null;
  if (entry?.proyecto) {
    proyecto = documentoProyecto(entry.proyecto);
    if (!proyecto) throw new Error('El proyecto no cumple el contrato.');
  }
  return { solicitud, proyecto };
}

export function nextBackoffMs(attempts) {
  const n = Math.max(1, Number(attempts) || 1);
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * (2 ** (n - 1)));
}

export function createMemoryFotoStorage(seed = new Map()) {
  const map = seed;
  return {
    async put(item) {
      map.set(item.id, { ...item });
    },
    async get(id) {
      const item = map.get(id);
      return item ? { ...item } : null;
    },
    async getAll() {
      return [...map.values()].map((item) => ({ ...item }));
    },
    async delete(id) {
      map.delete(id);
    },
    _map: map,
  };
}

export function createFotoQueue(storage, { now = () => Date.now() } = {}) {
  async function enqueue(entry) {
    if (!entry?.id) throw new Error('Falta el envío pendiente.');
    const prev = await storage.get(entry.id);
    const item = {
      ...entry,
      createdAt: prev?.createdAt || entry.createdAt || now(),
      attempts: prev?.attempts || 0,
      nextRetryAt: now(),
      lastError: entry.lastError || prev?.lastError || '',
    };
    await storage.put(item);
    return item;
  }

  async function list() {
    const items = await storage.getAll();
    return items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  async function count() {
    return (await storage.getAll()).length;
  }

  async function remove(id) {
    await storage.delete(id);
  }

  async function flush({ upload, force = false, accept = () => true, block = () => false } = {}) {
    if (typeof upload !== 'function') throw new Error('Falta la función de subida.');
    const items = await list();
    const t = now();
    let uploaded = 0;
    let failed = 0;
    let skipped = 0;
    for (const item of items) {
      if (!accept(item)) {
        skipped += 1;
        continue;
      }
      if (!force && item.blocked) {
        skipped += 1;
        continue;
      }
      if (!force && item.nextRetryAt && item.nextRetryAt > t) continue;
      try {
        await upload(item);
        await storage.delete(item.id);
        uploaded += 1;
      } catch (err) {
        const attempts = (item.attempts || 0) + 1;
        const blocked = Boolean(block(err));
        await storage.put({
          ...item,
          attempts,
          blocked,
          nextRetryAt: blocked ? now() : now() + nextBackoffMs(attempts),
          lastError: err?.message || 'No se ha podido enviar.',
        });
        failed += 1;
      }
    }
    return { uploaded, failed, skipped, remaining: await count() };
  }

  async function msUntilNextRetry(accept = () => true) {
    const items = (await list()).filter((item) => accept(item) && !item.blocked);
    if (!items.length) return null;
    const t = now();
    let min = Infinity;
    for (const item of items) {
      const wait = Math.max(0, (item.nextRetryAt || 0) - t);
      if (wait < min) min = wait;
    }
    return Number.isFinite(min) ? min : 0;
  }

  return { enqueue, list, count, remove, flush, msUntilNextRetry };
}

export function isRetryableSendError(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err) return false;
  if (err.code === 'network' || err.code === 'rate') return true;
  const status = Number(err.status) || 0;
  if (status === 429 || status >= 500) return true;
  const msg = String(err.message || '');
  return /conexión|network|failed to fetch|offline|limitado/i.test(msg);
}

export async function ejecutarEnvio(entry, api) {
  for (const foto of entry.fotos || []) {
    await api.putFoto(foto);
  }
  if (entry.proyecto) await api.putProyecto(entry.proyecto);
  await api.putSolicitud(entry.solicitud);
}
