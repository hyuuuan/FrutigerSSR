import { Euler, Vector3 } from 'three/webgpu';
import { loadLounge, type Triple } from './assets';
import { FirstPersonInput } from './input';
import { LoungePhysics } from './physics';
import { LoungeRenderer } from './render/engine';
import { loadPreferences, presets, savePreferences, type Preferences } from './settings';
import { LoungeUI, type PassSwitches } from './ui';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
const params = new URLSearchParams(location.search);

async function start() {
  let engine: LoungeRenderer;
  let pendingEngine: LoungeRenderer | undefined;
  let preferences: Preferences;
  let input: FirstPersonInput;
  let active = false;
  let entered = false;
  let debug = params.has('debug');
  let lastRendered = 0;
  let benchmarkStart: number | undefined;
  const samples: number[] = [];
  const cpu: number[] = [];
  const gpu: number[] = [];
  const draws: number[] = [];
  let lockedTime: number | null = null;
  const ui = new LoungeUI(app, {
    enter: () => {
      active = true;
      entered = true;
      ui.playing(true, true);
      input.start();
    },
    fullscreen: async () => {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await app.requestFullscreen();
    },
    apply: (value) => {
      preferences = value;
      engine.apply(value);
      input.sensitivity = value.sensitivity;
      savePreferences(value);
    },
    diagnostics: (mode, overrides) => engine.setDebug(mode, overrides),
  });

  try {
    const forceWebGL = params.get('backend') === 'webgl';
    const load = async (force: boolean) => {
      const assets = await loadLounge(ratio => ui.progress(ratio));
      const requestedRoom = params.get('room');
      const room = requestedRoom === 'gallery' || requestedRoom === 'suite' ? requestedRoom : assets.suite.spawn;
      const spawn = assets.suite.cameras.find(shot => shot.id === room) ??
        assets.suite.cameras.find(shot => shot.id === assets.suite.spawn)!;
      const instance = await LoungeRenderer.create(ui.canvas, assets, force, params.has('verify'));
      pendingEngine = instance;
      const options = loadPreferences(instance.webgpu, spawn.fov);
      instance.useShot(spawn);
      instance.apply(options);
      instance.resize(app.clientWidth, app.clientHeight);
      ui.progress(.96);
      await instance.warmup();
      return { assets, spawn, options, instance };
    };
    const prepared = await load(forceWebGL).catch(async error => {
      if (forceWebGL || !pendingEngine?.webgpu) throw error;
      console.warn('WebGPU warm-up failed. Retrying with WebGL 2.', error);
      pendingEngine.dispose();
      ui.renewCanvas();
      return load(true);
    });
    const { assets, spawn, options } = prepared;
    engine = prepared.instance;
    preferences = options;
    const physics = await LoungePhysics.create(assets, spawn.position);
    const pause = () => {
      active = false;
      ui.playing(false, entered);
      input.stop();
    };
    input = new FirstPersonInput(ui.canvas, pause, () => {
      debug = ui.toggleDebug();
      if (debug) ui.stats(engine.backend + ' · ' + preferences.preset.toUpperCase());
      engine.setTiming(debug || params.has('verify'));
    });
    if (debug) { ui.toggleDebug(); engine.setTiming(true); }
    const angle = new Euler(0, 0, 0, 'YXZ');
    const aim = new Vector3();
    const applyShotToInput = () => {
      angle.setFromQuaternion(engine.camera.quaternion, 'YXZ');
      input.yaw = angle.y;
      input.pitch = angle.x;
    };
    applyShotToInput();
    input.sensitivity = preferences.sensitivity;
    const resize = () => engine.resize(app.clientWidth, app.clientHeight);
    const observer = new ResizeObserver(resize);
    observer.observe(app);
    resize();
    ui.progress(1);
    ui.ready(preferences, engine.webgpu);

    let previous = performance.now();
    const timeOrigin = previous;
    let debugSince = 0;
    let cpuMs = 0;
    let displayedFrame = 16.67;
    const loop = (now: number) => {
      if (!Number.isFinite(now)) return;
      const elapsed = Math.max(0, now - previous);
      if (elapsed > 1 && elapsed < 500) displayedFrame += (elapsed - displayedFrame) * .1;
      const delta = Math.min(elapsed / 1000, .06);
      previous = now;
      const started = performance.now();
      if (active) {
        physics.tick(delta, input.sideways, input.forward, input.yaw, input.sprint, engine.camera.position);
        angle.set(input.pitch, input.yaw, 0, 'YXZ');
        engine.camera.quaternion.setFromEuler(angle);
      }
      if (benchmarkStart !== undefined) {
        const t = (now - benchmarkStart) / 1000;
        engine.camera.position.set(.9 + Math.sin(t * .40) * 2.5, 1.65, .7 + Math.cos(t * .28) * 3.5);
        aim.set(Math.sin(t * .43) * 4.2 + .45, 1.75, -5.0 + Math.cos(t * .72) * 2.9);
        engine.camera.lookAt(aim);
        physics.setSphereForCapture([Math.sin(t * .70) * 1.65, .32, .35 + Math.cos(t * .97) * 1.4]);
      }
      const shouldRender = active || benchmarkStart !== undefined || now - lastRendered > 29;
      if (shouldRender) {
        engine.update(lockedTime ?? (now - timeOrigin) / 1000, lockedTime !== null);
        engine.render();
        lastRendered = now;
        cpuMs = performance.now() - started;
      }
      if (benchmarkStart !== undefined) {
        samples.push(elapsed);
        cpu.push(cpuMs);
        const stat = engine.stats();
        draws.push(stat.drawCalls);
        if (stat.gpuMs !== undefined) gpu.push(stat.gpuMs);
      }
      if (debug && now - debugSince > 290) {
        const stat = engine.stats();
        const periods = Object.entries(stat.active).filter(([, value]) => value).map(([key]) => key).join(', ');
        ui.stats([
          stat.backend + ' · ' + preferences.preset.toUpperCase(),
          stat.resolution.join(' × ') + ' · ' + (1000 / displayedFrame).toFixed(0) + ' FPS',
          'Frame ' + displayedFrame.toFixed(1) + ' ms · CPU ' + cpuMs.toFixed(1) + ' ms',
          'GPU ' + (stat.gpuMs === undefined ? 'unavailable' : stat.gpuMs.toFixed(1) + ' ms'),
          stat.drawCalls + ' draws · ' + stat.triangles.toLocaleString() + ' triangles',
          stat.textures + ' textures · ' + stat.geometries + ' geometries',
          'Probes' + (periods ? ' · ' + periods : ''),
        ].join('\n'));
        debugSince = now;
      }
    };
    engine.animate(loop);
    document.addEventListener('keydown', event => {
      if (event.code === 'Escape' && !active && ui.closeSettings()) event.preventDefault();
    });
    window.addEventListener('pagehide', event => {
      if (event.persisted) return;
      engine.animate(null);
      observer.disconnect();
      input.dispose();
      physics.dispose();
      engine.dispose();
    }, { once: true });

    if (params.has('verify')) {
      Object.assign(window, { loungeVerification: {
        stats: () => engine.stats(),
        camera: () => engine.camera.position.toArray(),
        aim: (target: Triple) => {
          engine.camera.lookAt(aim.fromArray(target));
          applyShotToInput();
        },
        cleanView: () => app.classList.add('clean-capture'),
        angle: () => [input.yaw, input.pitch],
        sphere: () => assets.sphere.position.toArray(),
        shot: (id: string) => {
          const frame = assets.suite.cameras.find(shot => shot.id === id);
          if (!frame) throw new Error('Unknown shot ' + id);
          engine.useShot(frame, true);
          applyShotToInput();
          lockedTime = 0;
        },
        setSphere: (position: Triple) => physics.setSphereForCapture(position),
        activateBenchmark: (disable?: keyof PassSwitches) => {
          engine.setDebug('beauty', disable ? { [disable]: false } : {});
          engine.apply({ ...preferences, preset: 'high', graphics: { ...presets.high } });
          samples.length = cpu.length = draws.length = gpu.length = 0;
          benchmarkStart = performance.now();
        },
        endBenchmark: () => {
          benchmarkStart = undefined;
          return { samples: [...samples], cpu: [...cpu], draws: [...draws], gpu: [...gpu], ...engine.stats() };
        },
      } });
    }
    document.body.dataset.ready = engine.webgpu ? 'webgpu' : 'webgl2';
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : 'The lounge could not be loaded.';
    console.error(reason);
    ui.fail(message, params.has('debug') && reason instanceof Error ? reason.stack : undefined);
  }
}

void start();
