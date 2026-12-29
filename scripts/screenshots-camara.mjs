import { chromium, devices } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const out = '/opt/cursor/artifacts';
const tmp = '/tmp/miniaturas-cam';
await mkdir(out, { recursive: true });
await mkdir(tmp, { recursive: true });
const preview = process.env.PREVIEW_URL || 'http://127.0.0.1:4173';
const fixtures = path.join(process.cwd(), 'tests/fixtures');

function makeY4m(src, dest, { width, height, blur = false, dark = false } = {}) {
  const filters = [
    `scale=${width}:${height}:force_original_aspect_ratio=decrease`,
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=0xf4efe6`,
    blur ? 'gblur=sigma=6' : null,
    dark ? 'eq=brightness=-0.35' : null,
    'format=yuv420p',
  ].filter(Boolean).join(',');
  const result = spawnSync('ffmpeg', [
    '-y', '-loop', '1', '-i', src, '-vf', filters, '-t', '2', '-r', '8', dest,
  ], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `ffmpeg failed for ${src}`);
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(out, name), fullPage: false });
}

async function waitForCameraFrame(page) {
  await page.waitForFunction(() => {
    const video = document.querySelector('video.camera-video');
    const overlay = document.querySelector('.camera-overlay');
    if (!video || video.hidden || video.videoWidth < 2 || video.readyState < 2) return false;
    if (!overlay || overlay.hidden) return video.videoWidth > 0;
    const stage = document.querySelector('.camera-stage');
    const stageRect = stage.getBoundingClientRect();
    const viewRect = video.getBoundingClientRect();
    const scale = Math.min(viewRect.width / video.videoWidth, viewRect.height / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    const left = viewRect.left + (viewRect.width - width) / 2;
    const top = viewRect.top + (viewRect.height - height) / 2;
    const box = overlay.getBoundingClientRect();
    const aligned = Math.abs(box.left - left) < 3 && Math.abs(box.top - top) < 3
      && Math.abs(box.width - width) < 3 && Math.abs(box.height - height) < 3;
    const inside = box.left >= stageRect.left - 1 && box.top >= stageRect.top - 1
      && box.right <= stageRect.right + 1 && box.bottom <= stageRect.bottom + 1;
    return aligned && inside;
  });
  await page.waitForTimeout(120);
}

async function enterDemo(page) {
  await page.goto(preview);
  await page.getByTestId('demo-btn').click();
  await page.getByTestId('demo-banner').waitFor();
}

async function withCamera(videoFile, contextOptions, fn) {
  const browser = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-video-capture=${videoFile}`,
    ],
  });
  const context = await browser.newContext({
    ...contextOptions,
    locale: 'es-ES',
    permissions: ['camera'],
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__MINIATURAS_DEMO_HOLD = true;
  });
  try {
    await fn(page, context);
  } finally {
    await browser.close();
  }
}

async function captureFlow(name, contextOptions, size) {
  const frontal = path.join(tmp, `${name}-frontal.y4m`);
  const trasera = path.join(tmp, `${name}-trasera.y4m`);
  const botes = path.join(tmp, `${name}-botes.y4m`);
  const aviso = path.join(tmp, `${name}-aviso.y4m`);
  makeY4m(path.join(fixtures, 'mini-frontal.png'), frontal, size);
  makeY4m(path.join(fixtures, 'mini-trasera.png'), trasera, size);
  makeY4m(path.join(fixtures, 'botes.png'), botes, { width: size.width, height: size.height });
  makeY4m(path.join(fixtures, 'mini-frontal.png'), aviso, { ...size, blur: true, dark: true });

  await withCamera(frontal, contextOptions, async (page) => {
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('foto-frontal-camara').waitFor();
    await shot(page, `${name}_selector_foto.png`);
    await page.getByTestId('foto-frontal-camara').click();
    await page.getByTestId('camara-visor').waitFor();
    await waitForCameraFrame(page);
    await page.getByTestId('overlay-frontal').waitFor();
    await shot(page, `${name}_visor_overlay_figura.png`);
    await page.getByTestId('camara-consejos').locator('summary').click();
    await page.getByTestId('camara-consejos').getByText('Sin flash.').waitFor();
    await page.waitForTimeout(250);
    await shot(page, `${name}_consejos.png`);
  });

  await withCamera(aviso, contextOptions, async (page) => {
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('foto-frontal-camara').click();
    await waitForCameraFrame(page);
    await page.getByTestId('camara-disparar').click();
    await page.getByTestId('camara-preview').waitFor();
    await page.getByTestId('camara-aviso').waitFor();
    await shot(page, `${name}_vista_previa_aviso.png`);
  });

  await withCamera(frontal, contextOptions, async (page) => {
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('foto-frontal-camara').click();
    await waitForCameraFrame(page);
    await page.getByTestId('camara-disparar').click();
    await page.getByTestId('camara-usar').click();
    await page.locator('.photo-stage img').first().waitFor();
  });

  await withCamera(trasera, contextOptions, async (page) => {
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('foto-frontal').setInputFiles(path.join(fixtures, 'mini-frontal.png'));
    await page.locator('.photo-stage img').first().waitFor();
    await page.getByTestId('foto-trasera-camara').click();
    await waitForCameraFrame(page);
    await page.getByTestId('overlay-trasera').waitFor();
    await shot(page, `${name}_visor_overlay_trasera.png`);
  });

  await withCamera(botes, contextOptions, async (page, context) => {
    await enterDemo(page);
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
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, `${name}_fotos_pendientes.png`);
  });
}

await captureFlow('movil', {
  ...devices['Pixel 7'],
  viewport: { width: 390, height: 844 },
}, { width: 720, height: 1280 });

await captureFlow('escritorio', {
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
}, { width: 1280, height: 720 });

console.log('camera screenshots written');
