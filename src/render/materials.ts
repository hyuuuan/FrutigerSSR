import {
  Color, DataUtils, DoubleSide, EnvironmentNode, HalfFloatType, LightingNode, Mesh, MeshPhysicalMaterial,
  MeshPhysicalNodeMaterial, MeshStandardMaterial, Object3D, Texture, Vector3,
  type DataTexture, type Material, type Node, type NodeBuilder,
} from 'three/webgpu';
import {
  cameraPosition, cameraWorldMatrix, clearcoatNormalView, clearcoatRoughness, color, float, mix, mx_noise_float,
  normalViewGeometry, normalWorld, pmremTexture, positionWorld, roughness, sin, smoothstep, step, texture, uniform,
  uv, vec2, vec3,
} from 'three/tsl';
import type { LoungeAssets, Triple } from '../assets';

type V3Node = Node<'vec3'>;
type FNode = Node<'float'>;

export type MaterialControls = {
  clock: ReturnType<typeof uniform<'float'>>;
  planar: ReturnType<typeof uniform<'float'>>;
  baked: ReturnType<typeof uniform<'float'>>;
  direct: ReturnType<typeof uniform<'float'>>;
  probes: ReturnType<typeof uniform<'float'>>;
  reflectionGain: ReturnType<typeof uniform<'float'>>;
  textureBias: ReturnType<typeof uniform<'float'>>;
  spherePosition: ReturnType<typeof uniform<'vec3'>>;
};

export function materialControls(): MaterialControls {
  return {
    clock: uniform(0), planar: uniform(0), baked: uniform(1), direct: uniform(1),
    probes: uniform(1), reflectionGain: uniform(1), textureBias: uniform(0), spherePosition: uniform(new Vector3()),
  };
}

type Reflector = ReturnType<typeof import('three/tsl')['reflector']>;

function projectBox(direction: V3Node, center: Triple, min: Triple, max: Triple) {
  const low = vec3(...min);
  const high = vec3(...max);
  const point = positionWorld.clamp(low.add(.002), high.sub(.002));
  // Select each exit plane by ray sign. The minimum positive slab hit is on the room envelope.
  const positive = step(vec3(0), direction);
  const safeDirection = direction.abs().max(.001).mul(positive.mul(2).sub(1));
  const byAxis = mix(low, high, positive).sub(point).div(safeDirection);
  const distance = byAxis.x.min(byAxis.y).min(byAxis.z);
  return point.add(direction.mul(distance)).sub(vec3(...center)).normalize();
}

function captureSampler(assets: LoungeAssets, controls: MaterialControls) {
  const first = assets.suite.probes[0];
  const second = assets.suite.probes[1];
  const boundary = positionWorld.sub(vec3(...first.min)).min(vec3(...first.max).sub(positionWorld));
  const roomWeight = smoothstep(0, .85, boundary.x.min(boundary.z)).mul(controls.probes);
  const weight = smoothstep(-2.7, 4.7, positionWorld.x);
  return (normal: V3Node, level: FNode) => {
    const view = cameraPosition.sub(positionWorld).normalize();
    const direction = mix(view.negate().reflect(normal), normal, level.pow(4)).normalize();
    const sky = pmremTexture(assets.sky, direction, level).rgb.mul(.55);
    const a = pmremTexture(assets.probes[0], projectBox(direction, first.position, first.min, first.max), level).rgb;
    const b = pmremTexture(assets.probes[1], projectBox(direction, second.position, second.min, second.max), level).rgb;
    return mix(vec3(sky), mix(vec3(a), vec3(b), weight), roomWeight).mul(controls.reflectionGain);
  };
}

type SampleRadiance = ReturnType<typeof captureSampler>;

type LightingContext = {
  radiance: ReturnType<typeof vec3>;
  iblIrradiance: ReturnType<typeof vec3>;
  irradiance: ReturnType<typeof vec3>;
  lightingModel: { clearcoatRadiance?: ReturnType<typeof vec3> };
};

class LoungeSpecular extends EnvironmentNode {
  constructor(private sample: SampleRadiance, private mirror: Reflector | undefined, private controls: MaterialControls) {
    super();
  }

  override setup(builder: NodeBuilder) {
    const context = builder.context as LightingContext;
    const view = cameraPosition.sub(positionWorld).normalize();
    const edge = view.dot(normalWorld).abs().smoothstep(.018, .145);
    const radiance = this.sample(normalWorld, roughness);
    const diffuseFallback = this.sample(normalWorld, float(1)).mul(.075);
    if (this.mirror) {
      const mirror = this.mirror;
      const weight = this.controls.planar.mul(edge);
      context.radiance.addAssign(mix(vec3(radiance), vec3(mirror.level(roughness.mul(8).add(.95)).rgb), weight.mul(.77)));
      if (context.lightingModel.clearcoatRadiance) {
        const coat = this.sample(clearcoatNormalView.transformDirection(cameraWorldMatrix), clearcoatRoughness);
        context.lightingModel.clearcoatRadiance.addAssign(
          mix(vec3(coat), vec3(mirror.level(clearcoatRoughness.mul(9).add(.8)).rgb), weight.mul(.71)),
        );
      }
    } else {
      context.radiance.addAssign(radiance);
      context.lightingModel.clearcoatRadiance?.addAssign(this.sample(clearcoatNormalView.transformDirection(cameraWorldMatrix), clearcoatRoughness));
    }
    // iBL irradiance is used by Three's multi-scatter specular approximation. Diffuse
    // illumination is provided separately by the atlas or irradiance samples.
    context.iblIrradiance.addAssign(diffuseFallback);
    return null;
  }
}

