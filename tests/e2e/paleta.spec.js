import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGitHubMock } from './mock-github.js';
import { agruparPinturasPaleta } from '../../src/lib/paleta.js';
import { DEMO_PINTURAS } from '../../src/lib/demo.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
const ejemplos = path.join(fixtures, 'contrato/ejemplos');

async function mockGithub(page, options) {
  const mock = createGitHubMock(options);
  await page.route('https://api.github.com/**', (route) => mock.handle(route));
  return mock;
}

async function connect(page) {
  await page.addInitScript(() => {
    window.__MINIATURAS_ESPERA_MS = 1500;
    window.__MINIATURAS_POLL_MS = 400;
  });
  await page.goto('/');
  await page.getByTestId('token-input').fill('github_pat_test_token_e2e');
  await page.getByTestId('connect-btn').click();
  await expect(page.getByRole('heading', { name: 'Tus proyectos' })).toBeVisible();
}

async function enterDemo(page) {
  await page.goto('/');
  await page.getByTestId('demo-btn').click();
  await expect(page.getByTestId('demo-banner')).toBeVisible();
}

test.describe('paleta en modo demo', () => {
  test('ordena pinturas, muestra rampas, valoración e ideas', async ({ page }) => {
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Paleta' }).click();
    await expect(page.getByTestId('paleta-pinturas')).toBeVisible();
    const grupos = agruparPinturasPaleta(DEMO_PINTURAS);
    const ids = grupos.flatMap((g) => g.pinturas.map((p) => p.id));
    const rendered = await page.locator('[data-testid^="paleta-pintura-"]').evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('data-testid').replace('paleta-pintura-', '')),
    );
    expect(rendered).toEqual(ids);
    await expect(page.getByTestId('etiqueta-metalica')).toBeVisible();
    await expect(page.getByTestId('paleta-contador-base')).toHaveText(String(grupos.find((g) => g.gama === 'base').pinturas.length));

    await page.getByTestId('paleta-chip-rampas').click();
    await expect(page.getByTestId('paleta-rampas')).toBeVisible();
    await expect(page.getByTestId('rampa-rampa-verde-capa')).toBeVisible();
    await expect(page.getByTestId('rampa-rampa-verde-capa').getByText('Lavado de sombra')).toBeVisible();

    await page.getByTestId('paleta-chip-valoracion').click();
    await expect(page.getByTestId('paleta-valoracion')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Fortalezas' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Carencias' })).toBeVisible();

    await page.getByTestId('paleta-chip-ideas').click();
    await expect(page.getByTestId('paleta-ideas')).toBeVisible();
    await expect(page.getByTestId('idea-idea-bosque')).toBeVisible();
    await expect(page.getByTestId('idea-idea-bosque').getByText('Dominante', { exact: true })).toBeVisible();
  });

  test('la gama es editable en el alta y al tocar una pintura de la paleta', async ({ page }) => {
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('add-paint-manual').click();
    await expect(page.getByTestId('paint-editor')).toBeVisible();
    await expect(page.getByTestId('gama-select')).toHaveValue('');
    await page.getByTestId('paint-editor').locator('input[type="text"]').first().fill('Azul de prueba');
    await page.getByTestId('gama-select').selectOption('layer');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByTestId('paint-list').getByText('Azul de prueba')).toBeVisible();

    await page.getByRole('navigation').getByRole('button', { name: 'Paleta' }).click();
    await page.getByTestId('paleta-pintura-demo-rojo').click();
    await expect(page.getByTestId('paint-editor')).toBeVisible();
    await expect(page.getByTestId('gama-select')).toHaveValue('base');
    await page.getByTestId('gama-select').selectOption('layer');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await page.getByTestId('paleta-pintura-demo-rojo').click();
    await expect(page.getByTestId('gama-select')).toHaveValue('layer');
  });
});

