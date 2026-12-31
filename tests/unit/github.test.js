import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getBinaryFile, getJsonFile, listDir, validateToken, writeJsonWithRetry } from '../../src/lib/github.js';
import { mergeInventario } from '../../src/lib/merge.js';

test('lista carpetas que solo tienen .gitkeep como vacías de datos', async () => {
  globalThis.fetch = async (url) => {
    assert.equal(String(url).includes('Cache-Control'), false);
    if (String(url).endsWith('/contents/proyectos')) {
      return new Response(JSON.stringify([
        { name: '.gitkeep', path: 'proyectos/.gitkeep', type: 'file', sha: 'a' },
      ]), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };
  const items = await listDir('tok', 'proyectos');
  assert.deepEqual(items, []);
});

test('una respuesta pendiente devuelve 404 sin romper', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
  const got = await getJsonFile('tok', 'respuestas/sol-pendiente.json');
  assert.equal(got, null);
});

test('lee fotos como binario', async () => {
  const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]);
  globalThis.fetch = async (url, options) => {
    assert.equal(options.cache, 'no-store');
    assert.match(options.headers.Accept, /raw/);
    return new Response(jpeg, { status: 200 });
  };
  const got = await getBinaryFile('tok', 'fotos/orco-frontal.jpg');
  assert.equal(got.bytes[0], 0xff);
  assert.equal(got.bytes.length, 4);
});

test('el límite de peticiones muestra un error claro', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'API rate limit exceeded' }), { status: 403 });
  await assert.rejects(() => validateToken('tok'), /limitado/);
});

test('un conflicto entre dos dispositivos se fusiona y reintenta', async () => {
  let puts = 0;
  let remote = {
    schema_version: 1,
    actualizado: '2026-03-12T10:00:00+01:00',
    pinturas: [{ id: 'rojo-base-01', nombre: 'Rojo forja', color: '#8b1e1e', tipo: 'acrilica' }],
  };
  let sha = 'sha-1';
  globalThis.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    if (method === 'GET') {
      return new Response(JSON.stringify({
        sha,
        encoding: 'base64',
        content: Buffer.from(`${JSON.stringify(remote)}\n`).toString('base64'),
      }), { status: 200 });
    }
    puts += 1;
    if (puts === 1) {
      remote = {
        schema_version: 1,
        actualizado: '2026-03-12T11:00:00+01:00',
        pinturas: [
          { id: 'rojo-base-01', nombre: 'Rojo forja', color: '#8b1e1e', tipo: 'acrilica' },
          { id: 'piel-media-01', nombre: 'Piel media', color: '#c48a62', tipo: 'acrilica' },
        ],
      };
      sha = 'sha-2';
      return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
    }
    const body = JSON.parse(options.body);
    assert.equal(body.sha, 'sha-2');
    return new Response(JSON.stringify({ content: { sha: 'sha-3' } }), { status: 200 });
  };

  const result = await writeJsonWithRetry('tok', 'inventario.json', (actual) =>
    mergeInventario(
      {
        schema_version: 1,
        actualizado: '2026-03-12T12:00:00+01:00',
        pinturas: [{ id: 'plata-01', nombre: 'Plata vieja', color: '#b0b4b8', tipo: 'metalica' }],
      },
      actual,
      { dirtyIds: ['plata-01'] },
    ),
  );
  assert.equal(puts, 2);
  assert.ok(result.json.pinturas.some((p) => p.id === 'piel-media-01'));
  assert.ok(result.json.pinturas.some((p) => p.id === 'plata-01'));
});
