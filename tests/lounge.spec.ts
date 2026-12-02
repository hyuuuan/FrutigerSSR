import { test, expect, type Page } from '@playwright/test';

async function enter(page: Page, path = '/?verify') {
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 50000 });
}

test('loads WebGPU with the expected preset and verifies settings and diagnostics', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await enter(page);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'webgpu');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('select[name="preset"]')).toHaveValue('high');
  await page.locator('select[name="preset"]').selectOption('medium');
  await page.getByText('Advanced graphics').click();
  await page.locator('select[name="shadows"]').selectOption('low');
  await expect(page.locator('select[name="preset"]')).toHaveValue('custom');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeHidden();
  await page.keyboard.press('F3');
  await expect(page.getByLabel('Rendering statistics')).toContainText('WebGPU');
  await page.getByLabel('Diagnostic view').selectOption('normals');
  await page.getByLabel('Diagnostic view').selectOption('beauty');
  await page.getByLabel('Planar pass').selectOption('off');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 50_000 });
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.locator('select[name="preset"]')).toHaveValue('custom');
  await page.getByText('Advanced graphics').click();
  await expect(page.locator('select[name="shadows"]')).toHaveValue('low');
  expect(errors).toEqual([]);
});

test('moves, looks, collides, and pauses in forced WebGL 2', async ({ page }) => {
  await enter(page, '/?verify&backend=webgl');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'webgl2');
  const pose = () => page.evaluate(() => (window as any).loungeVerification.camera() as number[]);
  const direction = () => page.evaluate(() => (window as any).loungeVerification.angle() as number[]);
  const first = await pose();
  const angles = await direction();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(220);
  expect(await page.evaluate(() => document.pointerLockElement?.tagName ?? null)).toBe('CANVAS');
  await page.mouse.move(610, 310);
  await page.mouse.move(643, 323);
  await expect.poll(async () => (await direction())[0]).not.toEqual(angles[0]);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(750);
  await page.keyboard.up('KeyW');
  const walked = await pose();
  expect(walked[2]).toBeLessThan(first[2] - .45);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(750);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  const ran = await pose();
  expect(walked[2] - ran[2]).toBeGreaterThan(first[2] - walked[2]);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(3200);
  await page.keyboard.up('KeyW');
  expect((await pose())[2]).toBeGreaterThan(-7.70);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.pointerLockElement)).toBeNull();
  await page.setViewportSize({ width: 960, height: 540 });
  await expect.poll(() => page.evaluate(() => (window as any).loungeVerification.stats().resolution[0])).toBeLessThan(960);
});

test('recovers from an asset request failure', async ({ page }) => {
  await page.route('**/lounge/scene.json', route => route.abort());
  await page.goto('/?verify');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute('**/lounge/scene.json');
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 50000 });
});

test('toggles fullscreen from the menu', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Fullscreen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Exit fullscreen' })).toBeVisible();
  await page.getByRole('button', { name: 'Exit fullscreen' }).click();
  await expect(page.getByRole('button', { name: 'Fullscreen', exact: true })).toBeVisible();
});

test('walking into the polished sphere moves its rigid body', async ({ page }) => {
  await enter(page);
  const report = () => page.evaluate(() => {
    const api = (window as any).loungeVerification;
    return { ball: api.sphere() as number[], eye: api.camera() as number[] };
  });
  const initial = await report();
  await page.evaluate(ball => (window as any).loungeVerification.aim([ball[0], 1.64, ball[2]]), initial.ball);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  try {
    await expect.poll(async () => {
      const { ball } = await report();
      return Math.hypot(ball[0] - initial.ball[0], ball[2] - initial.ball[2]);
    }, { timeout: 9000 }).toBeGreaterThan(.18);
  } finally {
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.press('Escape');
  }
});

async function walkTo(page: Page, x: number, z: number, tolerance = .38) {
  await page.evaluate(({ x, z }) => {
    const api = (window as any).loungeVerification;
    api.aim([x, api.camera()[1], z]);
  }, { x, z });
  await page.keyboard.down('KeyW');
  try {
    await expect.poll(() => page.evaluate(({ x, z }) => {
      const position = (window as any).loungeVerification.camera() as number[];
      return Math.hypot(position[0] - x, position[2] - z);
    }, { x, z }), { timeout: 12_000, intervals: [60, 70, 80], message: `Walk to (${x}, ${z})` }).toBeLessThan(tolerance);
  } finally {
    await page.keyboard.up('KeyW');
  }
}

test('walks through both new portals from the original lounge', async ({ page }) => {
  await enter(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await walkTo(page, -2.80, 9.85);
  await walkTo(page, -2.80, 5.75);
  await walkTo(page, -1.20, 4.58);
  await walkTo(page, -1.45, -2.02);
  await walkTo(page, -10.45, -2.06);
});

test('climbs the gallery staircase on its physics treads', async ({ page }) => {
  await enter(page, '/?verify&room=gallery');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const waypoint = (degrees: number) => {
    const a = degrees * Math.PI / 180;
    return [-18.90 + 1.55 * Math.cos(a), -5.10 + 1.55 * Math.sin(a)] as const;
  };
  await walkTo(page, ...waypoint(70), .26);
  for (const angle of [45, 16, -13, -43, -65]) await walkTo(page, ...waypoint(angle), .25);
  expect(await page.evaluate(() => (window as any).loungeVerification.camera()[1])).toBeGreaterThan(2.91);
});

test('opens the garden door and crosses the skywalks into all three buildings', async ({ page }) => {
  test.setTimeout(150_000);
  await enter(page);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const eyeHeight = () => page.evaluate(() => (window as any).loungeVerification.camera()[1] as number);

  for (const [x, z] of [[5.34, 5.13], [10, 5.13], [12.7, 5.13], [13.95, 6.56], [14.8, 8.25], [16, 10.7], [17.4, 15],
    [17.85, 19], [20.6, 21.8], [24.2, 21.3], [24.5, 20.15], [24.5, 16.9]]) await walkTo(page, x, z);
  expect(await eyeHeight()).toBeGreaterThan(5.6);

  for (const [x, z] of [[24.5, 10.4], [24.5, 8.23], [23.54, 5.83], [22.08, 2.46], [22, -2.3],
    [22, -4.2]]) await walkTo(page, x, z);
  expect(await eyeHeight()).toBeGreaterThan(5.6);

  for (const [x, z] of [[29.12, -4.2], [31.5, -2.66], [33.76, -.95], [37.9, -.8]]) await walkTo(page, x, z);
  expect(await eyeHeight()).toBeGreaterThan(5.6);
  for (const [x, z] of [[48.7, -.8], [51.13, .4], [53, 4.18], [52.58, 9.7], [49.35, 12.83],
    [46.83, 13.62], [43.9, 13.7]]) await walkTo(page, x, z);
  expect(await eyeHeight()).toBeLessThan(1.9);
});