class DiffuseIrradiance extends LightingNode {
  constructor(private irradiance: V3Node) { super(); }
  override setup(builder: NodeBuilder) {
    (builder.context as LightingContext).irradiance.addAssign(this.irradiance);
    return null;
  }
}

class LoungeMaterial extends MeshPhysicalNodeMaterial {
  constructor(private specular: LoungeSpecular, private diffuse: DiffuseIrradiance) { super(); }
  override setupEnvironment() { return this.specular; }
  override setupLightMap() { return this.diffuse; }
}

// Projecting the two HDR panoramas onto low-order spherical harmonics keeps the
// moving sphere's diffuse component attached to its position in the room.
function irradianceCoefficients(texture: Texture) {
  const { data, width, height } = (texture as DataTexture).image;
  if (!data) throw new Error('An HDR reflection probe contains no pixels.');
  const coeffs = Array.from({ length: 9 }, () => new Vector3());
  const read = texture.type === HalfFloatType ? DataUtils.fromHalfFloat : (x: number) => x;
  let weightSum = 0;
  for (let iy = 1; iy < height; iy += 3) {
    const altitude = ((iy + .5) / height - .5) * Math.PI;
    const weight = Math.cos(altitude);
    for (let ix = 1; ix < width; ix += 3) {
      const azimuth = ((ix + .5) / width - .5) * Math.PI * 2;
      const x = weight * Math.cos(azimuth);
      const y = Math.sin(altitude);
      const z = weight * Math.sin(azimuth);
      const basis = [
        .282095, .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z,
        .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y),
      ];
      const offset = (iy * width + ix) * 4;
      const rgb = new Vector3(read(data[offset]), read(data[offset + 1]), read(data[offset + 2]));
      for (let i = 0; i < 9; i++) coeffs[i].addScaledVector(rgb, basis[i] * weight);
      weightSum += weight;
    }
  }
  for (const coefficient of coeffs) coefficient.multiplyScalar(4 * Math.PI / weightSum);
  return coeffs;
}

function evaluateIrradiance(c: Vector3[]) {
  const { x, y, z } = normalWorld;
  const factors = [
    float(.886227), y.mul(1.023328), z.mul(1.023328), x.mul(1.023328),
    x.mul(y).mul(.858086), y.mul(z).mul(.858086),
    z.mul(z).mul(.743125).sub(.247708), x.mul(z).mul(.858086),
    x.mul(x).sub(y.mul(y)).mul(.429043),
  ];
  return factors.reduce<V3Node>((sum, factor, i) => sum.add(vec3(c[i]).mul(factor)), vec3(0)).max(0);
}

const ancestorsContain = (object: Object3D, root: Object3D): boolean =>
  object === root || (object.parent !== null && ancestorsContain(object.parent, root));

export type MaterialState = {
  vegetation: Object3D[];
  artDebug: Mesh[];
  probeRadiance: SampleRadiance;
};

