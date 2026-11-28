import { aaModes, presets, qualities, reflections, type Graphics, type Preferences, type Quality } from './settings';
import { debugModes, type DebugMode } from './render/engine';

export type PassSwitches = { planar?: boolean; ssr?: boolean; ao?: boolean; bloom?: boolean };
type Actions = {
  enter: () => void; fullscreen: () => Promise<void>; apply: (p: Preferences) => void;
  diagnostics: (mode: DebugMode, overrides: PassSwitches) => void;
};

export class LoungeUI {
  canvas: HTMLCanvasElement;
  private readonly menu: HTMLElement;
  private readonly graphics: HTMLElement;
  private readonly loading: HTMLElement;
  private readonly meter: HTMLProgressElement;
  private readonly enterButton: HTMLButtonElement;
  private readonly settingButton: HTMLButtonElement;
  private readonly fullButton: HTMLButtonElement;
  private readonly debugPanel: HTMLDetailsElement;
  private readonly debugStats: HTMLElement;
  private readonly alert: HTMLElement;
  private readonly help: HTMLElement;
  private previous?: Preferences;
  private webgpu = true;

  constructor(root: HTMLElement, private actions: Actions) {
    root.innerHTML = `
      <canvas class="viewport" tabindex="-1" aria-label="Aquarium Lounge 3D viewport"></canvas>
      <section class="loading" aria-label="Loading scene">
        <div class="loader-mark" aria-hidden="true"></div>
        <h1>Aquarium Lounge</h1>
        <progress value="0" max="1" aria-label="Asset loading progress"></progress>
      </section>
      <section class="settings aero" hidden aria-label="Settings"></section>
      <section class="menu aero" hidden aria-label="Play menu">
        <div class="identity"><span class="orb" aria-hidden="true"></span><strong>Aquarium Lounge</strong></div>
        <div class="menu-actions">
          <button class="primary" id="enter" data-action="enter"><span class="play-mark" aria-hidden="true"></span>Play</button>
          <button id="settings" aria-expanded="false" aria-controls="graphics">Settings</button>
          <button id="fullscreen" class="square" aria-label="Fullscreen" title="Fullscreen"><span aria-hidden="true">⛶</span></button>
        </div>
        <div class="action-error" role="status" hidden></div>
      </section>
      <details class="debug aero" hidden open>
        <summary>Renderer</summary>
        <pre aria-label="Rendering statistics"></pre>
        <label>View<select aria-label="Diagnostic view"></select></label>
        <div class="passes"></div>
      </details>`;
    this.canvas = root.querySelector('canvas')!;
    this.menu = root.querySelector('.menu')!;
    this.graphics = root.querySelector('.settings')!;
    this.graphics.id = 'graphics';
    this.loading = root.querySelector('.loading')!;
    this.meter = root.querySelector('progress')!;
    this.enterButton = root.querySelector('#enter')!;
    this.settingButton = root.querySelector('#settings')!;
    this.fullButton = root.querySelector('#fullscreen')!;
    this.debugPanel = root.querySelector('.debug')!;
    this.debugStats = this.debugPanel.querySelector('pre')!;
    this.alert = root.querySelector('.action-error')!;
    this.help = document.createElement('div');
    this.help.className = 'controls-table';
    this.help.innerHTML = '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Move</span><span><kbd>Shift</kbd> Sprint</span><span><kbd>Esc</kbd> Pause</span><span><kbd>F3</kbd> Renderer</span>';
    this.enterButton.addEventListener('click', () => this.actions.enter());
    this.settingButton.addEventListener('click', () => this.openSettings(this.graphics.hasAttribute('hidden')));
    this.fullButton.addEventListener('click', () => {
      this.actions.fullscreen().catch(() => {
        this.alert.textContent = 'Fullscreen is unavailable.';
        this.alert.hidden = false;
      });
    });
    document.addEventListener('fullscreenchange', () => {
      const label = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
      this.fullButton.setAttribute('aria-label', label);
      this.fullButton.title = label;
      this.alert.hidden = true;
    });
    const view = this.debugPanel.querySelector('select')!;
    view.innerHTML = options(debugModes);
    const rows = this.debugPanel.querySelector('.passes')!;
    for (const [id, name] of Object.entries({ planar: 'Planar', ssr: 'SSR', ao: 'AO', bloom: 'Bloom' })) {
      const label = document.createElement('label');
      label.textContent = name;
      const select = document.createElement('select');
      select.name = id;
      select.setAttribute('aria-label', name + ' pass');
      select.innerHTML = options(['auto', 'on', 'off']);
      label.append(select);
      rows.append(label);
    }
    this.debugPanel.addEventListener('change', () => {
      const values: PassSwitches = {};
      rows.querySelectorAll('select').forEach(select => {
        if (select.value !== 'auto') values[select.name as keyof PassSwitches] = (select.value === 'on');
      });
      this.actions.diagnostics(view.value as DebugMode, values);
    });
  }

  progress(ratio: number) { this.meter.value = ratio; }

  renewCanvas() {
    const fresh = this.canvas.cloneNode(false) as HTMLCanvasElement;
    this.canvas.replaceWith(fresh);
    this.canvas = fresh;
  }

  ready(preferences: Preferences, webgpu: boolean) {
    this.webgpu = webgpu;
    this.previous = preferences;
    this.loading.hidden = true;
    this.menu.hidden = false;
    this.setFields();
  }

