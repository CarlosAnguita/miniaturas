import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gamaDeducida, sanitizeRespuesta, sanitizeSolicitud } from '../../src/lib/contract.js';
import {
  familiaTono,
  agruparPinturasPaleta,
  ordenarPinturasPaleta,
  sanitizePaleta,
  inventarioCambioDesdePaleta,
} from '../../src/lib/paleta.js';
import { mergeInventario, inventariosMismasPinturas } from '../../src/lib/merge.js';
import { demoPaleta, demoInventario } from '../../src/lib/demo.js';

test('deduce la gama solo para mostrar', () => {
  assert.equal(gamaDeducida({ tipo: 'lavado' }), 'shade');
  assert.equal(gamaDeducida({ tipo: 'contrast' }), 'contrast');
  assert.equal(gamaDeducida({ tipo: 'imprimacion' }), 'imprimacion');
  assert.equal(gamaDeducida({ tipo: 'acrilica' }), '');
  assert.equal(gamaDeducida({ tipo: 'acrilica', gama: 'layer' }), 'layer');
});

test('clasifica familias de tono según saturación, marrones y rangos', () => {
  assert.equal(familiaTono('#9aa0a8'), 'neutros');
  assert.equal(familiaTono('#6b4a32'), 'marrones');
  assert.equal(familiaTono('#c49a7a'), 'marrones');
  assert.equal(familiaTono('#e6d3b0'), 'naranjas');
  assert.equal(familiaTono('#f2b80a'), 'amarillos');
  assert.equal(familiaTono('#ec6a14'), 'naranjas');
  assert.equal(familiaTono('#8c302a'), 'rojos');
  assert.equal(familiaTono('#e34c91'), 'rosas');
  assert.equal(familiaTono('#5a3a8c'), 'morados');
  assert.equal(familiaTono('#2d46a3'), 'azules');
  assert.equal(familiaTono('#2f5d50'), 'verdes');
});

test('agrupa por gama y ordena de oscuro a claro dentro de la familia', () => {
  const pinturas = [
    { id: 'p-luz', nombre: 'Verde hoja', color: '#6f9b6a', tipo: 'acrilica', gama: 'layer' },
    { id: 'p-base', nombre: 'Verde bosque', color: '#2f5d50', tipo: 'acrilica', gama: 'base' },
    { id: 'p-rojo', nombre: 'Rojo', color: '#8c302a', tipo: 'acrilica', gama: 'base' },
    { id: 'p-piel', nombre: 'Piel', color: '#c49a7a', tipo: 'acrilica', gama: 'base' },
    { id: 'p-metal', nombre: 'Acero', color: '#9aa0a8', tipo: 'metalica', gama: 'general' },
    { id: 'p-lavado', nombre: 'Lavado', color: '#5a4030', tipo: 'lavado' },
  ];
  const grupos = agruparPinturasPaleta(pinturas);
  assert.deepEqual(grupos.map((g) => g.gama), ['base', 'layer', 'shade', 'general']);
  assert.deepEqual(grupos[0].pinturas.map((p) => p.id), ['p-piel', 'p-rojo', 'p-base']);
  const orden = ordenarPinturasPaleta(pinturas).map((p) => p.id);
  assert.deepEqual(orden, ['p-piel', 'p-rojo', 'p-base', 'p-luz', 'p-lavado', 'p-metal']);
});

test('fusiona inventario por id, respeta lo remoto más reciente y conserva extras', () => {
  const merged = mergeInventario(
    {
      schema_version: 1,
      actualizado: '2026-02-01T00:00:00.000Z',
      pinturas: [
        { id: 'pintura-a', nombre: 'Local', color: '#111111', tipo: 'acrilica', gama: 'base', raro: 'local' },
        { id: 'pintura-c', nombre: 'Solo local', color: '#333333', tipo: 'otra' },
      ],
    },
    {
      schema_version: 1,
      actualizado: '2026-03-01T00:00:00.000Z',
      pinturas: [
        { id: 'pintura-a', nombre: 'Remota nueva', color: '#111111', tipo: 'acrilica', gama: 'layer', raro: 'remoto' },
        { id: 'pintura-b', nombre: 'Añadida', color: '#222222', tipo: 'lavado', gama: 'shade' },
      ],
    },
  );
  const byId = Object.fromEntries(merged.pinturas.map((p) => [p.id, p]));
  assert.equal(merged.pinturas.length, 3);
  assert.equal(byId['pintura-a'].nombre, 'Remota nueva');
  assert.equal(byId['pintura-a'].gama, 'layer');
  assert.equal(byId['pintura-a'].raro, 'remoto');
  assert.equal(byId['pintura-b'].gama, 'shade');
  assert.equal(byId['pintura-c'].nombre, 'Solo local');
});

