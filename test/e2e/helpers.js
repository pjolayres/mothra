import { expect } from '@playwright/test';
import path from 'path';

export const API = 'http://localhost:4174'; // fake Firefly on another origin, like GitHub Pages → your server
export const TOKEN = 'test-token';
export const IMAGES = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../fixtures/images');
export const img = (name) => path.join(IMAGES, `${name}.png`);

export async function resetServer(request) {
  await request.get(`${API}/__reset`);
}

export async function serverLog(request) {
  return (await request.get(`${API}/__log`)).json();
}

export async function connect(page, { base = API } = {}) {
  await page.goto('./');
  await page.getByLabel('Firefly III address').fill(base);
  await page.getByLabel('Personal Access Token').fill(TOKEN);
  await page.getByRole('button', { name: 'Connect' }).click();
  await expect(page.getByRole('heading', { name: 'Quick add' })).toBeVisible();
}

// Fails the test on uncaught errors and CSP violations.
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy|Refused to/i.test(m.text())) errors.push(`csp: ${m.text()}`);
  });
  return errors;
}
