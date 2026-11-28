import { MathUtils } from 'three/webgpu';

export class FirstPersonInput {
  private keys = new Set<string>();
  private dragging = false;
  private ownsLock = false;
  private active = false;
  private requestPending = false;
  private lifetime = new AbortController();
  sensitivity = .8;
  yaw = 0;
  pitch = 0;

  constructor(private canvas: HTMLCanvasElement, private pause: () => void, debug: () => void) {
    const opts = { signal: this.lifetime.signal };
    window.addEventListener('keydown', event => {
      if (event.code === 'F3' && !event.repeat) {
        event.preventDefault();
        debug();
      }
      if (!this.active) return;
      if (event.code === 'Escape') this.pause();
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'].includes(event.code)) {
        event.preventDefault();
        this.keys.add(event.code);
      }
    }, opts);
    window.addEventListener('keyup', event => this.keys.delete(event.code), opts);
    window.addEventListener('blur', () => { if (this.active) this.pause(); }, opts);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.active) this.pause();
    }, opts);
    document.addEventListener('pointerlockchange', () => {
      this.requestPending = false;
      const locked = document.pointerLockElement === canvas;
      if (this.ownsLock && !locked && this.active) this.pause();
      this.ownsLock = locked;
    }, opts);
    document.addEventListener('pointerlockerror', () => { this.requestPending = false; }, opts);
    canvas.addEventListener('pointerdown', event => {
      if (!this.active || this.ownsLock || event.button !== 0) return;
      this.dragging = true;
      canvas.setPointerCapture(event.pointerId);
    }, opts);
    canvas.addEventListener('lostpointercapture', () => { this.dragging = false; }, opts);
    document.addEventListener('mousemove', event => {
      if (!this.active || (!this.ownsLock && !this.dragging)) return;
      this.yaw -= event.movementX * .002 * this.sensitivity;
      this.pitch = MathUtils.clamp(this.pitch - event.movementY * .002 * this.sensitivity, -1.48, 1.48);
    }, opts);
  }

  start() {
    this.active = true;
    this.canvas.focus({ preventScroll: true });
    if (!this.canvas.requestPointerLock || this.requestPending) return;
    this.requestPending = true;
    try {
      const request = this.canvas.requestPointerLock();
      if (request) request.catch(() => { this.requestPending = false; });
    } catch {
      this.requestPending = false;
    }
  }

  stop() {
    this.active = false;
    this.dragging = false;
    this.keys.clear();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  get sideways() { return Number(this.keys.has('KeyD')) - Number(this.keys.has('KeyA')); }
  get forward() { return Number(this.keys.has('KeyW')) - Number(this.keys.has('KeyS')); }
  get sprint() { return this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'); }

  dispose() {
    this.stop();
    this.lifetime.abort();
  }
}
