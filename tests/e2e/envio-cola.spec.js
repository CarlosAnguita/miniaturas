import { test, expect } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGitHubMock } from './mock-github.js';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');

async function mockGithub(page) {
  const mock = createGitHubMock();
  const gate = { offline: false };
  await page.route('https://api.github.com/**', (route) => {
    if (gate.offline) return route.abort('internetdisconnected');
    return mock.handle(route);
  });
  mock.gate = gate;
  return mock;
}

async function connect(page) {
  await page.addInitScript(() => {
    window.__MINIATURAS_ESPERA_MS = 1500;
    window.__MINIATURAS_POLL_MS = 400;
    window.__MINIATURAS_DEMO_HOLD = true;
  });
  await page.goto('/');
  await page.getByTestId('token-input').fill('github_pat_test_token_e2e');
    await page.getByTestId('connect-btn').click();
    await expect(page.getByRole('heading', { name: 'Tus proyectos' })).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Tus proyectos' })).toBeVisible();
}

function fotosYSolicitudes(mock) {
  const fotos = [...mock.files.keys()].filter((k) => k.startsWith('fotos/') && k.endsWith('.jpg'));
  const sols = [...mock.files.keys()].filter((k) => k.startsWith('solicitudes/') && k.endsWith('.json'));
  return { fotos, sols };
}

