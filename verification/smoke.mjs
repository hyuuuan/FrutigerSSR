import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-unsafe-webgpu', '--disable-dawn-features=disallow_unsafe_apis'] });
try {
  for (const mode of ['webgpu', 'webgl2']) {
    const page = await browser.newPage({ viewport: { width: 320, height: 160 } });
    page.on('pageerror', error => console.error(error.message));
    page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()); });
    await page.goto('http://127.0.0.1:5173/verification/smoke.html?' + mode);
    await page.waitForFunction(() => document.body.dataset.ready);
    const actual = await page.locator('body').getAttribute('data-ready');
    const png = await page.locator('canvas').screenshot();
    if (actual !== mode) throw new Error('Expected ' + mode + ', received ' + actual);
    console.log(mode, 'rendered an actual TSL draw', png.length, 'PNG bytes');
    await page.close();
  }
} finally {
  await browser.close();
}
