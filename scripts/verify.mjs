import { mkdir, writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { chromium } from '@playwright/test';

const mode = process.argv[2] ?? 'visual';
const base = process.env.FRUTIGER_URL ?? 'http://127.0.0.1:5173';
const root = new URL('../verification/', import.meta.url);
const resolution = { width: Number(process.env.FRUTIGER_WIDTH ?? 1920), height: Number(process.env.FRUTIGER_HEIGHT ?? 1080) };
const browser = await chromium.launch({
  channel: 'chromium',
  headless: process.env.FRUTIGER_HEADED !== '1',
  args: ['--enable-unsafe-webgpu', '--disable-dawn-features=disallow_unsafe_apis'],
});

async function createPage(backend) {
  const page = await browser.newPage({ viewport: resolution, deviceScaleFactor: 1 });
  const errors = new Set();
  page.on('pageerror', error => errors.add(error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const line = message.text().split('\n')[0];
    if (/GPUValidation|pipeline creation failed|Shader Error|WebGL:|GLSL|Error:/i.test(line)) errors.add(line);
  });
  await page.goto(base + '/?verify' + (backend === 'webgl2' ? '&backend=webgl' : ''));
  await page.waitForFunction(() => document.body.dataset.ready || document.querySelector('[role="alert"]'), null, { timeout: 90000 });
  const actual = await page.locator('body').getAttribute('data-ready');
  if (actual !== backend) {
    const detail = await page.locator('[role="alert"]').allTextContents();
    throw new Error('Expected ' + backend + ', received ' + actual + ' ' + detail.join(' '));
  }
  return { page, errors };
}

function verifyErrors(errors) {
  if (errors.size) throw new Error([...errors].slice(0, 4).join('\n'));
}

function percentile(values, fraction) {
  const order = [...values].sort((a, b) => a - b);
  return order.length ? Number(order[Math.floor((order.length - 1) * fraction)].toFixed(2)) : null;
}

try {
  if (mode === 'visual') {
    const directory = new URL('browser/', root);
    await mkdir(directory, { recursive: true });
    for (const backend of ['webgpu', 'webgl2']) {
      if (process.env.FRUTIGER_BACKEND && process.env.FRUTIGER_BACKEND !== backend) continue;
      const { page, errors } = await createPage(backend);
      const names = (process.env.FRUTIGER_SHOTS ?? 'entrance,aquarium,window,gallery,suite').split(',');
      if (backend === 'webgpu' && names.includes('entrance') && !process.env.FRUTIGER_SHOTS) {
        await page.screenshot({ path: decodeURIComponent(new URL('play-menu.png', directory).pathname) });
      }
      await page.evaluate(() => window.loungeVerification.cleanView());
      for (const id of names) {
        await page.evaluate(name => window.loungeVerification.shot(name), id);
        await page.waitForTimeout(600);
        const target = new URL(backend + '-' + id + '.png', directory);
        await page.locator('canvas').screenshot({ path: decodeURIComponent(target.pathname) });
      }
      if (backend === 'webgpu' && names.includes('entrance')) {
        await page.evaluate(() => {
          window.loungeVerification.shot('entrance');
          window.loungeVerification.setSphere([.92, .32, .8]);
        });
        await page.waitForTimeout(300);
        await page.locator('canvas').screenshot({ path: decodeURIComponent(new URL('sphere-before.png', directory).pathname) });
        await page.evaluate(() => window.loungeVerification.setSphere([-.55, .32, .9]));
        await page.waitForTimeout(400);
        await page.locator('canvas').screenshot({ path: decodeURIComponent(new URL('sphere-after.png', directory).pathname) });
      }
      verifyErrors(errors);
      console.log(backend, await page.evaluate(() => window.loungeVerification.stats()));
      await page.close();
    }
  } else if (mode === 'benchmark' || mode === 'profile') {
    if (resolution.width !== 1920 || resolution.height !== 1080) throw new Error('The benchmark requires 1920 × 1080.');
    const { page, errors } = await createPage('webgpu');
    await page.waitForTimeout(2200);
    const duration = Number(process.env.FRUTIGER_BENCHMARK_SECONDS ?? 60);
    const phases = mode === 'profile' ? [null, 'planar', 'ssr', 'ao', 'bloom'] :
      Array(Number(process.env.FRUTIGER_BENCHMARK_RUNS ?? 3)).fill(null);
    const secondsPerRun = mode === 'profile' ? 8 : duration;
    const runs = [];
    for (const [i, disabled] of phases.entries()) {
      if (mode === 'profile') {
        await page.evaluate(pass => window.loungeVerification.activateBenchmark(pass), disabled);
        await page.evaluate(() => new Promise(resolve => {
          let frames = 0;
          const step = () => {
            if (++frames === 45) resolve();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }));
      }
      await page.evaluate(pass => window.loungeVerification.activateBenchmark(pass), disabled);
      await page.waitForTimeout(secondsPerRun * 1000);
      const result = await page.evaluate(() => window.loungeVerification.endBenchmark());
      const { samples, cpu, draws, gpu, ...renderer } = result;
      const settled = samples.slice(3).filter(value => value > 0);
      const seconds = settled.reduce((sum, value) => sum + value, 0) / 1000;
      const report = {
        run: i + 1, disabled, frames: settled.length,
        meanFps: Number((settled.length / seconds).toFixed(2)),
        medianFrameMs: percentile(settled, .5), p95FrameMs: percentile(settled, .95),
        medianCpuMs: percentile(cpu, .5), p95CpuMs: percentile(cpu, .95),
        medianSampledGpuMs: percentile(gpu, .5), p95SampledGpuMs: percentile(gpu, .95),
        medianDrawCalls: percentile(draws, .5), ...renderer,
      };
      runs.push(report);
      console.log('Run', i + 1, JSON.stringify(report));
      verifyErrors(errors);
      await page.waitForTimeout(150);
    }
    const destination = process.env.FRUTIGER_BENCHMARK_OUTPUT ?? decodeURIComponent(new URL(mode + '.json', root).pathname);
    const host = { machine: process.env.FRUTIGER_MACHINE ?? cpus()[0]?.model ?? process.platform, arch: process.arch, browser: 'Chromium ' + browser.version(), headless: process.env.FRUTIGER_HEADED !== '1' };
    await writeFile(destination, JSON.stringify({ host, duration: secondsPerRun, runs }, null, 2) + '\n');
  } else {
    throw new Error('Expected visual, benchmark or profile.');
  }
} finally {
  await browser.close();
}
