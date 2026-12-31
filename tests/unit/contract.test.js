import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sanitizeInventario,
  sanitizePasoPintura,
  sanitizeRespuesta,
  sanitizeSolicitud,
  possibleDuplicate,
  zonasConAjustes,
} from '../../src/lib/contract.js';
import { azimutEnVista, puntoLuz } from '../../src/lib/light.js';
import { mergeInventario, mergeProyecto } from '../../src/lib/merge.js';
import { githubHeaders, writeJsonWithRetry } from '../../src/lib/github.js';
import { makeId } from '../../src/lib/ids.js';

test('los ids generados cumplen el contrato', () => {
  const id = makeId('proy');
  assert.match(id, /^[a-z0-9-]{3,64}$/);
});

test('el inventario ignora pinturas sin color válido y conserva gama y campos desconocidos', () => {
  const inv = sanitizeInventario({
    schema_version: 1,
    actualizado: '2026-01-01T00:00:00.000Z',
    extra: true,
    pinturas: [
      { id: 'pintura-ok', nombre: 'Verde', color: '#2F5D50', tipo: 'acrilica', gama: 'base', raro: 1 },
      { id: 'mala', nombre: 'X', color: 'rojo', tipo: 'acrilica' },
    ],
  });
  assert.equal(inv.pinturas.length, 1);
  assert.equal(inv.pinturas[0].color, '#2f5d50');
  assert.equal(inv.pinturas[0].gama, 'base');
  assert.equal(inv.pinturas[0].raro, 1);
  assert.equal(inv.extra, undefined);
});

test('partes vacías exigen resultado y nota y se marcan como faltantes', () => {
  assert.equal(sanitizePasoPintura({ partes: [] }), null);
  assert.equal(sanitizePasoPintura({ partes: [], resultado: '#6b3a6e' }), null);
  const mix = sanitizePasoPintura({
    partes: [],
    resultado: '#6b3a6e',
    nota: 'Hace falta un violeta medio.',
  });
  assert.deepEqual(mix.partes, []);
  assert.equal(mix.resultado, '#6b3a6e');
  assert.equal(mix.falta, true);
});

test('una respuesta de guía con pintura faltante se acepta e ignora campos extra', () => {
  const resp = sanitizeRespuesta({
    schema_version: 1,
    solicitud_id: 'demo-sol-guia',
    tipo: 'guia',
    creada: '2026-01-01T00:00:00.000Z',
    estado: 'ok',
    campo_raro: 'ignorar',
    resumen: 'Resumen',
    esquema: { explicacion: 'Explicación', colores: [{ rol: 'dominante', color: '#2f5d50', nombre: 'Verde' }] },
    zonas: [{ id: 'zona-capa', nombre: 'Capa', material: 'tela', formas: [{ vista: 'frontal', tipo: 'elipse', cx: 0.5, cy: 0.5, rx: 0.1, ry: 0.1 }] }],
    mapa_luz: { nota: 'Aprox', luces: [], sombras: [] },
    avisos: [{ falta: 'Violeta', alternativa: 'Mezcla' }],
    pasos: [{
      id: 'paso-forro',
      fase: 'base',
      titulo: 'Forro',
      zonas: ['zona-capa'],
      pinturas: [{ partes: [], resultado: '#6b3a6e', nota: 'Hace falta un violeta medio.' }],
      donde: 'Forro',
      como: 'Capas finas',
      para_que: 'Contraste',
      error_tipico: 'Usar verde',
      arreglo: 'Cubrir',
      cuando_parar: 'Cuando cubra',
    }],
  });
  assert.equal(resp.estado, 'ok');
  assert.equal(resp.pasos[0].pinturas[0].partes.length, 0);
  assert.equal(resp.pasos[0].pinturas[0].nota.includes('violeta'), true);
  assert.equal(resp.campo_raro, undefined);
});

test('una respuesta de error exige mensaje', () => {
  assert.equal(sanitizeRespuesta({
    schema_version: 1,
    solicitud_id: 'sol-error',
    tipo: 'guia',
    creada: '2026-01-01T00:00:00.000Z',
    estado: 'error',
  }), null);
  const err = sanitizeRespuesta({
    schema_version: 1,
    solicitud_id: 'sol-error',
    tipo: 'guia',
    creada: '2026-01-01T00:00:00.000Z',
    estado: 'error',
    mensaje: 'No se ve la foto frontal.',
  });
  assert.equal(err.mensaje, 'No se ve la foto frontal.');
});

test('la solicitud de guía conserva notas, luz y revisión', () => {
  const sol = sanitizeSolicitud({
    schema_version: 1,
    id: 'sol-guia-1',
    tipo: 'guia',
    creada: '2026-01-01T00:00:00.000Z',
    inventario: [{ id: 'pintura-ok', nombre: 'Verde', color: '#2f5d50', tipo: 'acrilica' }],
    proyecto_id: 'proy-1',
    nombre: 'Guerrero',
    fotos: { frontal: 'fotos/foto-a.jpg' },
    esquema: { colores: [], pide_propuesta: true },
    luz: { azimut: 45, elevacion: 45, atajo: 'tres_cuartos', temperatura: 'neutra' },
    notas: 'Pieza de vitrina, bosque húmedo.',
    revision_de: 'sol-guia-0',
    cambios: 'Aclara el escudo',
    zonas_corregidas: [{ id: 'zona-capa', nombre: 'Capa', material: 'tela', formas: [] }],
  });
  assert.equal(sol.notas.includes('vitrina'), true);
  assert.equal(sol.revision_de, 'sol-guia-0');
  assert.equal(sol.luz.atajo, 'tres_cuartos');
});

