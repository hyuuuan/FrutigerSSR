export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Reflection = 'probe' | 'planar' | 'hybrid' | 'ultra';
export type AAMode = 'off' | 'spatial' | 'temporal';
export type Graphics = {
  resolution: number; reflections: Reflection; shadows: Quality;
  ao: boolean; aa: AAMode; vegetation: Quality; textures: Quality; post: Quality;
};
export type Preferences = { preset: Quality | 'custom'; graphics: Graphics; fov: number; sensitivity: number };

const key = 'aquarium-lounge-preferences-v1';
export const presets: Record<Quality, Graphics> = {
  low: { resolution: .65, reflections: 'probe', shadows: 'low', ao: false, aa: 'spatial', vegetation: 'low', textures: 'low', post: 'low' },
  medium: { resolution: .85, reflections: 'planar', shadows: 'medium', ao: true, aa: 'spatial', vegetation: 'medium', textures: 'medium', post: 'medium' },
  high: { resolution: 1, reflections: 'hybrid', shadows: 'high', ao: true, aa: 'temporal', vegetation: 'high', textures: 'high', post: 'high' },
  ultra: { resolution: 1, reflections: 'ultra', shadows: 'ultra', ao: true, aa: 'temporal', vegetation: 'ultra', textures: 'ultra', post: 'ultra' },
};
export const qualities = ['low', 'medium', 'high', 'ultra'] as const;
export const reflections = ['probe', 'planar', 'hybrid', 'ultra'] as const;
export const aaModes = ['off', 'spatial', 'temporal'] as const;
const allowed = <T>(values: readonly T[], candidate: unknown, fallback: T): T =>
  values.includes(candidate as T) ? candidate as T : fallback;
const bound = (value: unknown, low: number, high: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : fallback;

export function loadPreferences(webgpu: boolean, fov: number): Preferences {
  const preset = webgpu ? 'high' : 'medium';
  const fallback = { preset, graphics: { ...presets[preset] }, fov, sensitivity: .8 } as Preferences;
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Partial<Preferences> | null;
    if (!saved || !saved.graphics) return fallback;
    const g = saved.graphics;
    return {
      preset: allowed([...qualities, 'custom'], saved.preset, preset),
      graphics: {
        resolution: bound(g.resolution, .5, 1, fallback.graphics.resolution),
        reflections: allowed(reflections, g.reflections, fallback.graphics.reflections),
        shadows: allowed(qualities, g.shadows, fallback.graphics.shadows),
        ao: typeof g.ao === 'boolean' ? g.ao : fallback.graphics.ao,
        aa: allowed(aaModes, g.aa, fallback.graphics.aa),
        vegetation: allowed(qualities, g.vegetation, fallback.graphics.vegetation),
        textures: allowed(qualities, g.textures, fallback.graphics.textures),
        post: allowed(qualities, g.post, fallback.graphics.post)
      },
      fov: bound(saved.fov, 33, 91, fov),
      sensitivity: bound(saved.sensitivity, .15, 2.5, .8),
    };
  } catch {
    return fallback;
  }
}

export function savePreferences(preferences: Preferences) {
  try { localStorage.setItem(key, JSON.stringify(preferences)); } catch { /* Browsers may block storage. */ }
}
