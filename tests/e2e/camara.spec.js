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
    await expect(page.getByTestId('overlay-frontal')).toBeVisible();
    await expect(page.getByText('Encuadra la figura entera con la peana y un poco de margen')).toBeVisible();
    await page.getByTestId('camara-consejos').locator('summary').click();
    await expect(page.getByTestId('camara-consejos').getByText('Sin flash.')).toBeVisible();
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
    await expect(page.getByText('Gira la figura 180° sin mover la cámara')).toBeVisible();
    await page.getByTestId('camara-cerrar').click();
    await expect(page.getByTestId('camara-visor')).toHaveCount(0);

    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-camara').click();
    await expect(page.getByTestId('overlay-pinturas')).toBeVisible();
    await expect(page.getByText('Que la etiqueta se lea y el tapón no tape el nombre')).toBeVisible();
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
    await expect(page.getByTestId('fotos-pendientes')).toBeVisible();
    await expect(page.getByTestId('fotos-pendientes')).toContainText('Pendiente de enviar');
    await expect(page.getByTestId('espera-pendiente')).toContainText('vuelva la conexión');
    await expect(page.getByTestId('reintentar-fotos')).toBeVisible();
    await page.getByTestId('reintentar-fotos').click();
    await expect(page.getByTestId('fotos-pendientes')).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByTestId('fotos-pendientes')).toHaveCount(0);
  });
});