test.describe('paleta con API simulada', () => {
  test('tolera ids inexistentes y avisa si el inventario cambió', async ({ page }) => {
    const inventario = JSON.parse(readFileSync(path.join(ejemplos, 'inventario.json'), 'utf8'));
    inventario.actualizado = '2026-04-02T10:00:00+01:00';
    const paleta = JSON.parse(readFileSync(path.join(ejemplos, 'paleta.json'), 'utf8'));
    paleta.inventario_actualizado = '2026-04-01T10:00:00+01:00';
    paleta.rampas[0].pasos = ['rojo-base-01', 'pintura-desaparecida'];
    paleta.rampas[0].sombra = 'lavado-sombra-01';
    await mockGithub(page, { inventario, seedPaleta: true, paleta });
    await connect(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Paleta' }).click();
    await expect(page.getByTestId('aviso-inventario-cambiado')).toHaveText('Tu inventario ha cambiado desde la última valoración');
    await page.getByTestId('paleta-chip-rampas').click();
    await expect(page.getByTestId('paleta-falta-pintura-desaparecida')).toBeVisible();
    await expect(page.getByText('Ya no está en el inventario')).toBeVisible();
  });

  test('pide paleta con cola y espera, y no la muestra como clasificación', async ({ page }) => {
    const mock = await mockGithub(page, { hold: true });
    await connect(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Paleta' }).click();
    await expect(page.getByTestId('paleta-vacia')).toBeVisible();
    await page.getByTestId('paleta-notas').fill('Revisa las luces');
    await page.getByTestId('pedir-paleta').click();
    await expect(page.getByTestId('espera')).toBeVisible();
    await expect.poll(() => [...mock.files.keys()].some((k) => k.startsWith('solicitudes/') && k.endsWith('.json'))).toBe(true);
    const solPath = [...mock.files.keys()].find((k) => k.startsWith('solicitudes/') && k.endsWith('.json'));
    const sol = JSON.parse(mock.files.get(solPath).bytes.toString('utf8'));
    expect(sol.tipo).toBe('paleta');
    expect(sol.notas).toBe('Revisa las luces');

    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await expect(page.getByTestId('pinturas-pendientes')).toHaveCount(0);
    await page.getByRole('navigation').getByRole('button', { name: 'Inicio' }).click();
    await expect(page.getByTestId('pinturas-pendientes')).toHaveCount(0);
    await page.getByRole('navigation').getByRole('button', { name: 'Paleta' }).click();
    await expect(page.getByTestId('paleta-pendiente')).toBeVisible();

    await page.getByTestId('paleta-ver-espera').click();
    await expect(page.getByTestId('espera')).toBeVisible();
    mock.releaseAll();
    await expect(page.getByTestId('paleta-pinturas')).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/#\/paleta$/);
    await page.getByTestId('paleta-chip-rampas').click();
    await expect(page.getByTestId('rampa-rampa-mock')).toBeVisible();
  });

  test('conserva campos desconocidos al fusionar y no reescribe el inventario si no hay cambios locales', async ({ page }) => {
    const inventario = JSON.parse(readFileSync(path.join(ejemplos, 'inventario.json'), 'utf8'));
    inventario.pinturas[1].lote = 'A-17';
    inventario.pinturas[1].gama = 'base';
    const mock = await mockGithub(page, { inventario });
    await connect(page);
    expect(mock.state.writes.includes('inventario.json')).toBe(false);

    inventario.actualizado = '2026-04-02T10:00:00.000Z';
    inventario.pinturas[1].nombre = 'Rojo forja mate';
    inventario.pinturas.push({
      id: 'pintura-nueva-01',
      nombre: 'Nueva remota',
      color: '#336699',
      tipo: 'acrilica',
      gama: 'layer',
      lote: 'B-02',
    });
    mock.files.set('inventario.json', {
      bytes: Buffer.from(`${JSON.stringify(inventario, null, 2)}\n`),
      sha: 'sha-remoto-2',
    });
    await page.reload();
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await expect(page.getByTestId('paint-list').getByText('Rojo forja mate')).toBeVisible();
    await expect(page.getByTestId('paint-list').getByText('Nueva remota')).toBeVisible();

    await page.getByRole('button', { name: 'Editar' }).first().click();
    await expect(page.getByTestId('paint-editor')).toBeVisible();
    const nombre = page.getByTestId('paint-editor').locator('input[type="text"]').first();
    await nombre.fill('Negro imprimación mate');
    await expect(nombre).toHaveValue('Negro imprimación mate');
    await page.getByTestId('paint-editor').getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByTestId('paint-list').getByText('Negro imprimación mate')).toBeVisible();
    await expect.poll(() => mock.state.writes.includes('inventario.json')).toBe(true);
    const escrito = JSON.parse(mock.files.get('inventario.json').bytes.toString('utf8'));
    const rojo = escrito.pinturas.find((p) => p.id === 'rojo-base-01');
    const nueva = escrito.pinturas.find((p) => p.id === 'pintura-nueva-01');
    expect(rojo.lote).toBe('A-17');
    expect(rojo.gama).toBe('base');
    expect(rojo.nombre).toBe('Rojo forja mate');
    expect(nueva.lote).toBe('B-02');
  });
});
