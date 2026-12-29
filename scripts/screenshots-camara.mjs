import { chromium, devices } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const out = '/opt/cursor/artifacts';
await mkdir(out, { recursive: true });
const preview = process.env.PREVIEW_URL || 'http://127.0.0.1:4173';

async function shot(page, name) {
  await page.screenshot({ path: path.join(out, name), fullPage: false });
}

async function waitForCameraFrame(page) {
  await page.waitForFunction(() => {
    const video = document.querySelector('video.camera-video');
    return Boolean(video && video.videoWidth > 0 && !video.hidden);
  });
}

async function enterDemo(page) {
  await page.goto(preview);
  await page.getByTestId('demo-btn').click();
  await page.getByTestId('demo-banner').waitFor();
}

async function captureFlow(browser, { name, contextOptions }) {
  const context = await browser.newContext({
    ...contextOptions,
    locale: 'es-ES',
    permissions: ['camera'],
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__MINIATURAS_DEMO_DELAY_MS = 400;
    window.__MINIATURAS_DEMO_HOLD = true;
  });

  await enterDemo(page);
  await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
  await page.getByTestId('foto-frontal-camara').click();
  await page.getByTestId('camara-visor').waitFor();
  await waitForCameraFrame(page);
  await page.getByTestId('overlay-frontal').waitFor();
  await shot(page, `${name}_visor_overlay_figura.png`);

  await page.getByTestId('camara-consejos').locator('summary').click();
  await page.getByTestId('camara-consejos').getByText('Sin flash.').waitFor();
  await shot(page, `${name}_consejos.png`);

  await page.getByTestId('camara-disparar').click();
  await page.getByTestId('camara-preview').waitFor();
  await page.getByTestId('camara-aviso').waitFor();
  await shot(page, `${name}_vista_previa_aviso.png`);
  await page.getByTestId('camara-usar').click();
  await page.locator('.photo-stage img').first().waitFor();

  await page.getByTestId('foto-trasera-camara').click();
  await waitForCameraFrame(page);
  await page.getByTestId('overlay-trasera').waitFor();
  await shot(page, `${name}_visor_overlay_trasera.png`);
  await page.getByTestId('camara-cerrar').click();
  await page.getByTestId('camara-visor').waitFor({ state: 'detached' });

  await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
  await page.getByTestId('foto-botes').click();
  await page.getByTestId('botes-camara').click();
  await waitForCameraFrame(page);
  await page.getByTestId('overlay-pinturas').waitFor();
  await shot(page, `${name}_visor_overlay_pinturas.png`);
  await page.getByTestId('camara-disparar').click();
  await page.getByTestId('camara-usar').click();
  await page.getByText('1 foto(s) listas.').waitFor();
  await context.setOffline(true);
  await page.getByTestId('enviar-pinturas').click();
  await page.getByTestId('fotos-pendientes').waitFor();
  await shot(page, `${name}_fotos_pendientes.png`);

  await context.close();
}

const browser = await chromium.launch({
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
  ],
});

await captureFlow(browser, {
  name: 'movil',
  contextOptions: {
    ...devices['Pixel 7'],
    viewport: { width: 390, height: 844 },
  },
});

await captureFlow(browser, {
  name: 'escritorio',
  contextOptions: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 800 },
  },
});

await browser.close();
console.log('camera screenshots written');
