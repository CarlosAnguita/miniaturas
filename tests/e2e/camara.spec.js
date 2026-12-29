import { test, expect } from '@playwright/test';

async function enterDemo(page) {
  await page.goto('/');
  await page.getByTestId('demo-btn').click();
  await expect(page.getByTestId('demo-banner')).toBeVisible();
}

test.describe('cámara in-app en modo demo', () => {
  test('visor frontal, overlay, consejos, disparo y usar', async ({ page }) => {
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await expect(page.getByTestId('foto-frontal-camara')).toBeVisible();
    await expect(page.getByTestId('foto-frontal-galeria')).toBeVisible();
    await page.getByTestId('foto-frontal-camara').click();
    await expect(page.getByTestId('camara-visor')).toBeVisible();
    await page.waitForFunction(() => {
      const video = document.querySelector('video.camera-video');
      const overlay = document.querySelector('.camera-overlay');
      return Boolean(video && video.videoWidth > 0 && overlay && overlay.getBoundingClientRect().width > 40);
    });
    await expect(page.getByTestId('overlay-frontal')).toBeVisible();
    await expect(page.getByTestId('camera-marco')).toBeVisible();
    await expect(page.locator('.camera-silueta')).toHaveCount(0);
    await expect(page.getByTestId('camara-ayuda')).toHaveText('Encuadra la figura entera con la peana y un poco de margen');
    const stageBox = await page.getByTestId('camara-stage').boundingBox();
    const hintBox = await page.getByTestId('camara-ayuda').boundingBox();
    const marcoBox = await page.getByTestId('camera-marco').boundingBox();
    const overlayBox = await page.getByTestId('camara-overlay').boundingBox();
    expect(hintBox.y + hintBox.height).toBeLessThanOrEqual(stageBox.y + 1);
    expect(marcoBox.width / overlayBox.width).toBeGreaterThan(0.74);
    expect(marcoBox.width / overlayBox.width).toBeLessThan(0.86);
    expect(marcoBox.height / overlayBox.height).toBeGreaterThan(0.74);
    expect(marcoBox.height / overlayBox.height).toBeLessThan(0.86);
    await page.getByTestId('camara-consejos').locator('summary').click();
    await expect(page.getByTestId('camara-consejos').getByText('Sin flash.')).toBeVisible();
    const tipsBox = await page.getByTestId('camara-consejos').boundingBox();
    const barBox = await page.locator('.camera-live-bar').boundingBox();
    expect(tipsBox.width).toBeGreaterThan(barBox.width - 28);
    await page.getByTestId('camara-disparar').click();
    await expect(page.getByTestId('camara-preview')).toBeVisible();
    await expect(page.getByTestId('camara-usar')).toBeEnabled();
    await expect(page.getByTestId('camara-usar')).toBeVisible();
    await expect(page.getByTestId('camara-repetir')).toBeVisible();
    await page.getByTestId('camara-usar').click();
    await expect(page.getByTestId('camara-visor')).toHaveCount(0);
    await expect(page.locator('.photo-stage img').first()).toBeVisible();
  });

  test('overlay de trasera y de pinturas, y cierre con X', async ({ page }) => {
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('foto-frontal-camara').click();
    await page.getByTestId('camara-disparar').click();
    await expect(page.getByTestId('camara-preview')).toBeVisible();
    await expect(page.getByTestId('camara-usar')).toBeEnabled();
    await page.getByTestId('camara-usar').click();
    await expect(page.getByTestId('camara-visor')).toHaveCount(0);
    await expect(page.locator('.photo-stage img').first()).toBeVisible();

    await page.getByTestId('foto-trasera-camara').click();
    await expect(page.getByTestId('overlay-trasera')).toBeVisible();
    await expect(page.getByTestId('camera-marco')).toBeVisible();
    await expect(page.getByTestId('camara-ref-frontal')).toBeVisible();
    await expect(page.locator('.camera-silueta')).toHaveCount(0);
    await expect(page.getByTestId('camara-ayuda')).toHaveText('Gira la figura 180° sin mover la cámara');
    await page.getByTestId('camara-cerrar').click();
    await expect(page.getByTestId('camara-visor')).toHaveCount(0);

    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-camara').click();
    await expect(page.getByTestId('overlay-pinturas')).toBeVisible();
    await expect(page.getByTestId('camara-ayuda')).toHaveText('Que la etiqueta se lea y el tapón no tape el nombre');
    const pinturasStage = await page.getByTestId('camara-stage').boundingBox();
    const pinturasHint = await page.getByTestId('camara-ayuda').boundingBox();
    expect(pinturasHint.y + pinturasHint.height).toBeLessThanOrEqual(pinturasStage.y + 1);
    await page.getByTestId('camara-cerrar').click();
    await expect(page.getByTestId('camara-visor')).toHaveCount(0);
  });

  test('sin conexión en demo deja fotos pendientes y permite reintentar', async ({ page, context }) => {
    await page.addInitScript(() => {
      window.__MINIATURAS_DEMO_HOLD = true;
    });
    await enterDemo(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-camara').click();
    await page.getByTestId('camara-disparar').click();
    await expect(page.getByTestId('camara-preview')).toBeVisible();
    await expect(page.getByTestId('camara-usar')).toBeEnabled();
    await page.getByTestId('camara-usar').click();
    await expect(page.getByText('1 foto(s) listas.')).toBeVisible();
    await context.setOffline(true);
    await page.getByTestId('enviar-pinturas').click();
    await expect(page.getByTestId('espera-pendiente')).toBeVisible();
    await expect(page.getByTestId('espera-pendiente')).toContainText('Pendiente de enviar');
    await expect(page.getByTestId('espera-pendiente')).toContainText('vuelva la conexión');
    await expect(page.getByText('Pendiente de enviar: se enviará solo cuando vuelva la conexión')).toHaveCount(1);
    await expect(page.locator('.brand span')).toHaveText('Aún no se ha enviado');
    await expect(page.getByTestId('reintentar-fotos')).toBeVisible();
    await expect(page.getByTestId('descartar-envio')).toBeVisible();
    await page.getByTestId('reintentar-fotos').click();
    await expect(page.getByTestId('espera-pendiente')).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByTestId('espera-pendiente')).toHaveCount(0);
    await expect(page.locator('.brand span')).toHaveText('Puede tardar unos minutos');
  });
});
