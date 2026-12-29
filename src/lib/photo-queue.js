export const BACKOFF_BASE_MS = 2000;
export const BACKOFF_MAX_MS = 60_000;

export function nextBackoffMs(attempts) {
  const n = Math.max(1, Number(attempts) || 1);
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * (2 ** (n - 1)));
}

export function createMemoryFotoStorage(seed = new Map()) {
  const map = seed;
  return {
    async put(item) {
      map.set(item.path, { ...item });
    },
    async get(path) {
      const item = map.get(path);
      return item ? { ...item } : null;
    },
    async getAll() {
      return [...map.values()].map((item) => ({ ...item }));
    },
    async delete(path) {
      map.delete(path);
    },
    _map: map,
  };
}

export function createFotoQueue(storage, { now = () => Date.now() } = {}) {
  async function enqueue({ path, blob, error = '' }) {
    if (!path || !blob) throw new Error('Falta la foto pendiente.');
    const prev = await storage.get(path);
    const item = {
      path,
      blob,
      createdAt: prev?.createdAt || now(),
      attempts: prev?.attempts || 0,
      nextRetryAt: now(),
      lastError: error || prev?.lastError || '',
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

  async function remove(path) {
    await storage.delete(path);
  }

  async function flush({ upload, force = false } = {}) {
    if (typeof upload !== 'function') throw new Error('Falta la función de subida.');
    const items = await list();
    const t = now();
    let uploaded = 0;
    let failed = 0;
    for (const item of items) {
      if (!force && item.nextRetryAt && item.nextRetryAt > t) continue;
      try {
        await upload(item);
        await storage.delete(item.path);
        uploaded += 1;
      } catch (err) {
        const attempts = (item.attempts || 0) + 1;
        await storage.put({
          ...item,
          attempts,
          nextRetryAt: now() + nextBackoffMs(attempts),
          lastError: err?.message || 'No se ha podido subir la foto.',
        });
        failed += 1;
      }
    }
    return { uploaded, failed, remaining: await count() };
  }

  async function msUntilNextRetry() {
    const items = await list();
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
