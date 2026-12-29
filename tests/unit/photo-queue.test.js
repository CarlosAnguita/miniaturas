import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  createFotoQueue,
  createMemoryFotoStorage,
  nextBackoffMs,
} from '../../src/lib/photo-queue.js';

function blobOf(text) {
  return new Blob([text], { type: 'image/jpeg' });
}

test('el backoff crece y se queda en el tope', () => {
  assert.equal(nextBackoffMs(1), BACKOFF_BASE_MS);
  assert.equal(nextBackoffMs(2), BACKOFF_BASE_MS * 2);
  assert.equal(nextBackoffMs(3), BACKOFF_BASE_MS * 4);
  assert.equal(nextBackoffMs(20), BACKOFF_MAX_MS);
});

test('la cola persiste en el almacén y sobrevive a reabrirla', async () => {
  const disk = new Map();
  const first = createFotoQueue(createMemoryFotoStorage(disk));
  await first.enqueue({ path: 'fotos/abc123.jpg', blob: blobOf('uno'), error: 'red' });
  assert.equal(await first.count(), 1);

  const reopened = createFotoQueue(createMemoryFotoStorage(disk));
  const items = await reopened.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].path, 'fotos/abc123.jpg');
  assert.equal(await items[0].blob.text(), 'uno');
});

test('si la subida funciona, la foto sale de la cola', async () => {
  const queue = createFotoQueue(createMemoryFotoStorage());
  await queue.enqueue({ path: 'fotos/ok-foto.jpg', blob: blobOf('ok') });
  const subidas = [];
  const result = await queue.flush({
    force: true,
    upload: async (item) => {
      subidas.push(item.path);
    },
  });
  assert.deepEqual(subidas, ['fotos/ok-foto.jpg']);
  assert.equal(result.uploaded, 1);
  assert.equal(result.remaining, 0);
  assert.equal(await queue.count(), 0);
});

test('si la red falla, la foto sigue pendiente y aplaza el reintento', async () => {
  let now = 1_000_000;
  const queue = createFotoQueue(createMemoryFotoStorage(), { now: () => now });
  await queue.enqueue({ path: 'fotos/falla.jpg', blob: blobOf('x') });
  const result = await queue.flush({
    force: true,
    upload: async () => {
      throw new Error('No hay conexión con GitHub. Comprueba la red e inténtalo de nuevo.');
    },
  });
  assert.equal(result.failed, 1);
  assert.equal(result.remaining, 1);
  const [item] = await queue.list();
  assert.equal(item.attempts, 1);
  assert.equal(item.nextRetryAt, now + nextBackoffMs(1));
  assert.match(item.lastError, /conexión/);

  const skipped = await queue.flush({
    force: false,
    upload: async () => {
      throw new Error('no debería reintentar aún');
    },
  });
  assert.equal(skipped.failed, 0);
  assert.equal(skipped.remaining, 1);

  now += nextBackoffMs(1);
  const recovered = await queue.flush({
    force: false,
    upload: async () => {},
  });
  assert.equal(recovered.uploaded, 1);
  assert.equal(await queue.count(), 0);
});

test('reencolar la misma ruta no duplica la foto pendiente', async () => {
  const queue = createFotoQueue(createMemoryFotoStorage());
  await queue.enqueue({ path: 'fotos/misma.jpg', blob: blobOf('a') });
  await queue.enqueue({ path: 'fotos/misma.jpg', blob: blobOf('b'), error: 'otra vez' });
  assert.equal(await queue.count(), 1);
  const [item] = await queue.list();
  assert.equal(await item.blob.text(), 'b');
});
