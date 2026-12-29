import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGitHubMock } from './mock-github.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

async function mockGithub(page) {
  const mock = createGitHubMock();
  await page.route('https://api.github.com/**', (route) => mock.handle(route));
  return mock;
}

test.describe('flujo completo con API simulada', () => {
  test('conecta, inventaría, crea proyecto, espera, revisa y pinta un paso', async ({ page }) => {
    await mockGithub(page);
    await page.addInitScript(() => {
      window.__MINIATURAS_ESPERA_MS = 60_000;
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Conectar este dispositivo' })).toBeVisible();
    await page.getByTestId('token-input').fill('github_pat_test_token_e2e');
    await page.getByTestId('connect-btn').click();
    await expect(page.getByRole('heading', { name: 'Tus proyectos' })).toBeVisible();

    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await expect(page.getByRole('heading', { name: 'Antes de fotografiar' })).toBeVisible();
    await expect(page.getByText('Usa luz neutra')).toBeVisible();
    await page.getByTestId('botes-input').setInputFiles(path.join(fixtures, 'botes.png'));
    await page.getByTestId('enviar-pinturas').click();
    await expect(page.getByTestId('espera')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pincelín está trabajando' })).toBeVisible();
    await expect(page.getByTestId('revision-pinturas')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Confianza media')).toBeVisible();
    await expect(page.getByText('Confianza baja')).toBeVisible();
    await expect(page.getByText('Posible duplicado')).toBeVisible();
    await page.getByTestId('guardar-revision').click();
    await expect(page.getByTestId('paint-list')).toBeVisible();
    await expect(page.getByTestId('paint-list').getByText('Ocre dudoso')).toBeVisible();

    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('nombre-proyecto').fill('Explorador de prueba');
    await page.getByTestId('foto-frontal').setInputFiles(path.join(fixtures, 'mini-frontal.png'));
    await expect(page.locator('.photo-stage img').first()).toBeVisible();
    await page.getByTestId('foto-trasera').setInputFiles(path.join(fixtures, 'mini-trasera.png'));
    await page.getByTestId('esquema-texto').fill('Capa verde y escudo rojo');
    await page.getByTestId('atajo-tres').click();
    await expect(page.getByTestId('luz-aprox')).toBeVisible();
    await expect(page.getByTestId('notas-guia')).toBeVisible();
    await expect(page.getByTestId('notas-guia-ayuda')).toHaveText('Di si es tropa o pieza de vitrina y qué ambientación buscas.');
    await page.getByTestId('notas-guia-input').fill('Pieza de vitrina. Ambientación de bosque.');
    await page.getByTestId('enviar-guia').click();
    await expect(page.getByTestId('espera')).toBeVisible();
    await expect(page.getByTestId('resultado')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Pinturas que faltan')).toBeVisible();
    await page.getByRole('button', { name: 'Trasera' }).click();
    await page.getByRole('button', { name: 'Frontal' }).click();
    await page.getByTestId('abrir-guia').click();
    await expect(page.getByTestId('guia-paso')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Imprimar en negro' })).toBeVisible();

    for (let i = 0; i < 4; i += 1) {
      await page.getByTestId('paso-siguiente').click();
    }
    await expect(page.getByTestId('pintura-faltante')).toBeVisible();
    await expect(page.getByText('Pintura que falta')).toBeVisible();
    await expect(page.getByText('Hace falta un violeta medio')).toBeVisible();
    await page.getByTestId('marcar-hecho').click();
    await expect(page.getByTestId('marcar-hecho')).toHaveText('Paso hecho');
    await page.getByTestId('indice-pasos').click();
    await expect(page.getByRole('heading', { name: 'Índice' })).toBeVisible();
  });
});

test.describe('modo demo', () => {
  test('muestra datos de ejemplo y la guía con pintura faltante', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('demo-btn').click();
    await expect(page.getByTestId('demo-banner')).toBeVisible();
    await expect(page.getByTestId('proyecto-demo-proyecto-listo')).toBeVisible();
    await page.getByTestId('proyecto-demo-proyecto-listo').click();
    await expect(page.getByTestId('resultado')).toBeVisible();
    await page.getByTestId('abrir-guia').click();
    await page.getByTestId('indice-pasos').click();
    await page.getByRole('button', { name: /Forro de la capa/ }).click();
    await expect(page.getByTestId('pintura-faltante')).toBeVisible();
    await expect(page.getByText('Pintura que falta')).toBeVisible();
  });
});
