import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGitHubMock } from './mock-github.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
const contrato = path.join(fixtures, 'contrato');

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

function validarEscritos(mock) {
  const dir = mkdtempSync(path.join(tmpdir(), 'e2e-data-'));
  mkdirSync(path.join(dir, 'proyectos'));
  mkdirSync(path.join(dir, 'solicitudes'));
  mkdirSync(path.join(dir, 'respuestas'));
  for (const [filePath, file] of mock.files) {
    if (!filePath.endsWith('.json')) continue;
    const full = path.join(dir, filePath);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, file.bytes);
    const extra = filePath.startsWith('respuestas/')
      ? ['--solicitud', path.join(dir, 'solicitudes', path.basename(filePath))]
      : [];
    const result = spawnSync('python3', ['herramientas/validar.py', '--raiz', contrato, full, ...extra], {
      cwd: contrato,
      encoding: 'utf8',
    });
    expect(result.status, `${filePath}\n${result.stderr}\n${result.stdout}`).toBe(0);
  }
}

async function crearProyecto(page) {
  await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByTestId('nombre-proyecto').fill('Explorador de prueba');
  await page.getByTestId('foto-frontal').setInputFiles(path.join(fixtures, 'mini-frontal.png'));
  await expect(page.locator('.photo-stage img').first()).toBeVisible();
  await page.getByTestId('foto-trasera').setInputFiles(path.join(fixtures, 'mini-trasera.png'));
  await page.getByRole('navigation').getByRole('button', { name: 'Inicio' }).click();
  await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
  await expect(page.getByTestId('nombre-proyecto')).toHaveValue('Explorador de prueba');
  await page.getByTestId('paso-proyecto-siguiente').click();
  await page.getByTestId('esquema-texto').fill('Capa verde y escudo rojo');
  await page.getByTestId('paso-proyecto-siguiente').click();
    await page.getByTestId('luz-dir-45').click();
  await expect(page.getByTestId('luz-aprox')).toBeVisible();
  await expect(page.getByTestId('luz-indicador')).toBeVisible();
  await page.getByTestId('paso-proyecto-siguiente').click();
  await expect(page.getByTestId('notas-guia-ayuda')).toHaveText('Di si es tropa o pieza de vitrina y qué ambientación buscas.');
  await page.getByTestId('notas-guia-input').fill('Pieza de vitrina. Ambientación de bosque.');
  await page.getByTestId('enviar-guia').click();
}