export function shadeLounge(assets: LoungeAssets, controls: MaterialControls, mirror: Reflector): MaterialState {
  const probeRadiance = captureSampler(assets, controls);
  const env = new LoungeSpecular(probeRadiance, undefined, controls);
  const floorEnv = new LoungeSpecular(probeRadiance, mirror, controls);
  const diffuse = assets.probes.map(tex => evaluateIrradiance(irradianceCoefficients(tex)));
  const sphereIrradiance = new DiffuseIrradiance(mix(diffuse[0], diffuse[1], smoothstep(-2.7, 4.7, positionWorld.x))
    .mul(controls.baked));
  const skyIrradiance = new DiffuseIrradiance(vec3(.72, .89, 1.07).mul(controls.baked));
  const tankIrradiance = new DiffuseIrradiance(vec3(.92, 1.22, 1.32).mul(controls.baked));
  const cache = new Map<string, LoungeMaterial>();
  const vegetation: Object3D[] = [];
  const artDebug: Mesh[] = [];

  assets.model.traverse(obj => {
    if (obj.name.startsWith('Meadow_Grass') || obj.name.startsWith('Meadow Grass')) vegetation.push(obj);
    if (!(obj instanceof Mesh)) return;
    const bake = [...assets.lightmaps].find(([root]) => ancestorsContain(obj, root));
    const floor = ancestorsContain(obj, assets.floor);
    const sphere = ancestorsContain(obj, assets.sphere);
    const dynamic = sphere || obj.name.includes('Goldfish') || obj.name.includes('Aquarium_Planting');
    const isOutside = obj.name.startsWith('Landscape') || obj.name.startsWith('Rolling') || obj.name.startsWith('Meadow');
    obj.castShadow = !isOutside;
    obj.receiveShadow = true;
    artDebug.push(obj);

    const convert = (original: Material): Material => {
      if (!(original instanceof MeshStandardMaterial)) return original;
      const tag = (bake?.[0].name ?? (sphere ? 'sphere' : dynamic ? 'tank' : isOutside ? 'sky' : 'shell'));
      const key = tag + '/' + original.uuid;
      if (cache.has(key)) return cache.get(key)!;
      let incident = sphere ? sphereIrradiance : dynamic ? tankIrradiance : skyIrradiance;
      if (bake) {
        const lightUv = uv(1);
        const atlas = texture(bake[1], vec2(lightUv.x, lightUv.y.oneMinus())).bias(controls.textureBias).rgb;
        const ambient = atlas.mul(Math.PI * .98).add(vec3(.035, .041, .050)).mul(controls.baked);
        const sphereOffset = positionWorld.xz.sub(controls.spherePosition.xz);
        const contact = sphereOffset.dot(sphereOffset).mul(-21).exp()
          .mul(controls.spherePosition.y.sub(.32).max(0).mul(-10).exp()).mul(.57);
        incident = new DiffuseIrradiance(floor ? ambient.mul(contact.oneMinus()) : ambient);
      }
      const material = new LoungeMaterial(floor ? floorEnv : env, incident);
      material.name = original.name;
      const base = assets.suite.materials[original.name];
      material.color = base ? new Color().fromArray(base) : original.color.clone();
      material.roughness = original.roughness;
      material.metalness = original.metalness;
      material.vertexColors = original.vertexColors;
      material.emissive.copy(original.emissive);
      material.emissiveIntensity = original.emissiveIntensity;
      material.normalMap = original.normalMap;
      if (original instanceof MeshPhysicalMaterial) {
        material.clearcoat = original.clearcoat;
        material.clearcoatRoughness = original.clearcoatRoughness;
        material.ior = original.ior;
      }
      if (material.name.startsWith('Leaf') || material.name.startsWith('Meadow') || material.name.startsWith('Fish Fin')) {
        material.side = DoubleSide;
      }
      if (floor) {
        const grain = mx_noise_float(positionWorld.mul(vec3(18, 2, 18)));
        material.colorNode = color(material.color).mul(grain.mul(.074).add(.99));
        material.roughnessNode = grain.mul(.05).add(material.roughness);
      }
      if (material.name === 'Pearl Upholstery') {
        const fabric = mx_noise_float(positionWorld.mul(148));
        material.roughnessNode = fabric.mul(.07).add(.42);
        material.colorNode = color(material.color).mul(fabric.mul(.037).add(1.01));
      }
      if (material.name === 'Tank Water') {
        const local = positionWorld.xy.sub(vec2(-1.19, 2.38));
        const time = controls.clock;
        const ridge = sin(local.x.mul(13).add(sin(local.y.mul(7).sub(time.mul(.75))).mul(2.7)).add(time));
        const cross = sin(local.y.mul(14).add(sin(local.x.mul(4).add(time.mul(.58))).mul(2.9)));
        const caustics = float(1).sub(ridge.mul(cross).abs()).pow(12);
        const edge = local.length().div(1.75).clamp().pow(3);
        const wash = smoothstep(-1.4, 1.4, local.y);
        const water = mix(vec3(color(0x1177aa).rgb), vec3(color(0x45d9ed).rgb), wash);
        material.emissiveNode = water.mul(.89).add(caustics.mul(.15)).add(edge.mul(color(0x25bbff)).mul(.48));
        material.colorNode = water.mul(.7);
      }
      if (material.name.startsWith('Fish') && material.name !== 'Fish Eye' && material.name !== 'Fish Iris') {
        material.emissive.copy(material.color);
        material.emissiveIntensity = .08;
      }
      if (material.name === 'Glass Aquatic') {
        obj.castShadow = false;
        obj.receiveShadow = false;
        material.transmission = .96;
        material.thickness = .17;
        material.attenuationColor = new Color(0xc2f9fa);
        material.attenuationDistance = .71;
        material.roughness = .038;
        const rhythm = sin(positionWorld.x.mul(8).add(controls.clock.mul(.48)));
        const flow = sin(positionWorld.y.mul(6).sub(controls.clock.mul(.64)));
        material.normalNode = normalViewGeometry.add(vec3(rhythm.mul(.012), flow.mul(.014), 0)).normalize();
        material.envMap = assets.sky;
      }
      cache.set(key, material);
      return material;
    };
    obj.material = Array.isArray(obj.material) ? obj.material.map(convert) : convert(obj.material);
  });
  return { vegetation, artDebug, probeRadiance };
}