test.describe('cola de envíos con API simulada', () => {
  test('pinturas: sin red, recarga y al volver la red sube una sola vez y en orden', async ({ page, context }) => {
    const mock = await mockGithub(page);
    await connect(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-input').setInputFiles(path.join(fixtures, 'botes.png'));
    await expect(page.getByTestId('botes-miniaturas')).toBeVisible();
    mock.gate.offline = true;
    await context.setOffline(true);
    await page.getByTestId('enviar-pinturas').click();
    await expect(page.getByTestId('espera-pendiente')).toBeVisible();
    await expect(page.getByTestId('espera-pendiente')).toContainText('Pendiente de enviar');
    await expect(page.getByTestId('espera-pendiente')).toContainText('vuelva la conexión');
    await expect(page.getByText('Pendiente de enviar: se enviará solo cuando vuelva la conexión')).toHaveCount(1);
    await expect(page.locator('.brand span')).toHaveText('Aún no se ha enviado');
    await expect(page.getByTestId('reintentar-fotos')).toBeVisible();
    await expect(page.getByTestId('descartar-envio')).toBeVisible();
    await expect(page.getByText('Pincelín está trabajando')).toHaveCount(0);
    expect(fotosYSolicitudes(mock).sols).toHaveLength(0);

    await page.reload();
    await expect(page.getByTestId('espera-pendiente')).toBeVisible();
    await expect(page.locator('.brand span')).toHaveText('Aún no se ha enviado');
    mock.gate.offline = false;
    await context.setOffline(false);
    await expect.poll(() => fotosYSolicitudes(mock).sols.length).toBe(1);
    const { fotos, sols } = fotosYSolicitudes(mock);
    expect(fotos.length).toBe(1);
    const writes = mock.state.writes.filter((p) => p.startsWith('fotos/') || p.startsWith('solicitudes/'));
    expect(writes.filter((p) => p.startsWith('fotos/')).length).toBe(1);
    expect(writes.filter((p) => p.startsWith('solicitudes/')).length).toBe(1);
    expect(writes.findIndex((p) => p.startsWith('fotos/'))).toBeLessThan(writes.findIndex((p) => p.startsWith('solicitudes/')));
    expect(sols).toHaveLength(1);
    await expect(page.getByTestId('espera-pendiente')).toHaveCount(0);
    await expect.poll(async () => {
      const sub = page.locator('.brand span');
      if (await sub.count()) return (await sub.textContent()) !== 'Aún no se ha enviado';
      return true;
    }).toBe(true);
  });

  test('guía: sin red, recarga y al volver la red sube fotos, proyecto y solicitud en orden', async ({ page, context }) => {
    const mock = await mockGithub(page);
    await connect(page);
    await page.getByRole('navigation').getByRole('button', { name: 'Nuevo proyecto' }).click();
    await page.getByTestId('nombre-proyecto').fill('Cola de guía');
    await page.getByTestId('foto-frontal').setInputFiles(path.join(fixtures, 'mini-frontal.png'));
    await expect(page.locator('.photo-stage img').first()).toBeVisible();
    await page.getByTestId('foto-trasera').setInputFiles(path.join(fixtures, 'mini-trasera.png'));
    await page.getByTestId('paso-proyecto-siguiente').click();
    await page.getByTestId('paso-proyecto-siguiente').click();
    await page.getByTestId('paso-proyecto-siguiente').click();
    mock.gate.offline = true;
    await context.setOffline(true);
    await page.getByTestId('enviar-guia').click();
    await expect(page.getByTestId('espera-pendiente')).toBeVisible();
    await expect(page.getByTestId('espera-pendiente')).toContainText('vuelva la conexión');
    await expect(page.getByText('Pendiente de enviar: se enviará solo cuando vuelva la conexión')).toHaveCount(1);
    await expect(page.locator('.brand span')).toHaveText('Aún no se ha enviado');
    await expect(page.getByText('Pincelín está trabajando')).toHaveCount(0);
    expect([...mock.files.keys()].filter((k) => k.startsWith('solicitudes/') && k.endsWith('.json'))).toHaveLength(0);

    await page.reload();
    await expect(page.getByTestId('espera-pendiente')).toBeVisible();
    mock.gate.offline = false;
    await context.setOffline(false);
    await expect.poll(() => [...mock.files.keys()].filter((k) => k.startsWith('solicitudes/') && k.endsWith('.json')).length).toBe(1);

    const writes = mock.state.writes.filter((p) => (
      p.startsWith('fotos/') || p.startsWith('proyectos/') || p.startsWith('solicitudes/')
    ));
    const fotoWrites = writes.filter((p) => p.startsWith('fotos/'));
    const proyWrites = writes.filter((p) => p.startsWith('proyectos/') && p.endsWith('.json'));
    const solWrites = writes.filter((p) => p.startsWith('solicitudes/'));
    expect(fotoWrites).toHaveLength(2);
    expect(new Set(fotoWrites).size).toBe(2);
    expect(solWrites).toHaveLength(1);
    expect(proyWrites.length).toBeGreaterThanOrEqual(1);
    const lastFoto = Math.max(...fotoWrites.map((p) => writes.indexOf(p)));
    const firstProy = writes.findIndex((p) => p.startsWith('proyectos/') && p.endsWith('.json'));
    const firstSol = writes.findIndex((p) => p.startsWith('solicitudes/'));
    expect(lastFoto).toBeLessThan(firstProy);
    expect(firstProy).toBeLessThan(firstSol);
    await expect(page.getByTestId('espera-pendiente')).toHaveCount(0);
    await expect.poll(async () => {
      const sub = page.locator('.brand span');
      if (await sub.count()) return (await sub.textContent()) !== 'Aún no se ha enviado';
      return true;
    }).toBe(true);
  });

  test('un token caducado deja el envío en cola y muestra el motivo real', async ({ page }) => {
    const mock = await mockGithub(page);
    await connect(page);
    mock.state.authFail = true;
    await page.getByRole('navigation').getByRole('button', { name: 'Inventario' }).click();
    await page.getByTestId('foto-botes').click();
    await page.getByTestId('botes-input').setInputFiles(path.join(fixtures, 'botes.png'));
    await page.getByTestId('enviar-pinturas').click();
    await expect(page.getByTestId('espera-pendiente')).toBeVisible();
    await expect(page.getByTestId('envio-motivo')).toContainText('token');
    await expect(page.getByTestId('espera-pendiente')).toContainText('token');
    await expect(page.getByText(/token no es válido|caducado/i)).toHaveCount(1);
    await expect(page.locator('.brand span')).toHaveText('Aún no se ha enviado');
    await expect(page.getByTestId('espera-pendiente')).not.toContainText('vuelva la conexión');
    await expect(page.getByTestId('reintentar-fotos')).toBeVisible();
    await expect(page.getByTestId('descartar-envio')).toBeVisible();
    await page.waitForTimeout(2500);
    await expect(page.getByTestId('envio-motivo')).toContainText('token');
    expect(fotosYSolicitudes(mock).sols).toHaveLength(0);
    await page.getByTestId('reintentar-fotos').click();
    await expect(page.getByTestId('envio-motivo')).toContainText('token');
    await expect(page.getByTestId('espera-pendiente')).toContainText('token');
    expect(fotosYSolicitudes(mock).sols).toHaveLength(0);
  });
});