  fail(message: string, details?: string) {
    this.loading.querySelector('progress')?.remove();
    const line = document.createElement('p');
    line.role = 'alert';
    line.textContent = message;
    const retry = document.createElement('button');
    retry.className = 'primary';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => location.reload());
    this.loading.append(line, retry);
    if (details) {
      const trace = document.createElement('pre');
      trace.textContent = details;
      trace.style.cssText = 'max-width:85vw; white-space:pre-wrap; font-size:10px';
      this.loading.append(trace);
    }
  }

  playing(active: boolean, entered: boolean) {
    this.menu.hidden = active;
    this.alert.hidden = true;
    if (active) this.openSettings(false);
    this.enterButton.replaceChildren();
    const icon = document.createElement('span');
    icon.className = 'play-mark';
    icon.setAttribute('aria-hidden', 'true');
    this.enterButton.append(icon, entered ? 'Resume' : 'Play');
  }

  closeSettings() {
    if (this.graphics.hidden) return false;
    this.openSettings(false);
    this.settingButton.focus();
    return true;
  }

  private openSettings(open: boolean) {
    this.graphics.hidden = !open;
    this.settingButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) this.graphics.querySelector('select')?.focus();
  }

  private setFields() {
    const prefs = this.previous;
    if (!prefs) return;
    const labels = {
      probe: 'Probes', planar: 'Planar', hybrid: 'Hybrid', ultra: 'Ultra',
      temporal: this.webgpu ? 'Temporal' : 'Spatial (compatibility)',
    };
    this.graphics.innerHTML = `
      <div class="settings-head"><h2>Settings</h2><button class="square" aria-label="Close settings">×</button></div>
      <form>
        ${selectSetting('preset', 'Graphics preset', [...qualities, 'custom'], prefs.preset)}
        ${rangeSetting('fov', 'Field of view', Math.round(prefs.fov), 33, 91, 1, '°')}
        ${rangeSetting('sensitivity', 'Mouse sensitivity', prefs.sensitivity, .15, 2.5, .05, '')}
        <details><summary>Advanced graphics</summary><div class="advanced">
          ${rangeSetting('resolution', 'Render resolution', Math.round(prefs.graphics.resolution * 100), 50, 100, 1, '%')}
          ${selectSetting('reflections', 'Reflections', reflections, prefs.graphics.reflections, labels)}
          ${selectSetting('shadows', 'Shadows', qualities, prefs.graphics.shadows)}
          ${selectSetting('ao', 'Ambient occlusion', ['on', 'off'], prefs.graphics.ao ? 'on' : 'off')}
          ${selectSetting('aa', 'Anti-aliasing', aaModes, prefs.graphics.aa, labels)}
          ${selectSetting('vegetation', 'Vegetation', qualities, prefs.graphics.vegetation)}
          ${selectSetting('textures', 'Texture detail', qualities, prefs.graphics.textures)}
          ${selectSetting('post', 'Post-processing', qualities, prefs.graphics.post)}
        </div></details>
      </form>`;
    this.graphics.querySelector('button')!.addEventListener('click', () => this.closeSettings());
    this.graphics.append(this.help);
    const form = this.graphics.querySelector('form')!;
    form.addEventListener('input', event => {
      if (!(event.target instanceof HTMLInputElement)) return;
      const output = event.target.parentElement?.querySelector('output');
      if (output) output.textContent = event.target.value + (event.target.dataset.unit ?? '');
    });
    form.addEventListener('change', event => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement) || !this.previous) return;
      const next: Preferences = { ...this.previous, graphics: { ...this.previous.graphics } };
      if (target.name === 'preset') {
        if (target.value !== 'custom') {
          next.preset = target.value as Quality;
          next.graphics = { ...presets[next.preset] };
          this.previous = next;
          this.setFields();
          this.graphics.querySelector<HTMLSelectElement>('[name="preset"]')?.focus();
        }
      } else if (target.name === 'fov' || target.name === 'sensitivity') {
        next[target.name] = Number(target.value);
      } else {
        if (target.name === 'resolution') next.graphics.resolution = Number(target.value) / 100;
        else if (target.name === 'ao') next.graphics.ao = target.value === 'on';
        else Object.assign(next.graphics, { [target.name as keyof Graphics]: target.value });
        next.preset = 'custom';
        form.querySelector<HTMLSelectElement>('[name="preset"]')!.value = 'custom';
      }
      this.previous = next;
      this.actions.apply(next);
    });
  }

  toggleDebug() {
    this.debugPanel.hidden = !this.debugPanel.hidden;
    return !this.debugPanel.hidden;
  }

  stats(value: string) { this.debugStats.textContent = value; }
}

function options(values: readonly string[], selected?: string, labels: Record<string, string> = {}) {
  return values.map(value => '<option value="' + value + '"' + (value === selected ? ' selected' : '') +
    '>' + (labels[value] ?? value[0].toUpperCase() + value.slice(1)) + '</option>').join('');
}

function selectSetting(id: string, title: string, values: readonly string[], selected: string, labels?: Record<string, string>) {
  return '<label class="field"><span>' + title + '</span><select name="' + id + '">' +
    options(values, selected, labels) + '</select></label>';
}

function rangeSetting(id: string, title: string, value: number, min: number, max: number, step: number, unit: string) {
  return '<label class="field range"><span>' + title + '</span><input name="' + id + '" type="range" value="' + value +
    '" min="' + min + '" max="' + max + '" step="' + step + '" data-unit="' + unit + '"><output>' + value + unit + '</output></label>';
}
