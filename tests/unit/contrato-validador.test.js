import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  documentoInventario,
  documentoProyecto,
  documentoSolicitud,
  sanitizeRespuesta,
} from '../../src/lib/contract.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/contrato');
const ejemplos = path.join(raiz, 'ejemplos');

function validar(file, extra = []) {
  const result = spawnSync('python3', ['herramientas/validar.py', '--raiz', raiz, file, ...extra], {
    cwd: raiz,
    encoding: 'utf8',
  });
  return result;
}

function ejemplo(name) {
  return JSON.parse(readFileSync(path.join(ejemplos, name), 'utf8'));
}

test('los ejemplos oficiales pasan el validador', () => {
  const result = spawnSync('python3', ['herramientas/validar.py', '--raiz', raiz, '--ejemplos'], {
    cwd: raiz,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
});

test('la app acepta y conserva los ejemplos de respuesta', () => {
  for (const name of ['respuesta-pinturas.json', 'respuesta-guia.json', 'respuesta-guia-revision.json', 'respuesta-error.json']) {
    const raw = ejemplo(name);
    const clean = sanitizeRespuesta({ ...raw, campo_extra: true, nota_nula: null });
    assert.ok(clean, name);
    assert.equal(clean.solicitud_id, raw.solicitud_id);
    if (raw.estado === 'error') assert.equal(clean.mensaje, raw.mensaje);
    if (raw.tipo === 'guia' && raw.estado === 'ok') {
      assert.ok(clean.pasos.length >= 1);
      assert.ok(clean.resumen);
    }
    if (raw.tipo === 'pinturas') assert.ok(clean.pinturas.length >= 1);
  }
});

test('sanea azimut no entero, coordenadas fuera de rango, vacíos y nulos', () => {
  const sol = documentoSolicitud({
    ...ejemplo('solicitud-guia.json'),
    luz: { azimut: 45.6, elevacion: 45, temperatura: 'neutra' },
    foco: { vista: 'frontal', punto: [1.4, -0.2] },
    notas: '',
    marcas: [{ vista: 'frontal', punto: [0.2, 0.3], texto: '   ' }],
    extra: 'no',
  });
  assert.equal(Number.isInteger(sol.luz.azimut), true);
  assert.deepEqual(sol.foco.punto, [1, 0]);
  assert.equal(sol.notas, undefined);
  assert.equal(sol.marcas, undefined);

  const resp = sanitizeRespuesta({
    ...ejemplo('respuesta-guia.json'),
    foco: { vista: 'frontal', punto: [-1, 2], explicacion: 'Fuera de rango' },
    zonas: [{
      id: 'zona-piel',
      nombre: 'Piel',
      material: 'piel',
      formas: [{ vista: 'frontal', tipo: 'elipse', cx: 1.5, cy: -0.2, rx: 0.1, ry: 0.1 }],
    }],
  });
  assert.deepEqual(resp.foco.punto, [0, 1]);
  assert.equal(resp.zonas[0].formas[0].cx, 1);
  assert.equal(resp.zonas[0].formas[0].cy, 0);
});

test('lo que serializa la app pasa validar.py', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'miniaturas-'));
  mkdirSync(path.join(dir, 'proyectos'));
  mkdirSync(path.join(dir, 'solicitudes'));
  const inv = documentoInventario({
    ...ejemplo('inventario.json'),
    extra: true,
    pinturas: [
      ...ejemplo('inventario.json').pinturas,
      { id: 'sin-marca', nombre: 'Hueso', marca: '', color: '#E6D3B0', tipo: 'acrilica', notas: null },
    ],
  });
  const proy = documentoProyecto({ ...ejemplo('proyecto.json'), extra: 1 });
  const pinturas = documentoSolicitud(ejemplo('solicitud-pinturas.json'));
  const guia = documentoSolicitud({
    ...ejemplo('solicitud-guia.json'),
    luz: { azimut: 314.7, elevacion: 45, atajo: 'tres_cuartos', temperatura: 'neutra' },
  });
  const revision = documentoSolicitud(ejemplo('solicitud-guia-revision.json'));

  const files = {
    'inventario.json': inv,
    'proyectos/proy-orco-01.json': proy,
    'solicitudes/sol-pinturas-ej.json': pinturas,
    'solicitudes/sol-guia-ejemplo.json': guia,
    'solicitudes/sol-guia-revision.json': revision,
  };
  for (const [rel, data] of Object.entries(files)) {
    const full = path.join(dir, rel);
    writeFileSync(full, `${JSON.stringify(data, null, 2)}\n`);
    const result = validar(full);
    assert.equal(result.status, 0, `${rel}\n${result.stderr}\n${result.stdout}`);
  }
});
