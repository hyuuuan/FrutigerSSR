import { EquirectangularReflectionMapping, LinearMipmapLinearFilter, Texture, Group, Mesh, Object3D } from 'three/webgpu';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type Triple = [number, number, number];
export type Shot = { id: string; position: Triple; target: Triple; fov: number };
export type Probe = { id: string; position: Triple; min: Triple; max: Triple; map: string };
export type Suite = {
  version: number;
  model: string;
  environment: string;
  cameras: Shot[];
  spawn: string;
  sun: { position: Triple; target: Triple; intensity: number; color: string };
  baked: { object: string; map: string }[];
  reflector: { object: string; position: Triple; additionalSurfaces?: string[] };
  probes: Probe[];
  colliders: { id: string; position: Triple; size: Triple; yaw?: number }[];
  sphere: { object: string; position: Triple; radius: number };
  materials: Record<string, Triple>;
};

export type LoungeAssets = {
  suite: Suite;
  model: Group;
  sky: Texture;
  probes: Texture[];
  lightmaps: Map<Object3D, Texture>;
  sphere: Mesh;
  floors: Object3D[];
};

const url = (name: string) => import.meta.env.BASE_URL + 'lounge/' + name;

export async function loadLounge(onProgress: (ratio: number) => void): Promise<LoungeAssets> {
  onProgress(.03);
  const response = await fetch(url('scene.json'));
  if (!response.ok) throw new Error('The lounge manifest could not be loaded.');
  const suite: Suite = await response.json();
  if (suite.version !== 1) throw new Error('This scene format is unsupported.');

  const gltf = new GLTFLoader();
  const exr = new EXRLoader();
  const total = 2 + suite.probes.length + suite.baked.length;
  let loaded = 0;
  const progress = <T>(value: T): T => {
    onProgress(.08 + .84 * ++loaded / total);
    return value;
  };
  const environment = (name: string) => exr.loadAsync(url(name)).then(tex => {
    tex.mapping = EquirectangularReflectionMapping;
    return progress(tex);
  });
  const [model, sky, probes, bakes] = await Promise.all([
    gltf.loadAsync(url(suite.model)).then(value => progress(value.scene)),
    environment(suite.environment),
    Promise.all(suite.probes.map(probe => environment(probe.map))),
    Promise.all(suite.baked.map(bake => exr.loadAsync(url(bake.map)).then(value => {
      value.channel = 1;
      value.generateMipmaps = true;
      value.minFilter = LinearMipmapLinearFilter;
      return progress(value);
    }))),
  ]);
  function find<T extends Object3D = Object3D>(name: string): T {
    const object = model.getObjectByName(name) ?? model.getObjectByName(name.replaceAll(' ', '_'));
    if (!object) throw new Error('Missing scene object: ' + name);
    return object as T;
  }
  const lightmaps = new Map(suite.baked.map((bake, index) => [find(bake.object), bakes[index]]));
  const floors = [suite.reflector.object, ...(suite.reflector.additionalSurfaces ?? [])].map(find);
  return { suite, model, sky, probes, lightmaps, sphere: find<Mesh>(suite.sphere.object), floors };
}