test.describe('flujo completo con API simulada', () => {
  test('conecta, inventaría, crea proyecto, revisa zonas y pinta', async ({ page }) => {
    const mock = await mockGithub(page);
    await connect(page);

    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await expect(page.getByRole('heading', { name: 'Antes de fotografiar' })).toBeVisible();
    await page.getByTestId('botes-input').setInputFiles(path.join(fixtures, 'botes.png'));
    await page.getByTestId('enviar-pinturas').click();
    await expect(page.getByTestId('espera').or(page.getByTestId('revision-pinturas'))).toBeVisible();
    await expect(page.getByTestId('revision-pinturas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Confianza baja')).toBeVisible();
    await expect(page.getByText('Confianza media')).toBeVisible();
    await expect(page.getByText('Posible duplicado')).toBeVisible();
    await page.getByTestId('guardar-revision').click();
    await expect(page.getByTestId('paint-list').getByText('Verde musgo')).toBeVisible();
    await expect(page.getByTestId('paint-list').getByText('Rojo forja')).toHaveCount(1);

    await crearProyecto(page);
    await expect(page.getByTestId('resultado')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Pinturas que faltan')).toBeVisible();
    await page.getByRole('button', { name: 'Trasera' }).click();
    await page.getByRole('button', { name: 'Frontal' }).click();
    await page.getByTestId('zona-retocar-zona-capa').click();
    await page.getByTestId('zona-mas-ancha').click();
    await page.getByTestId('abrir-guia').click();
    await expect(page.getByTestId('guia-paso')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Imprimar en negro' })).toBeVisible();
    await page.getByTestId('indice-pasos').click();
    await page.getByRole('button', { name: /Borde dorado del escudo/ }).click();
    await expect(page.getByTestId('pintura-faltante')).toBeVisible();
    await expect(page.getByText('Pintura que falta')).toBeVisible();
    await page.getByTestId('marcar-hecho').click();
    await expect(page.getByTestId('marcar-hecho')).toHaveText('Hecho');
    validarEscritos(mock);
  });

  test('revisión de guía, error, reenvío y retomar tras recargar', async ({ page }) => {
    const mock = await mockGithub(page, { hold: true });
    await connect(page);
    await crearProyecto(page);
    await expect(page.getByTestId('espera')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('espera')).toBeVisible();
    mock.releaseAll();
    await expect(page.getByTestId('resultado')).toBeVisible({ timeout: 20_000 });

    mock.state.hold = true;
    await page.getByTestId('revision-texto').fill('Aclara el escudo');
    await page.getByTestId('pedir-revision').click();
    await expect(page.getByTestId('espera')).toBeVisible();
    await expect.poll(() => [...mock.files.keys()].filter((k) => k.startsWith('solicitudes/') && k.endsWith('.json')).length).toBe(2);
    mock.releaseAll();
    await expect(page.getByTestId('resultado')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Piel y orejas')).toBeVisible();

    mock.state.errorNext = true;
    mock.state.hold = false;
    await page.getByTestId('revision-texto').fill('Otra revisión');
    await page.getByTestId('pedir-revision').click();
    await expect.poll(() => [...mock.files.keys()].filter((k) => k.startsWith('solicitudes/') && k.endsWith('.json')).length).toBe(3);
    await expect(page.getByTestId('error-pincelin')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Las fotos están tan oscuras')).toBeVisible();
    await page.getByRole('button', { name: 'Reenviar como nueva solicitud' }).click();
    await expect(page.getByTestId('resultado')).toBeVisible({ timeout: 20_000 });
    validarEscritos(mock);
  });

  test('inventario muestra clasificaciones de pinturas pendientes y las oculta al guardar o descartar', async ({ page, browser }) => {
    const mock = await mockGithub(page, { hold: true });
    await connect(page);

    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await expect(page.getByTestId('pinturas-pendientes')).toHaveCount(0);
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-input').setInputFiles(path.join(fixtures, 'botes.png'));
    await page.getByTestId('enviar-pinturas').click();
    await expect(page.getByTestId('espera')).toBeVisible();
    const esperaId = decodeURIComponent((page.url().split('#/espera/')[1] || '').split(/[?#]/)[0]);
    expect(esperaId).toBeTruthy();

    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await expect(page.getByTestId('pinturas-pendientes')).toBeVisible();
    await expect(page.getByTestId('pintura-espera')).toBeVisible();
    await expect(page.getByTestId('pintura-espera')).toContainText('Esperando respuesta');
    await expect(page.getByTestId('pintura-espera')).toContainText('1 foto');
    await page.getByTestId('abrir-espera-pinturas').click();
    await expect(page).toHaveURL(new RegExp(`#/espera/${esperaId}$`));
    await expect(page.getByTestId('espera')).toBeVisible();

    mock.releaseAll();
    await expect(page.getByTestId('revision-pinturas')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await expect(page.getByTestId('pintura-revisar')).toBeVisible();
    await expect(page.getByTestId('pintura-revisar')).toContainText('Lista para revisar');
    await expect(page.getByTestId('pintura-revisar')).toContainText('Pincelín detectó 3 pinturas');
    await page.reload();
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await expect(page.getByTestId('revisar-pinturas')).toBeVisible();

    const other = await browser.newContext({ locale: 'es-ES', baseURL: 'http://127.0.0.1:4173' });
    const pc = await other.newPage();
    await pc.route('https://api.github.com/**', (route) => mock.handle(route));
    await connect(pc);
    await pc.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await expect(pc.getByTestId('pintura-revisar')).toBeVisible();
    await pc.getByTestId('revisar-pinturas').click();
    await expect(pc).toHaveURL(new RegExp(`#/revision/${esperaId}$`));
    await expect(pc.getByTestId('revision-pinturas')).toBeVisible();
    await other.close();

    await page.getByTestId('revisar-pinturas').click();
    await expect(page.getByTestId('revision-pinturas')).toBeVisible();
    page.once('dialog', (dialog) => dialog.accept());
    await page.getByTestId('descartar-revision').click();
    await expect(page.getByRole('heading', { name: 'Tus pinturas' })).toBeVisible();
    await expect(page.getByTestId('pinturas-pendientes')).toHaveCount(0);

    mock.state.hold = true;
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-input').setInputFiles(path.join(fixtures, 'botes.png'));
    await page.getByTestId('enviar-pinturas').click();
    await expect(page.getByTestId('espera')).toBeVisible();
    mock.releaseAll();
    await expect(page.getByTestId('revision-pinturas')).toBeVisible({ timeout: 20_000 });
    await page.getByTestId('guardar-revision').click();
    await expect(page.getByTestId('paint-list').getByText('Verde musgo')).toBeVisible();
    await expect(page.getByTestId('pinturas-pendientes')).toHaveCount(0);
  });

  test('reenvía si la espera se alarga', async ({ page }) => {
    const mock = await mockGithub(page, { hold: true });
    await connect(page);
    await crearProyecto(page);
    await expect(page.getByTestId('reenviar')).toBeVisible({ timeout: 10_000 });
    mock.state.hold = false;
    await page.getByTestId('reenviar').click({ force: true });
    mock.releaseAll();
    await expect(page.getByTestId('resultado')).toBeVisible({ timeout: 20_000 });
  });
});

test.describe('modo demo y sin conexión', () => {
  test('si la espera se alarga, muestra el ID guardado y permite copiarlo', async ({ page, context }) => {
    await page.addInitScript(() => {
      window.__MINIATURAS_ESPERA_MS = 10;
      window.__MINIATURAS_DEMO_HOLD = true;
      window.__MINIATURAS_POLL_MS = 400;
    });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    await page.getByTestId('demo-btn').click();
    await expect(page.getByTestId('demo-banner')).toBeVisible();
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-input').setInputFiles(path.join(fixtures, 'botes.png'));
    await page.getByTestId('enviar-pinturas').click();
    await expect(page.getByTestId('espera')).toBeVisible();
    await expect(page.getByTestId('espera')).toContainText('ya está guardada en el repositorio');
    await expect(page.getByTestId('espera')).toContainText('No hace falta repetir las fotos');
    await expect(page.getByTestId('espera')).toContainText('cola temporal de GitHub Actions');
    const id = decodeURIComponent((page.url().split('#/espera/')[1] || '').split(/[?#]/)[0]);
    expect(id).toBeTruthy();
    await expect(page.getByTestId('id-solicitud')).toHaveText(id);
    await expect(page.getByTestId('id-solicitud')).toHaveCSS('font-family', /mono/i);
    await expect(page.getByTestId('copiar-id-solicitud')).toBeVisible();
    await expect(page.getByTestId('copiar-id-solicitud')).toHaveText('Copiar ID');
    await page.getByTestId('copiar-id-solicitud').click();
    await expect(page.getByTestId('copiar-id-solicitud')).toHaveText('ID copiado');
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(id);
    await expect(page.getByTestId('reenviar')).toBeVisible();
    await expect(page.getByTestId('reenviar')).toHaveText('Reenviar como nueva solicitud');
  });

  test('lee la guía demo sin conexión tras haberla abierto', async ({ page, context }) => {
    await page.goto('/');
    await page.getByTestId('demo-btn').click();
    await expect(page.getByTestId('demo-banner')).toBeVisible();
    await page.getByTestId('proyecto-demo-proyecto-listo').click();
    await expect(page.getByTestId('resultado')).toBeVisible();
    await page.getByTestId('abrir-guia').click();
    await expect(page.getByTestId('guia-paso')).toBeVisible();
    await page.getByTestId('indice-pasos').click();
    await page.getByRole('button', { name: /Borde dorado del escudo/ }).click();
    await expect(page.getByTestId('pintura-faltante')).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect(page.getByTestId('guia-paso')).toBeVisible();
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByTestId('demo-banner')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#/'; });
    await page.getByTestId('proyecto-demo-proyecto-listo').click();
    await page.getByTestId('abrir-guia').click();
    await expect(page.getByRole('heading', { name: 'Imprimar en negro' })).toBeVisible();
    await expect(page.getByText('Negro imprimación')).toBeVisible();
  });

  test('a 390x800 la foto de luz sigue entera con el selector visible', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/');
    await page.getByTestId('demo-btn').click();
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('nombre-proyecto').fill('Práctica');
    await page.getByTestId('foto-frontal').setInputFiles(path.join(fixtures, 'mini-frontal.png'));
    await expect(page.locator('.photo-stage img').first()).toBeVisible();
    await page.getByTestId('paso-proyecto-siguiente').click();
    await page.getByTestId('paso-proyecto-siguiente').click();
    await page.getByTestId('luz-dir-45').click();
    await page.getByTestId('luz-brujula').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('luz-brujula')).toBeVisible();
    const foto = page.locator('.luz-foto .photo-stage img');
    await expect(foto).toBeVisible();
    const caja = await foto.boundingBox();
    expect(caja).toBeTruthy();
    expect(caja.y).toBeGreaterThanOrEqual(0);
    expect(caja.y + caja.height).toBeLessThanOrEqual(800);
    expect(caja.x).toBeGreaterThanOrEqual(0);
    expect(caja.x + caja.width).toBeLessThanOrEqual(390);
  });
});
