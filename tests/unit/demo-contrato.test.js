import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { documentoInventario, documentoProyecto, documentoSolicitud } from '../../src/lib/contract.js';
import { demoGuiaRespuesta, demoInventario, demoPaleta, demoProyectoListo, demoSolicitudGuia } from '../../src/lib/demo.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/contrato');

function validar(file, extra = []) {
  return spawnSync('python3', ['herramientas/validar.py', '--raiz', raiz, file, ...extra], {
    cwd: raiz,
    encoding: 'utf8',
  });
}

test('la demo nueva pasa el validador', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'demo-'));
  mkdirSync(path.join(dir, 'proyectos'));
  mkdirSync(path.join(dir, 'solicitudes'));
  mkdirSync(path.join(dir, 'respuestas'));
  const inv = documentoInventario(demoInventario());
  const proy = documentoProyecto(demoProyectoListo());
  const sol = documentoSolicitud(demoSolicitudGuia());
  const resp = demoGuiaRespuesta(sol.id);
  const paleta = demoPaleta({ inventarioActualizado: inv.actualizado });
  const files = {
    'inventario.json': inv,
    'paleta.json': paleta,
    [`proyectos/${proy.id}.json`]: proy,
    [`solicitudes/${sol.id}.json`]: sol,
    [`respuestas/${sol.id}.json`]: resp,
  };
  for (const [rel, data] of Object.entries(files)) {
    const full = path.join(dir, rel);
    writeFileSync(full, `${JSON.stringify(data, null, 2)}\n`);
    const extra = rel.startsWith('respuestas/') ? ['--solicitud', path.join(dir, 'solicitudes', `${sol.id}.json`)] : [];
    const result = validar(full, extra);
    assert.equal(result.status, 0, `${rel}\n${result.stderr}\n${result.stdout}`);
  }
  assert.equal(sol.luz.temperatura, 'calida');
  assert.match(sol.notas, /práctica/);
  assert.equal(resp.pasos.some((p) => p.fase === 'base' && p.zonas.includes('zona-escudo')), true);
  assert.equal(resp.avisos[0].falta.includes('violeta'), false);
});
