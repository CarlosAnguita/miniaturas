import { chromium, devices } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const out = '/opt/cursor/artifacts';
await mkdir(out, { recursive: true });
const preview = process.env.PREVIEW_URL || 'http://127.0.0.1:4173';

async function shot(page, name) {
  await page.screenshot({ path: path.join(out, name), fullPage: false });
}

const browser = await chromium.launch();

async function openDemo(context) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__MINIATURAS_DEMO_DELAY_MS = 200;
  });
  await page.goto(preview);
  await page.getByTestId('demo-btn').click();
  await page.getByTestId('demo-banner').waitFor();
  return page;
}

{
  const context = await browser.newContext({
    ...devices['Pixel 7'],
    viewport: { width: 412, height: 915 },
    locale: 'es-ES',
  });
  const page = await openDemo(context);
  await shot(page, 'movil_inicio.png');

  await page.getByTestId('proyecto-demo-proyecto-listo').click();
  await page.getByTestId('resultado').waitFor();
  await shot(page, 'movil_resultado.png');

  await page.getByTestId('abrir-guia').click();
  await page.getByTestId('guia-paso').waitFor();
  await shot(page, 'movil_guia_paso.png');

  await page.goto(`${preview}/#/nuevo`);
  await page.getByTestId('nombre-proyecto').fill('Explorador');
  await page.getByTestId('foto-frontal').setInputFiles(path.join(process.cwd(), 'tests/fixtures/mini-frontal.png'));
  await page.locator('.photo-stage img').first().waitFor();
  await page.getByTestId('paso-proyecto-siguiente').click();
  await page.getByTestId('paso-proyecto-siguiente').click();
  await page.getByTestId('atajo-tres').click();
  await page.getByTestId('luz-card').waitFor();
  await shot(page, 'movil_luz.png');

  await page.goto(`${preview}/#/inventario/fotos`);
  await page.getByTestId('botes-input').waitFor();
  await page.getByTestId('botes-input').setInputFiles(path.join(process.cwd(), 'tests/fixtures/botes.png'));
  await page.getByTestId('enviar-pinturas').click();
  await page.getByTestId('revision-pinturas').waitFor({ timeout: 15000 });
  await shot(page, 'movil_revision_pinturas.png');
  await context.close();
}

{
  const context = await browser.newContext({
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
    locale: 'es-ES',
  });
  const page = await openDemo(context);
  await page.getByTestId('proyecto-demo-proyecto-listo').click();
  await page.getByTestId('abrir-guia').click();
  await page.getByTestId('guia-paso').waitFor();
  await shot(page, 'escritorio_guia.png');
  await context.close();
}

await browser.close();
console.log('screenshots written');