test('en la foto trasera se invierte el azimut', () => {
  assert.equal(azimutEnVista(90, 'frontal'), 90);
  assert.equal(azimutEnVista(90, 'trasera'), 270);
  const front = puntoLuz(90, 20, 'frontal');
  const back = puntoLuz(90, 20, 'trasera');
  assert.ok(front.x > 0.5);
  assert.ok(back.x < 0.5);
});

test('detecta duplicados por nombre y color', () => {
  const dup = possibleDuplicate(
    { nombre: 'Verde bosque', marca: 'Ejemplo', color: '#2f5d50' },
    [{ id: 'demo-verde-base', nombre: 'Verde bosque', marca: 'Ejemplo', color: '#2f5d50', tipo: 'acrilica' }],
  );
  assert.equal(dup.id, 'demo-verde-base');
});

test('los ajustes de zona cambian nombre y formas', () => {
  const zonas = zonasConAjustes(
    [{ id: 'zona-capa', nombre: 'Capa', material: 'tela', formas: [] }],
    { 'zona-capa': { nombre: 'Manto' } },
  );
  assert.equal(zonas[0].nombre, 'Manto');
});

test('fusiona inventario y une pasos hechos', () => {
  const merged = mergeInventario(
    {
      schema_version: 1,
      actualizado: '2026-02-01T00:00:00.000Z',
      pinturas: [{ id: 'pintura-a', nombre: 'Local', color: '#111111', tipo: 'acrilica' }],
    },
    {
      schema_version: 1,
      actualizado: '2026-01-01T00:00:00.000Z',
      pinturas: [{ id: 'pintura-b', nombre: 'Remota', color: '#222222', tipo: 'lavado' }],
    },
    { dirtyIds: ['pintura-a'] },
  );
  assert.equal(merged.pinturas.length, 2);
  const proy = mergeProyecto(
    {
      schema_version: 1,
      id: 'proy-1',
      nombre: 'A',
      creado: '2026-01-01T00:00:00.000Z',
      actualizado: '2026-02-01T00:00:00.000Z',
      fotos: { frontal: 'fotos/foto-a.jpg' },
      pasos_hechos: ['paso-1'],
    },
    {
      schema_version: 1,
      id: 'proy-1',
      nombre: 'A',
      creado: '2026-01-01T00:00:00.000Z',
      actualizado: '2026-01-15T00:00:00.000Z',
      fotos: { frontal: 'fotos/foto-a.jpg' },
      pasos_hechos: ['paso-2'],
    },
  );
  assert.deepEqual(proy.pasos_hechos.sort(), ['paso-1', 'paso-2']);
});

test('las cabeceras de GitHub no incluyen Cache-Control ni Pragma', () => {
  const headers = githubHeaders('tok');
  const keys = Object.keys(headers).map((k) => k.toLowerCase());
  assert.equal(keys.includes('cache-control'), false);
  assert.equal(keys.includes('pragma'), false);
  assert.equal(headers.Authorization, 'Bearer tok');
});

test('reintenta un 409 fusionando el remoto', async () => {
  let puts = 0;
  const files = {
    json: { schema_version: 1, actualizado: '2026-01-01T00:00:00.000Z', pinturas: [] },
    sha: 'sha-1',
  };
  globalThis.fetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    assert.equal(options.cache, 'no-store');
    const headerKeys = Object.keys(options.headers || {}).map((k) => k.toLowerCase());
    assert.equal(headerKeys.includes('cache-control'), false);
    assert.equal(headerKeys.includes('pragma'), false);
    if (method === 'GET') {
      const content = Buffer.from(`${JSON.stringify(files.json)}\n`).toString('base64');
      return new Response(JSON.stringify({ sha: files.sha, content, encoding: 'base64' }), { status: 200 });
    }
    puts += 1;
    if (puts === 1) {
      files.sha = 'sha-2';
      files.json = {
        schema_version: 1,
        actualizado: '2026-01-02T00:00:00.000Z',
        pinturas: [{ id: 'pintura-b', nombre: 'Remota', color: '#222222', tipo: 'otra' }],
      };
      return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
    }
    const body = JSON.parse(options.body);
    assert.equal(body.sha, 'sha-2');
    return new Response(JSON.stringify({ content: { sha: 'sha-3' } }), { status: 200 });
  };

  const result = await writeJsonWithRetry('tok', 'inventario.json', (remote) =>
    mergeInventario(
      {
        schema_version: 1,
        actualizado: '2026-01-03T00:00:00.000Z',
        pinturas: [{ id: 'pintura-a', nombre: 'Local', color: '#111111', tipo: 'acrilica' }],
      },
      remote,
      { dirtyIds: ['pintura-a'] },
    ),
  );
  assert.equal(puts, 2);
  assert.equal(result.json.pinturas.length, 2);
});
