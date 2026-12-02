import { EquirectangularReflectionMapping, LinearMipmapLinearFilter, Texture, Group, Mesh, Object3D } from 'three/webgpu';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildCampus } from './campus';
import type { Campus } from './campus';
import { prepareLandscape } from './campus-landscape';

export type Triple = [number, number, number];
export type Shot = { id: string; position: Triple; target: Triple; fov: number };
export type Probe = { id: string; position: Triple; min: Triple; max: Triple; map: string };
export type Suite = {
  version: number;
  model: string;
  environment: string;
  reflectionEnvironment?: string;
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
  radiance: Texture;
  probes: Texture[];
  lightmaps: Map<Object3D, Texture>;
  sphere: Mesh;
  floors: Object3D[];
  campus: Campus;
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
  const total = 2 + Number(Boolean(suite.reflectionEnvironment)) + suite.probes.length + suite.baked.length;
  let loaded = 0;
  const progress = <T>(value: T): T => {
    onProgress(.08 + .84 * ++loaded / total);
    return value;
  };
  const environment = (name: string) => exr.loadAsync(url(name)).then(tex => {
    tex.mapping = EquirectangularReflectionMapping;
    return progress(tex);
  });
  const [model, sky, radiance, probes, bakes] = await Promise.all([
    gltf.loadAsync(url(suite.model)).then(value => progress(value.scene)),
    environment(suite.environment),
    suite.reflectionEnvironment ? environment(suite.reflectionEnvironment) : null,
    Promise.all(suite.probes.map(probe => environment(probe.map))),
    Promise.all(suite.baked.map(bake => exr.loadAsync(url(bake.map)).then(value => {
      value.channel = 1;
      value.generateMipmaps = true;
      value.minFilter = LinearMipmapLinearFilter;
      value.anisotropy = 8;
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
  const campus = buildCampus();
  Object.assign(suite.materials, prepareLandscape(model, campus));
  model.add(campus.root);
  return { suite, model, sky, radiance: radiance ?? sky, probes, lightmaps, sphere: find<Mesh>(suite.sphere.object), floors, campus };
}
