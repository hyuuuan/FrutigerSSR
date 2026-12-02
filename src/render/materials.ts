import {
  Color, DataUtils, DoubleSide, EnvironmentNode, HalfFloatType, LightingNode, Mesh, MeshPhysicalMaterial,
  MeshPhysicalNodeMaterial, MeshStandardMaterial, Object3D, Texture, Vector3,
  type DataTexture, type Material, type Node, type NodeBuilder,
} from 'three/webgpu';
import {
  cameraPosition, cameraWorldMatrix, clearcoatNormalView, clearcoatRoughness, color, float, fwidth, mix, mx_noise_float,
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

function captureSampler(assets: LoungeAssets, controls: MaterialControls, roomIndex = 0) {
  const first = assets.suite.probes[roomIndex];
  const second = roomIndex === 0 ? assets.suite.probes[1] : undefined;
  const boundary = positionWorld.sub(vec3(...first.min)).min(vec3(...first.max).sub(positionWorld));
  // Keep the outdoor sky from leaking into reflections on the inside face of a wall.
  const roomWeight = smoothstep(-.75, 0, boundary.x.min(boundary.z)).mul(controls.probes);
  const weight = smoothstep(-2.7, 4.7, positionWorld.x);
  return (normal: V3Node, level: FNode) => {
    const view = cameraPosition.sub(positionWorld).normalize();
    const direction = mix(view.negate().reflect(normal), normal, level.pow(4)).normalize();
    const sky = pmremTexture(assets.radiance, direction, level).rgb;
    const a = vec3(pmremTexture(assets.probes[roomIndex], projectBox(direction, first.position, first.min, first.max), level).rgb);
    const room = second
      ? mix(a, vec3(pmremTexture(assets.probes[1], projectBox(direction, second.position, second.min, second.max), level).rgb), weight)
      : a;
    return mix(vec3(sky), room, roomWeight).mul(controls.reflectionGain);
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
      // A rough floor spreads reflected detail more at grazing angles.
      const blur = mix(9, 6, view.dot(normalWorld).abs());
      context.radiance.addAssign(mix(vec3(radiance), vec3(mirror.level(roughness.mul(blur).add(.65)).rgb), weight.mul(.77)));
      if (context.lightingModel.clearcoatRadiance) {
        const coat = this.sample(clearcoatNormalView.transformDirection(cameraWorldMatrix), clearcoatRoughness);
        context.lightingModel.clearcoatRadiance.addAssign(
          mix(vec3(coat), vec3(mirror.level(clearcoatRoughness.mul(blur).add(.65)).rgb), weight.mul(.71)),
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

function waterRipple(x: FNode, y: FNode, clock: MaterialControls['clock']) {
  const flow = mx_noise_float(vec3(x.mul(3.4), y.mul(3.4), clock.mul(.086)));
  const wave = sin(x.mul(16).add(sin(y.mul(8.4).sub(clock.mul(.48))).mul(2.9)).add(flow.mul(2.1)));
  const cross = sin(y.mul(18.5).add(sin(x.mul(7.6).add(clock.mul(.59))).mul(2.1)).sub(flow.mul(2.4)));
  const lace = wave.mul(.64).add(cross.mul(.36)).abs();
  const pulse = mx_noise_float(vec3(x.mul(4.9).add(22), y.mul(6), clock.mul(.23))).mul(.44).add(.51);
  return smoothstep(.04, .33, lace).oneMinus().pow(2.8).mul(pulse);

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
  const probeRooms = new Map<string, { specular: LoungeSpecular; floor: LoungeSpecular }>();
  assets.suite.probes.forEach((probe, index) => {
    if (index === 1) return;
    const sample = index === 0 ? probeRadiance : captureSampler(assets, controls, index);
    probeRooms.set(probe.id, {
      specular: new LoungeSpecular(sample, undefined, controls),
      floor: new LoungeSpecular(sample, mirror, controls),
    });
  });
  const diffuse = assets.probes.slice(0, 2).map(tex => evaluateIrradiance(irradianceCoefficients(tex)));
  const sphereIrradiance = new DiffuseIrradiance(mix(diffuse[0], diffuse[1], smoothstep(-2.7, 4.7, positionWorld.x))
    .mul(controls.baked));
  const skyIrradiance = new DiffuseIrradiance(vec3(.72, .89, 1.07).mul(controls.baked));
  const outdoorDiffuse = evaluateIrradiance(irradianceCoefficients(assets.radiance)).mul(controls.baked);
  const outdoorIrradiance = new DiffuseIrradiance(outdoorDiffuse.mul(.78));
  const campusIrradiance = new DiffuseIrradiance(outdoorDiffuse.mul(.43).add(vec3(.10, .14, .18).mul(controls.baked)));
  const tankIrradiance = new DiffuseIrradiance(vec3(.92, 1.22, 1.32).mul(controls.baked));
  const galleryIrradiance = new DiffuseIrradiance(vec3(.45, 1.17, 1.30)
    .mul(normalWorld.y.mul(.23).add(.91)).mul(controls.baked));
  const suiteIrradiance = new DiffuseIrradiance(vec3(.97, 1.20, .66).mul(controls.baked));
  const cache = new Map<string, LoungeMaterial>();
  const vegetation: Object3D[] = [];
  const artDebug: Mesh[] = [];

  assets.model.traverse(obj => {
    if (obj.name.startsWith('Meadow_Grass') || obj.name.startsWith('Meadow Grass')) vegetation.push(obj);
    // Individual tufts alias at gameplay distances. The rug shader filters the pile detail by pixel size.
    if (obj.name.replaceAll('_', ' ') === 'Suite Tufted Pearl Rug Pile') {
      obj.visible = false;
      return;
    }
    if (!(obj instanceof Mesh)) return;
    const bake = [...assets.lightmaps].find(([root]) => ancestorsContain(obj, root));
    const floor = assets.floors.some(surface => ancestorsContain(obj, surface));
    const label = obj.name + (bake?.[0].name ?? '');
    const gallery = label.includes('Gallery');
    const suite = label.includes('Suite');
    const env = probeRooms.get((gallery ? 'gallery' : suite ? 'suite' : 'lounge')) ?? probeRooms.get('lounge')!;
    const sphere = ancestorsContain(obj, assets.sphere);
    const dynamic = sphere || obj.name.includes('Goldfish') || obj.name.includes('Aquarium_Planting');
    const campus = obj.name.startsWith('Campus');
    const isOutside = campus || /^(Landscape|Rolling|Meadow)/.test(obj.name);
    const names = (Array.isArray(obj.material) ? obj.material : [obj.material]).map(material => material.name);
    const transparent = names.some(name => name === 'Gallery Glazing' || name === 'Campus Glazing' || name.includes('Bubbles'));
    obj.castShadow = !transparent && (!isOutside || (campus && !obj.name.startsWith('Campus Door')));
    obj.receiveShadow = true;
    artDebug.push(obj);

    const convert = (original: Material): Material => {
      if (!(original instanceof MeshStandardMaterial)) return original;
      const tag = bake?.[0].name ?? (sphere ? 'sphere' : gallery ? 'gallery' : suite ? 'suite' : dynamic ? 'tank' : isOutside ? 'sky' : 'shell');
      const key = tag + '/' + original.uuid;
      if (cache.has(key)) return cache.get(key)!;
      let incident = sphere ? sphereIrradiance : campus ? campusIrradiance : isOutside ? outdoorIrradiance : gallery ? galleryIrradiance :
        suite ? suiteIrradiance : dynamic ? tankIrradiance : skyIrradiance;
      if (bake) {
        const lightUv = uv(1);
        const atlas = texture(bake[1], vec2(lightUv.x, lightUv.y.oneMinus())).bias(controls.textureBias).rgb;
        const ambient = atlas.mul(Math.PI * .98).add(vec3(.035, .041, .050)).mul(controls.baked);
        const sphereOffset = positionWorld.xz.sub(controls.spherePosition.xz);
        const contact = sphereOffset.dot(sphereOffset).mul(-21).exp()
          .mul(controls.spherePosition.y.sub(.32).max(0).mul(-10).exp()).mul(.57);
        incident = new DiffuseIrradiance(floor ? ambient.mul(contact.oneMinus()) : ambient);
      }
      const material = new LoungeMaterial(floor ? env.floor : env.specular, incident);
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
      if (material.name === 'Campus Glazing') {
        const edge = cameraPosition.sub(positionWorld).normalize().dot(normalWorld).abs().oneMinus().pow(2.2);
        material.side = DoubleSide;
        material.transparent = true;
        material.depthWrite = false;
        material.forceSinglePass = true;
        material.opacityNode = edge.mul(.43).add(.26);
      }
      if (material.name.startsWith('Leaf') || material.name.startsWith('Meadow') || material.name === 'Pearl Pile' || (material.name === 'Fish Fin' || material.name === 'Fish Pale')) {
        material.side = DoubleSide;
      }
      if (floor) {
        const grain = mx_noise_float(positionWorld.mul(vec3(18, 2, 18)));
        material.colorNode = color(material.color).mul(grain.mul(.035).add(1));
        material.roughnessNode = grain.mul(.027).add(material.roughness);
      }
      if (material.name === 'Pearl Upholstery' || material.name === 'Aqua Upholstery') {
        const fabricScale = 125;
        const grain = mx_noise_float(positionWorld.mul(fabricScale));
        const coverage = smoothstep(.35, 1.25, fwidth(positionWorld).length().mul(fabricScale)).oneMinus();
        const detail = grain.mul(coverage);
        material.roughnessNode = detail.mul(.07).add(material.roughness);
        material.colorNode = color(material.color).mul(detail.mul(.07).add(1));
        material.sheen = .20;
        material.sheenRoughness = .78;
        material.sheenColor.copy(material.color);
      }
      if (material.name === 'Meadow') {
        const ground = positionWorld.xz;
        const patches = mx_noise_float(positionWorld.mul(vec3(1.7, .2, 1.7)));
        const grain = mx_noise_float(positionWorld.mul(vec3(15, 1, 15)));
        const coverage = smoothstep(.35, 1.15, fwidth(ground).length().mul(15)).oneMinus();
        material.colorNode = color(material.color).mul(patches.mul(.20).add(grain.mul(coverage).mul(.14)).add(1));
      }
      if (gallery && (floor || material.name === 'Gallery Porcelain' || material.name === 'Shell Porcelain')) {
        const fade = smoothstep(0, 7.2, positionWorld.x.add(22)).oneMinus();
        const ripple = waterRipple(positionWorld.z.add(positionWorld.x.mul(.44)), positionWorld.y.add(positionWorld.x.mul(.31)),
          controls.clock);
        material.emissiveNode = vec3(.044, .27, .31).mul(ripple).mul(fade.mul(.72).add(.17));
      }
      if (material.name === 'Tank Water' || material.name === 'Gallery Water') {
        const hero = material.name === 'Tank Water';
        const local = hero ? positionWorld.xy.sub(vec2(-1.19, 2.38)) :
          vec2(positionWorld.z.add(positionWorld.x.mul(.41)), positionWorld.y.sub(1.8));
        const ripple = waterRipple(local.x, local.y, controls.clock);
        const wash = smoothstep(-1.30, 2.0, local.y);
        const water = mix(vec3(color(hero ? 0x176e82 : 0x07516e).rgb),
          vec3(color(hero ? 0x3bd0df : 0x45e7f1).rgb), wash);
        const glow = ripple.mul(hero ? .085 : .22);
        material.emissiveNode = water.mul(hero ? .92 : 1.05).add(vec3(.23, .62, .82).mul(glow));
        material.colorNode = water.mul(.60);
      }
      if (material.name === 'Fish Gold') {
        const coords = uv().mul(vec2(36, 26));
        const row = coords.y.fract();
        const plate = sin(coords.x.add(coords.y.floor().mod(2).mul(.5)).fract().mul(Math.PI));
        const scale = smoothstep(.025, .11, row.sub(plate.mul(.29).add(.33)).abs()).oneMinus();
        material.roughnessNode = scale.mul(-.09).add(.38);
        material.colorNode = color(material.color).mul(scale.mul(.16).add(.88));
        material.emissive.copy(material.color);
        material.emissiveIntensity = .032;
      }
      if (material.name === 'Pearl Pile') {
        const pileScale = 116;
        const pile = mx_noise_float(positionWorld.mul(pileScale));
        const detail = smoothstep(.3, 1, fwidth(positionWorld.xz).length().mul(pileScale)).oneMinus();
        material.colorNode = color(material.color).mul(pile.mul(detail).mul(.13).add(1));
        material.sheen = .32;
        material.sheenRoughness = .8;
        material.sheenColor.copy(material.color);
      }
      if (material.name === 'Moss Boucle' || material.name === 'Moss Accent') {
        const thread = mx_noise_float(positionWorld.mul(vec3(174, 205, 191)));
        const tuft = mx_noise_float(positionWorld.mul(74)).mul(.56).add(thread.mul(.44));
        material.colorNode = color(material.color).mul(tuft.mul(.27).add(.94));
        material.roughnessNode = tuft.mul(.105).add(.83);
      }
      if (material.name === 'Gallery Glazing' || material.name.includes('Bubbles')) {
        const pane = material.name === 'Gallery Glazing';
        const eye = cameraPosition.sub(positionWorld).normalize();
        const edge = eye.dot(normalWorld).abs().oneMinus().pow(pane ? 3.2 : 2.6);
        material.transparent = true;
        material.depthWrite = false;
        material.opacityNode = edge.mul(pane ? .40 : .76).add(pane ? .18 : .085);
        material.roughness = pane ? .12 : .085;
        const highlight = vec3(.076, .22, .23).mul(edge).mul(pane ? .12 : .42);
        material.emissiveNode = pane ? highlight.add(vec3(.045, .17, .21)) : highlight;
        material.forceSinglePass = true;
      }
      if (material.name === 'Glass Aquatic') {
        obj.castShadow = false;
        obj.receiveShadow = false;
        material.transmission = .96;
        material.thickness = .10;
        material.attenuationColor = new Color(0xc2f9fa);
        material.attenuationDistance = .71;
        const rhythm = sin(positionWorld.x.mul(8).add(controls.clock.mul(.48)));
        const flow = sin(positionWorld.y.mul(6).sub(controls.clock.mul(.64)));
        material.normalNode = normalViewGeometry.add(vec3(rhythm.mul(.004), flow.mul(.005), 0)).normalize();
        material.envMap = assets.radiance;
      }
      cache.set(key, material);
      return material;
    };
    obj.material = Array.isArray(obj.material) ? obj.material.map(convert) : convert(obj.material);
  });
  return { vegetation, artDebug, probeRadiance };
}
