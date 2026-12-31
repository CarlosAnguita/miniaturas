import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeInventario, mergeProyecto, compareFechas } from '../../src/lib/merge.js';
import { inventarioCambioDesdePaleta } from '../../src/lib/paleta.js';

const base = (id, nombre, extra = {}) => ({
  id,
  nombre,
  color: '#111111',
  tipo: 'acrilica',
  ...extra,
});

test('copia vieja que edita C conserva gama de A, renombre de B y la edición de C', () => {
  const merged = mergeInventario(
    {
      schema_version: 1,
      actualizado: '2026-04-02T12:00:00.000Z',
      pinturas: [
        base('pintura-a', 'A vieja'),
        base('pintura-b', 'B vieja'),
        base('pintura-c', 'C editada', { notas: 'toque local' }),
      ],
    },
    {
      schema_version: 1,
      actualizado: '2026-04-02T11:00:00.000Z',
      pinturas: [
        base('pintura-a', 'A vieja', { gama: 'layer' }),
        base('pintura-b', 'B renombrada'),
        base('pintura-c', 'C original'),
      ],
    },
    { dirtyIds: ['pintura-c'] },
  );
  const byId = Object.fromEntries(merged.pinturas.map((p) => [p.id, p]));
  assert.equal(byId['pintura-a'].gama, 'layer');
  assert.equal(byId['pintura-b'].nombre, 'B renombrada');
  assert.equal(byId['pintura-c'].nombre, 'C editada');
  assert.equal(byId['pintura-c'].notas, 'toque local');
});

test('una pintura añadida en remoto se conserva', () => {
  const merged = mergeInventario(
    {
      schema_version: 1,
      actualizado: '2026-04-02T12:00:00.000Z',
      pinturas: [base('pintura-a', 'A')],
    },
    {
      schema_version: 1,
      actualizado: '2026-04-02T11:30:00.000Z',
      pinturas: [base('pintura-a', 'A'), base('pintura-nueva', 'Nueva remota', { gama: 'base' })],
    },
    { dirtyIds: ['pintura-a'] },
  );
  assert.ok(merged.pinturas.some((p) => p.id === 'pintura-nueva' && p.gama === 'base'));
});

test('una pintura borrada en remoto no resucita si no es dirty', () => {
  const merged = mergeInventario(
    {
      schema_version: 1,
      actualizado: '2026-04-02T12:00:00.000Z',
      pinturas: [base('pintura-a', 'A'), base('pintura-borrada', 'Ya no está')],
    },
    {
      schema_version: 1,
      actualizado: '2026-04-02T11:00:00.000Z',
      pinturas: [base('pintura-a', 'A')],
    },
    { dirtyIds: [] },
  );
  assert.equal(merged.pinturas.some((p) => p.id === 'pintura-borrada'), false);
  assert.equal(merged.pinturas.length, 1);
});

test('una pintura dirty solo local se conserva aunque no esté en remoto', () => {
  const merged = mergeInventario(
    {
      schema_version: 1,
      actualizado: '2026-04-02T12:00:00.000Z',
      pinturas: [base('pintura-a', 'A'), base('pintura-nueva', 'Creada aquí')],
    },
    {
      schema_version: 1,
      actualizado: '2026-04-02T11:00:00.000Z',
      pinturas: [base('pintura-a', 'A')],
    },
    { dirtyIds: ['pintura-nueva'] },
  );
  assert.ok(merged.pinturas.some((p) => p.id === 'pintura-nueva'));
});

test('un borrado local se respeta aunque remoto aún la tenga', () => {
  const merged = mergeInventario(
    {
      schema_version: 1,
      actualizado: '2026-04-02T12:00:00.000Z',
      pinturas: [base('pintura-a', 'A')],
    },
    {
      schema_version: 1,
      actualizado: '2026-04-02T13:00:00.000Z',
      pinturas: [base('pintura-a', 'A'), base('pintura-b', 'B')],
    },
    { deletedIds: ['pintura-b'] },
  );
  assert.equal(merged.pinturas.some((p) => p.id === 'pintura-b'), false);
  assert.equal(merged.pinturas.length, 1);
});

test('compara fechas con zona distinta usando Date.parse', () => {
  assert.ok(compareFechas('2026-03-12T09:30:00.000Z', '2026-03-12T10:00:00+01:00') > 0);
  const proy = mergeProyecto(
    {
      schema_version: 1,
      id: 'proy-1',
      nombre: 'Local',
      creado: '2026-01-01T00:00:00.000Z',
      actualizado: '2026-03-12T09:30:00.000Z',
      fotos: { frontal: 'fotos/foto-a.jpg' },
      pasos_hechos: ['paso-local'],
    },
    {
      schema_version: 1,
      id: 'proy-1',
      nombre: 'Remoto',
      creado: '2026-01-01T00:00:00.000Z',
      actualizado: '2026-03-12T10:00:00+01:00',
      fotos: { frontal: 'fotos/foto-a.jpg' },
      pasos_hechos: ['paso-remoto'],
    },
  );
  assert.equal(proy.nombre, 'Local');
  assert.equal(inventarioCambioDesdePaleta(
    { actualizado: '2026-03-12T09:30:00.000Z' },
    { inventario_actualizado: '2026-03-12T10:00:00+01:00' },
  ), true);
  assert.equal(inventarioCambioDesdePaleta(
    { actualizado: '2026-03-12T10:00:00+01:00' },
    { inventario_actualizado: '2026-03-12T09:30:00.000Z' },
  ), false);
});
