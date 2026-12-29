import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const y4m = path.join('/tmp', 'miniaturas-vertical-720x1280.y4m');

function writeVerticalY4m(file) {
  const width = 720;
  const height = 1280;
  const ySize = width * height;
  const uvSize = (width / 2) * (height / 2);
  const frame = Buffer.alloc(ySize + uvSize * 2, 128);
  frame.fill(180, 0, ySize);
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F8:1 Ip A1:1 C420\nFRAME\n`);
  writeFileSync(file, Buffer.concat([header, frame, Buffer.from('FRAME\n'), frame]));
}

writeVerticalY4m(y4m);

test.use({
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-video-capture=${y4m}`,
    ],
  },
});

async function assertInside(stage, locator, label) {
  const outer = await stage.boundingBox();
  const inner = await locator.boundingBox();
  expect(outer, `${label} stage`).toBeTruthy();
  expect(inner, `${label} caja`).toBeTruthy();
  expect(inner.x).toBeGreaterThanOrEqual(outer.x - 1);
  expect(inner.y).toBeGreaterThanOrEqual(outer.y - 1);
  expect(inner.x + inner.width).toBeLessThanOrEqual(outer.x + outer.width + 1);
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height + 1);
}

async function videoContentBox(page) {
  return page.evaluate(() => {
    const stage = document.querySelector('.camera-stage');
    const video = document.querySelector('video.camera-video');
    const stageRect = stage.getBoundingClientRect();
    const viewRect = video.getBoundingClientRect();
    const scale = Math.min(viewRect.width / video.videoWidth, viewRect.height / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    return {
      stage: { x: stageRect.x, y: stageRect.y, width: stageRect.width, height: stageRect.height },
      content: {
        x: viewRect.x + (viewRect.width - width) / 2,
        y: viewRect.y + (viewRect.height - height) / 2,
        width,
        height,
      },
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
    };
  });
}

function assertContentInside(box, label) {
  const { stage, content } = box;
  expect(content.x, `${label} izquierda`).toBeGreaterThanOrEqual(stage.x - 1);
  expect(content.y, `${label} arriba`).toBeGreaterThanOrEqual(stage.y - 1);
  expect(content.x + content.width, `${label} derecha`).toBeLessThanOrEqual(stage.x + stage.width + 1);
  expect(content.y + content.height, `${label} abajo`).toBeLessThanOrEqual(stage.y + stage.height + 1);
  expect(content.width, `${label} ancho`).toBeGreaterThan(40);
  expect(content.height, `${label} alto`).toBeGreaterThan(40);
}

async function assertVisorEntero(page, label) {
  const stage = page.getByTestId('camara-stage');
  await page.waitForFunction(() => {
    const video = document.querySelector('video.camera-video');
    return Boolean(video && video.videoWidth === 720 && video.videoHeight === 1280);
  });
  const box = await videoContentBox(page);
  expect(box.videoWidth).toBe(720);
  expect(box.videoHeight).toBe(1280);
  assertContentInside(box, `${label} vídeo`);
  await assertInside(stage, page.locator('video.camera-video'), `${label} elemento vídeo`);
  await assertInside(stage, page.getByTestId('camara-overlay'), `${label} overlay`);
}

for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 640 }]) {
  test(`vídeo vertical cabe entero en ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await page.getByTestId('demo-btn').click();
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('foto-frontal-camara').click();
    await page.getByTestId('camara-visor').waitFor();
    await assertVisorEntero(page, 'frontal');
    await assertInside(page.getByTestId('camara-stage'), page.getByTestId('overlay-frontal'), 'guía');
    await assertInside(page.getByTestId('camara-stage'), page.getByTestId('camera-marco'), 'marco');
    const hint = await page.getByTestId('camara-ayuda').boundingBox();
    const stageBox = await page.getByTestId('camara-stage').boundingBox();
    expect(hint.y + hint.height).toBeLessThanOrEqual(stageBox.y + 1);

    await page.getByTestId('camara-consejos').locator('summary').click();
    await expect(page.getByTestId('camara-consejos').getByText('Sin flash.')).toBeVisible();
    await assertVisorEntero(page, 'frontal con consejos');
    await assertInside(page.getByTestId('camara-stage'), page.getByTestId('overlay-frontal'), 'guía con consejos');
    await assertInside(page.getByTestId('camara-stage'), page.getByTestId('camera-marco'), 'marco con consejos');

    await page.getByTestId('camara-cerrar').click();
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-camara').click();
    await assertVisorEntero(page, 'pinturas');
    await assertInside(page.getByTestId('camara-stage'), page.getByTestId('overlay-pinturas'), 'guía pinturas');
    await assertInside(page.getByTestId('camara-stage'), page.locator('.camera-guia-rect'), 'rectángulo pinturas');
  });
}