test('si lo local es más reciente, gana la edición local y no pierde extras remotos de otras pinturas', () => {
  const merged = mergeInventario(
    {
      schema_version: 1,
      actualizado: '2026-04-01T00:00:00.000Z',
      pinturas: [{ id: 'pintura-a', nombre: 'Editada', color: '#111111', tipo: 'acrilica', gama: 'base' }],
    },
    {
      schema_version: 1,
      actualizado: '2026-03-01T00:00:00.000Z',
      pinturas: [
        { id: 'pintura-a', nombre: 'Vieja', color: '#111111', tipo: 'acrilica' },
        { id: 'pintura-b', nombre: 'Remota', color: '#222222', tipo: 'lavado', lote: 7 },
      ],
    },
  );
  const byId = Object.fromEntries(merged.pinturas.map((p) => [p.id, p]));
  assert.equal(byId['pintura-a'].nombre, 'Editada');
  assert.equal(byId['pintura-b'].lote, 7);
});

test('detecta inventarios equivalentes aunque cambie el orden', () => {
  const a = {
    pinturas: [
      { id: 'pintura-b', nombre: 'B', color: '#222222', tipo: 'otra' },
      { id: 'pintura-a', nombre: 'A', color: '#111111', tipo: 'acrilica', gama: 'base' },
    ],
  };
  const b = {
    pinturas: [
      { id: 'pintura-a', nombre: 'A', color: '#111111', tipo: 'acrilica', gama: 'base' },
      { id: 'pintura-b', nombre: 'B', color: '#222222', tipo: 'otra' },
    ],
  };
  assert.equal(inventariosMismasPinturas(a, b), true);
});

test('acepta solicitud y respuesta de paleta e ignora extras de paleta.json', () => {
  const sol = sanitizeSolicitud({
    schema_version: 1,
    id: 'sol-paleta-1',
    tipo: 'paleta',
    creada: '2026-01-01T00:00:00.000Z',
    inventario: [{ id: 'pintura-ok', nombre: 'Verde', color: '#2f5d50', tipo: 'acrilica', gama: 'base' }],
    notas: 'Revisa las luces',
  });
  assert.equal(sol.tipo, 'paleta');
  assert.equal(sol.inventario[0].gama, 'base');
  const resp = sanitizeRespuesta({
    schema_version: 1,
    solicitud_id: 'sol-paleta-1',
    tipo: 'paleta',
    creada: '2026-01-01T00:00:00.000Z',
    estado: 'ok',
    mensaje: 'Listo',
    extra: true,
  });
  assert.equal(resp.estado, 'ok');
  assert.equal(resp.extra, undefined);
  const paleta = sanitizePaleta({ ...demoPaleta({ inventarioActualizado: demoInventario().actualizado }), campo_raro: 1 });
  assert.equal(paleta.rampas.length >= 1, true);
  assert.equal(paleta.campo_raro, undefined);
});

test('avisa si el inventario es posterior a la paleta', () => {
  assert.equal(inventarioCambioDesdePaleta(
    { actualizado: '2026-04-02T00:00:00.000Z' },
    { inventario_actualizado: '2026-04-01T00:00:00.000Z' },
  ), true);
  assert.equal(inventarioCambioDesdePaleta(
    { actualizado: '2026-04-01T00:00:00.000Z' },
    { inventario_actualizado: '2026-04-01T00:00:00.000Z' },
  ), false);
});
