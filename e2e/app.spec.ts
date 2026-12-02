import { test, expect } from '@playwright/test';
test('play pause reset seek and completion', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  await expect(page.getByText('Preparing 3D map…')).toBeHidden();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByTestId('speed')).not.toHaveText('0');
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const time = await page.getByTestId('sim-time').textContent();
  await page.waitForTimeout(350);
  await expect(page.getByTestId('sim-time')).toHaveText(time!);
  await page.getByLabel('Route progress').fill('1000');
  await expect(page.getByTestId('status')).toHaveText('completed');
  await expect(page.getByTestId('speed')).toHaveText('0');
  await expect(page.getByLabel('Route progress')).toHaveAttribute('aria-valuetext', '100% · 0 m remaining');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByTestId('sim-time')).toHaveText('0.0 s');
  await page.waitForTimeout(1100);
  expect(errors).toEqual([]);
  await page.screenshot({ path: 'test-results/desktop.png' });
});
test('GPS scenarios, vehicle profiles, bypass, map styles and camera controls', async ({ page }) => {
  await page.goto('./');
  await expect(page.getByText('Preparing 3D map…')).toBeHidden();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByLabel('Route progress').fill('100');
  await expect(page.getByText('Clearance conflict', { exact: true })).toBeVisible();
  await page.getByLabel('Height', { exact: true }).selectOption('3.5');
  await expect(page.getByText('No simulated conflict ahead', { exact: true })).toBeVisible();
  await page.getByLabel('SCENARIO', { exact: true }).selectOption('loss');
  await page.getByLabel('Route progress').fill('120');
  await expect(page.getByText('Position stale', { exact: true })).toBeVisible();
  await page.getByLabel('Route progress').fill('350');
  await expect(page.getByText('On route', { exact: true })).toBeVisible();
  await page.getByLabel('SCENARIO', { exact: true }).selectOption('detour');
  await page.getByLabel('Route progress').fill('150');
  await expect(page.getByText('Off route', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Use preset bypass' }).click();
  await expect(page.getByText('Coverage unknown', { exact: true })).toBeVisible();
  for (const name of ['2D north', '3D heading', 'Free orbit', 'Follow']) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
  await page.getByRole('button', { name: 'Light map' }).click();
  await expect(page.getByRole('button', { name: 'Dark map' })).toBeVisible();
  await page.getByLabel('Show raw & matched GPS').uncheck();
  await page.getByLabel('Vehicle position').selectOption('matched');
});
test('mobile controls fit and settings are usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await expect(page.getByText('Preparing 3D map…')).toBeHidden();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeInViewport();
  await expect(page.getByLabel('Route progress')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/mobile.png' });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('SCENARIO', { exact: true }).selectOption('noise');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
});
test('works without remote network services and survives resets/style reloads', async ({ page }) => {
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./');
  await expect(page.getByText('Preparing 3D map…')).toBeHidden();
  await expect(page.getByRole('alert')).toHaveCount(0);
  for (let i = 0; i < 20; i++) {
    await page.getByRole('button', { name: /^(Light|Dark) map$/ }).click();
    await expect(page.getByText('Preparing 3D map…')).toBeHidden();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByTestId('speed')).not.toHaveText('0');
  expect(errors).toEqual([]);
});
