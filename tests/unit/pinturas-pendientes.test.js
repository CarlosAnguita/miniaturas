import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clasificacionesPinturasPendientes, pinturasYaEnInventario } from '../../src/lib/pinturas-pendientes.js';

const inventario = [
  { id: 'rojo-base-01', nombre: 'Rojo forja', marca: 'Taller Norte', color: '#8b1e1e', tipo: 'acrilica' },
];

const sol = {
  id: 'sol-botes-01',
  tipo: 'pinturas',
  creada: '2026-12-30T10:00:00.000Z',
  fotos: ['fotos/a.jpg', 'fotos/b.jpg'],
};

test('una solicitud de pinturas sin respuesta queda en espera', () => {
  const items = clasificacionesPinturasPendientes({
    solicitudes: { [sol.id]: sol },
    respuestas: {},
    inventario,
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].estado, 'espera');
  assert.equal(items[0].fotos, 2);
});

test('una respuesta ok queda lista para revisar si hay pinturas nuevas', () => {
  const items = clasificacionesPinturasPendientes({
    solicitudes: { [sol.id]: sol },
    respuestas: {
      [sol.id]: {
        solicitud_id: sol.id,
        tipo: 'pinturas',
        estado: 'ok',
        pinturas: [
          { nombre: 'Rojo forja', marca: 'Taller Norte', color: '#8b1e1e', tipo: 'acrilica', duplicada_de: 'rojo-base-01' },
          { nombre: 'Verde musgo', color: '#4f6b32', tipo: 'acrilica' },
        ],
      },
    },
    inventario,
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].estado, 'revisar');
  assert.equal(items[0].pinturas, 2);
});

test('no muestra una clasificación cuyas pinturas ya están en el inventario', () => {
  const pinturas = [
    { nombre: 'Rojo forja', marca: 'Taller Norte', color: '#8b1e1e', tipo: 'acrilica' },
  ];
  assert.equal(pinturasYaEnInventario(pinturas, inventario), true);
  const items = clasificacionesPinturasPendientes({
    solicitudes: { [sol.id]: sol },
    respuestas: {
      [sol.id]: { solicitud_id: sol.id, tipo: 'pinturas', estado: 'ok', pinturas },
    },
    inventario,
  });
  assert.equal(items.length, 0);
});

test('una solicitud marcada como resuelta no aparece aunque falten pinturas', () => {
  const items = clasificacionesPinturasPendientes({
    solicitudes: { [sol.id]: sol },
    respuestas: {
      [sol.id]: {
        solicitud_id: sol.id,
        tipo: 'pinturas',
        estado: 'ok',
        pinturas: [{ nombre: 'Verde musgo', color: '#4f6b32', tipo: 'acrilica' }],
      },
    },
    inventario,
    resolvedIds: [sol.id],
  });
  assert.equal(items.length, 0);
});

test('una respuesta de error se lista para abrir o descartar', () => {
  const items = clasificacionesPinturasPendientes({
    solicitudes: { [sol.id]: sol },
    respuestas: {
      [sol.id]: { solicitud_id: sol.id, tipo: 'pinturas', estado: 'error', mensaje: 'Fotos oscuras' },
    },
    inventario,
  });
  assert.equal(items[0].estado, 'error');
  assert.equal(items[0].mensaje, 'Fotos oscuras');
});

test('un envío de pinturas aún en cola local aparece en espera', () => {
  const items = clasificacionesPinturasPendientes({
    solicitudes: {},
    pendingEnvios: [{ id: 'sol-cola-01', tipo: 'pinturas', fotos: 1, createdAt: Date.parse('2026-12-30T11:00:00.000Z') }],
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].id, 'sol-cola-01');
  assert.equal(items[0].estado, 'espera');
  assert.equal(items[0].fotos, 1);
});

test('las solicitudes de guía no entran en clasificaciones de pinturas', () => {
  const items = clasificacionesPinturasPendientes({
    solicitudes: { 'sol-guia-01': { id: 'sol-guia-01', tipo: 'guia', creada: sol.creada } },
  });
  assert.equal(items.length, 0);
});
