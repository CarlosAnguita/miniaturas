import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_MS,
  createFotoQueue,
  createMemoryFotoStorage,
  documentosDeEnvio,
  ejecutarEnvio,
  isRetryableSendError,
  nextBackoffMs,
} from '../../src/lib/photo-queue.js';

function blobOf(text) {
  return new Blob([text], { type: 'image/jpeg' });
}

function envio(id = 'sol-envio-1') {
  return {
    id,
    mode: 'live',
    fotos: [
      { path: 'fotos/foto-aaa.jpg', blob: blobOf('a') },
      { path: 'fotos/foto-bbb.jpg', blob: blobOf('b') },
    ],
    proyecto: { id: 'proy-1' },
    solicitud: { id, tipo: 'guia' },
  };
}

test('el backoff crece y se queda en el tope', () => {
  assert.equal(nextBackoffMs(1), BACKOFF_BASE_MS);
  assert.equal(nextBackoffMs(2), BACKOFF_BASE_MS * 2);
  assert.equal(nextBackoffMs(3), BACKOFF_BASE_MS * 4);
  assert.equal(nextBackoffMs(20), BACKOFF_MAX_MS);
});

test('la cola de envíos persiste y sobrevive a reabrirla', async () => {
  const disk = new Map();
  const first = createFotoQueue(createMemoryFotoStorage(disk));
  await first.enqueue(envio());
  assert.equal(await first.count(), 1);

  const reopened = createFotoQueue(createMemoryFotoStorage(disk));
  const items = await reopened.list();
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'sol-envio-1');
  assert.equal(items[0].fotos.length, 2);
  assert.equal(await items[0].fotos[0].blob.text(), 'a');
  assert.equal(items[0].solicitud.id, 'sol-envio-1');
});

test('el envío sube fotos, luego proyecto y la solicitud la última', async () => {
  const orden = [];
  await ejecutarEnvio(envio(), {
    putFoto: async (foto) => { orden.push(foto.path); },
    putProyecto: async (proyecto) => { orden.push(`proyecto:${proyecto.id}`); },
    putSolicitud: async (sol) => { orden.push(`solicitud:${sol.id}`); },
  });
  assert.deepEqual(orden, [
    'fotos/foto-aaa.jpg',
    'fotos/foto-bbb.jpg',
    'proyecto:proy-1',
    'solicitud:sol-envio-1',
  ]);
});

test('si la subida funciona, el envío sale de la cola', async () => {
  const queue = createFotoQueue(createMemoryFotoStorage());
  await queue.enqueue(envio('sol-ok'));
  const result = await queue.flush({
    force: true,
    upload: async () => {},
  });
  assert.equal(result.uploaded, 1);
  assert.equal(await queue.count(), 0);
});

test('si la red falla, el envío sigue pendiente y aplaza el reintento', async () => {
  let now = 1_000_000;
  const queue = createFotoQueue(createMemoryFotoStorage(), { now: () => now });
  await queue.enqueue(envio('sol-falla'));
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

test('un envío demo no se acepta en modo real y no se borra', async () => {
  const queue = createFotoQueue(createMemoryFotoStorage());
  await queue.enqueue({ ...envio('sol-demo'), mode: 'demo' });
  const result = await queue.flush({
    force: true,
    accept: (item) => item.mode === 'live',
    upload: async () => {
      throw new Error('no debe subir un envío demo');
    },
  });
  assert.equal(result.skipped, 1);
  assert.equal(result.uploaded, 0);
  assert.equal(await queue.count(), 1);
});

test('reencolar el mismo id no duplica el envío', async () => {
  const queue = createFotoQueue(createMemoryFotoStorage());
  await queue.enqueue(envio('sol-misma'));
  await queue.enqueue({ ...envio('sol-misma'), lastError: 'otra vez' });
  assert.equal(await queue.count(), 1);
});

test('un error no reintentable bloquea el reintento automático', async () => {
  const queue = createFotoQueue(createMemoryFotoStorage());
  await queue.enqueue(envio('sol-auth'));
  const failed = await queue.flush({
    force: true,
    block: () => true,
    upload: async () => {
      throw new Error('El token no es válido o ha caducado. Crea uno nuevo y pégalo otra vez.');
    },
  });
  assert.equal(failed.failed, 1);
  const [item] = await queue.list();
  assert.equal(item.blocked, true);
  assert.match(item.lastError, /token/);

  let called = 0;
  const skipped = await queue.flush({
    force: false,
    upload: async () => { called += 1; },
  });
  assert.equal(called, 0);
  assert.equal(skipped.skipped, 1);
  assert.equal(await queue.count(), 1);

  const manual = await queue.flush({
    force: true,
    upload: async () => { called += 1; },
  });
  assert.equal(manual.uploaded, 1);
  assert.equal(await queue.count(), 0);
});

test('red, 429 y 5xx se consideran reintentables', () => {
  assert.equal(isRetryableSendError({ code: 'network', status: 0 }), true);
  assert.equal(isRetryableSendError({ code: 'rate', status: 403 }), true);
  assert.equal(isRetryableSendError({ status: 503 }), true);
  assert.equal(isRetryableSendError({ status: 429 }), true);
  assert.equal(isRetryableSendError({ code: 'auth', status: 401 }), false);
});

test('no se encola un envío que no cumple el contrato', () => {
  assert.throws(
    () => documentosDeEnvio({ solicitud: { id: 'x', tipo: 'pinturas', fotos: [] } }),
    /solicitud no cumple el contrato/,
  );
  assert.throws(
    () => documentosDeEnvio({
      solicitud: {
        schema_version: 1,
        id: 'sol-ok-1',
        tipo: 'pinturas',
        creada: '2026-12-29T12:00:00Z',
        inventario: [],
        fotos: ['fotos/foto-aaa.jpg'],
      },
      proyecto: { id: 'proy-1' },
    }),
    /proyecto no cumple el contrato/,
  );
  const ok = documentosDeEnvio({
    solicitud: {
      schema_version: 1,
      id: 'sol-ok-1',
      tipo: 'pinturas',
      creada: '2026-12-29T12:00:00Z',
      inventario: [],
      fotos: ['fotos/foto-aaa.jpg'],
    },
  });
  assert.equal(ok.solicitud.id, 'sol-ok-1');
  assert.equal(ok.proyecto, null);
});
