import {
  AgXToneMapping, Color, DirectionalLight, DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicNodeMaterial, NodeUpdateType, Object3D,
  PerspectiveCamera, PointLight, RenderPipeline, Scene, SphereGeometry, Texture, UnsignedByteType, Vector2, Vector3,
  WebGPURenderer, type Node,
} from 'three/webgpu';
import {
  color, float, metalness, mix, mrt, normalView, normalWorld, output, packNormalToRGB, pass, positionWorld, reflector,
  renderOutput, roughness, sample, screenUV, unpackRGBToNormal, uv, vec3, vec4, velocity,
} from 'three/tsl';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import type { LoungeAssets, Shot } from '../assets';
import type { Graphics, Preferences, Quality } from '../settings';
import { materialControls, shadeLounge } from './materials';
import { roomVisibility } from './room-visibility';
import { GpuTimer } from './timing';

export const debugModes = ['beauty', 'normals', 'depth', 'roughness', 'lightmap UV', 'baked only', 'sun only', 'reflection', 'AO'] as const;
export type DebugMode = typeof debugModes[number];
type Effect = { dispose: () => void };
type Overrides = { planar?: boolean; ssr?: boolean; ao?: boolean; bloom?: boolean };

const shadowSize: Record<Quality, number> = { low: 768, medium: 1280, high: 2048, ultra: 3072 };
const bias: Record<Quality, number> = { low: 1.6, medium: .7, high: .15, ultra: -.25 };

export class LoungeRenderer {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(47, 16 / 9, .055, 135);
  readonly controls = materialControls();
  readonly canvas: HTMLCanvasElement;
  private readonly sun: DirectionalLight;
  private readonly reflections;
  private readonly stage;
  private readonly originalMaterials;
  private readonly assets: LoungeAssets;
  private readonly bubbles = makeBubbles();
  private readonly fish: { node: Object3D; rest: Vector3; tail?: Object3D }[] = [];
  private pipeline?: RenderPipeline;
  private resources: Effect[] = [];
  private lastRenderSize = new Vector2();
  private effectsKey = '';
  private graphics?: Graphics;
  private readonly viewSize = new Vector2();
  private width = 1;
  private height = 1;
  private frame = 0;
  private debugMode: DebugMode = 'beauty';
  private overrides: Overrides = {};
  private shadowNeedsUpdate = true;
  private outdoorShadow = false;
  private lastSphereShadow = new Vector3(Infinity, 0, 0);
  private pinnedAspect: number | null = null;
  private timer?: GpuTimer;
  private timing = false;
  private warmingUp = false;
  private active = { planar: false, ssr: false, ao: false, temporal: false, bloom: false };
  private planarBaseUpdate: typeof NodeUpdateType[keyof typeof NodeUpdateType];
  private readonly debugMaterials = new Map<string, MeshBasicNodeMaterial>();

  static async create(canvas: HTMLCanvasElement, assets: LoungeAssets, forceWebGL: boolean, trackTimestamp: boolean) {
    let gpu: WebGPURenderer;
    try {
      gpu = new WebGPURenderer({ canvas, forceWebGL });
      await gpu.init();
    } catch (error) {
      if (forceWebGL) throw error;
      gpu = new WebGPURenderer({ canvas, forceWebGL: true });
      await gpu.init();
    }
    const engine = new LoungeRenderer(gpu, assets);
    engine.setTiming(trackTimestamp);
    return engine;
  }

  private constructor(private readonly renderer: WebGPURenderer, assets: LoungeAssets) {
    this.assets = assets;
    this.canvas = renderer.domElement;
    this.renderer.toneMapping = AgXToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;

    this.renderer.info.autoReset = false;
    this.scene.background = assets.sky;
    this.sun = new DirectionalLight(new Color(assets.suite.sun.color), assets.suite.sun.intensity);
    this.sun.position.fromArray(assets.suite.sun.position);
    this.sun.target.position.fromArray(assets.suite.sun.target);
    this.sun.castShadow = true;
    this.sun.shadow.autoUpdate = false;
    this.sun.shadow.bias = -.00024;
    this.sun.shadow.normalBias = .024;
    this.sun.shadow.camera.left = -19;
    this.sun.shadow.camera.right = 22;
    this.sun.shadow.camera.top = 20;
    this.sun.shadow.camera.bottom = -19;
    this.sun.shadow.camera.near = .15;
    this.sun.shadow.camera.far = 58;
    const aquariumLight = new PointLight(0xb9f4ff, 7.8, 2.65, 2);
    aquariumLight.position.set(-1.7, 3.57, -7.31);
    this.scene.add(this.sun, this.sun.target, aquariumLight, assets.model, this.bubbles);

    const ground = new Object3D();
    ground.position.fromArray(assets.suite.reflector.position);
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    this.reflections = reflector({ target: ground, resolutionScale: .5, generateMipmaps: true, bounces: false });
    const planar = this.reflections.reflector;
    const selectRooms = roomVisibility(assets);
    if (selectRooms) {
      const reflectedCamera = planar.getVirtualCamera(this.camera);
      // Shadow maps have their own camera and must retain all of the casters.
      this.sun.shadow.camera.layers.enableAll();
      this.scene.onBeforeRender = (_renderer, _scene, camera) => {
        if (camera !== this.camera && camera !== reflectedCamera) return;
        if (this.warmingUp) {
          camera.layers.enableAll();
          return;
        }
        selectRooms(camera);
        // Reflections through a doorway also need rooms visible to the player.
        if (camera === reflectedCamera) camera.layers.mask |= this.camera.layers.mask;
      };
    }
    const capture = planar.updateBefore.bind(planar);
    planar.updateBefore = frame => {
      // All three floors read the same planar texture. Hide them while it is being captured.
      const visible = assets.floors.filter(surface => surface.visible);
      for (const surface of visible) surface.visible = false;
      const background = this.scene.background;
      this.scene.background = assets.radiance;
      try {
        return capture(frame);
      } finally {
        this.scene.background = background;
        for (const surface of visible) surface.visible = true;
      }
    };
    this.planarBaseUpdate = planar.updateBeforeType;
    this.stage = shadeLounge(assets, this.controls, this.reflections);
    this.originalMaterials = this.stage.artDebug.map(mesh => mesh.material);
    assets.model.traverse(object => {
      if (!/^Goldfish[ _]\d+$/.test(object.name)) return;
      this.fish.push({ node: object, rest: object.position.clone(), tail: object.children.find(child => /^Fish[ _]Tail/.test(child.name)) });
    });
  }

  get webgpu() { return 'isWebGPUBackend' in this.renderer.backend; }
  get backend() { return this.webgpu ? 'WebGPU' : 'WebGL 2'; }

  private get device() {
    const backend = this.renderer.backend as typeof this.renderer.backend & { device?: GPUDevice };
    return this.webgpu ? backend.device : undefined;
  }

  setTiming(enabled: boolean) {
    this.timing = enabled;
    const device = this.device;
    if (enabled && !this.timer && device?.features.has('timestamp-query')) this.timer = new GpuTimer(device);
  }

  apply(preferences: Preferences) {
    this.graphics = { ...preferences.graphics };
    const { vegetation, textures, shadows } = this.graphics;
    this.controls.textureBias.value = bias[textures];
    this.stage.vegetation.forEach((object, index) => {
      object.visible = index < ({ low: 0, medium: 1, high: 2, ultra: 3 }[vegetation]);
    });
    const size = shadowSize[shadows];
    if (size !== this.sun.shadow.mapSize.x) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
      this.shadowNeedsUpdate = true;
    }
    // Keep the sun's penumbra about the same width as the shadow resolution changes.
    this.sun.shadow.radius = .10 * size / (this.sun.shadow.camera.right - this.sun.shadow.camera.left);
    this.camera.fov = preferences.fov;
    this.resize(this.width, this.height);
    this.rebuildPipeline();
  }

  setDebug(mode: DebugMode, overrides: Overrides = this.overrides) {
    this.debugMode = mode;
    this.overrides = overrides;
    this.controls.baked.value = mode === 'sun only' ? 0 : 1;
    this.controls.direct.value = mode === 'baked only' ? 0 : 1;
    this.controls.reflectionGain.value = mode === 'baked only' || mode === 'sun only' ? 0 : 1;
    this.sun.intensity = this.assets.suite.sun.intensity * this.controls.direct.value;
    this.applyDiagnosticMaterial(mode);
    this.rebuildPipeline();
  }

  private applyDiagnosticMaterial(mode: DebugMode) {
    this.stage.artDebug.forEach((mesh, index) => {
      if (mode !== 'lightmap UV' && mode !== 'reflection') {
        mesh.material = this.originalMaterials[index];
        return;
      }
      const attr = mesh.geometry.hasAttribute('uv1');
      const floor = this.assets.floors.includes(mesh);
      const key = mode === 'reflection' ? (floor ? 'reflection-floor' : 'reflection-probe') : (attr ? 'uv1' : 'none');
      let material = this.debugMaterials.get(key);
      if (!material) {
        material = new MeshBasicNodeMaterial();
        if (mode === 'reflection') {
          const reflected = this.stage.probeRadiance(normalWorld, float(floor ? .24 : .34));
          material.colorNode = floor ? mix(reflected, vec3(this.reflections.level(float(2.1)).rgb), this.controls.planar) : reflected;
        } else {
          material.colorNode = attr ? vec3(uv(1).fract(), .34) : vec3(.11, .13, .14);
        }
        this.debugMaterials.set(key, material);
      }
      mesh.material = material;
    });
  }

  private rebuildPipeline() {
    if (!this.graphics) return;
    const { reflections: method, ao: occlusion, aa, post } = this.graphics;
    const diagnostic = this.debugMode !== 'beauty';
    const planar = (this.overrides.planar ?? method !== 'probe') &&
      this.debugMode !== 'baked only' && this.debugMode !== 'sun only' && this.debugMode !== 'lightmap UV';
    const traces = this.webgpu && (this.overrides.ssr ?? (method === 'hybrid' || method === 'ultra')) &&
      (!diagnostic || this.debugMode === 'reflection');
    const contact = (this.overrides.ao ?? occlusion) && (!diagnostic || this.debugMode === 'AO');
    const temporal = this.webgpu && aa === 'temporal' && !diagnostic;
    const spatial = aa !== 'off' && !temporal && !diagnostic;
    const glow = (this.overrides.bloom ?? (post === 'high' || post === 'ultra')) && !diagnostic;
    const key = [planar, traces, contact, temporal, spatial, glow, method, post, this.debugMode].join('/');
    if (this.effectsKey === key) return;
    this.effectsKey = key;
    this.active = { planar, ssr: traces, ao: contact, temporal, bloom: glow };
    this.controls.planar.value = planar ? 1 : 0;
    this.reflections.reflector.updateBeforeType = planar ? this.planarBaseUpdate : NodeUpdateType.NONE;
    this.reflections.reflector.resolutionScale = method === 'ultra' ? .76 : method === 'planar' ? .40 : .58;

    const previous = this.pipeline;
    const resources = this.resources;
    this.resources = [];
    const scenePass = pass(this.scene, this.camera);
    this.resources.push(scenePass);
    const normalMode = this.debugMode === 'normals';
    const roughMode = this.debugMode === 'roughness';
    const needNormal = traces || contact || normalMode;
    const needMaterial = traces || roughMode;
    const needsMrt = needNormal || needMaterial || temporal;
    if (needsMrt) {
      const outputs: Record<string, Node> = { output };
      if (needNormal) outputs.normal = packNormalToRGB(normalView);
      if (needMaterial) {
        const receiveSSR = positionWorld.y.sub(.005).abs().greaterThan(.021).select(float(1), float(0));
        outputs.metalrough = vec4(metalness, roughness, receiveSSR, 1);
      }
      if (temporal) outputs.velocity = velocity;
      scenePass.setMRT(mrt(outputs));
      if (needNormal) scenePass.getTexture('normal').type = UnsignedByteType;
      if (needMaterial) scenePass.getTexture('metalrough').type = UnsignedByteType;
    }
    const beauty = scenePass.getTextureNode('output');
    const depth = scenePass.getTextureNode('depth');
    const normals = needNormal
      ? sample(coords => unpackRGBToNormal(scenePass.getTextureNode('normal').sample(coords).rgb))
      : null;
    let result = beauty as Node<'vec4'>;
    if (traces && normals) {
      const metalrough = scenePass.getTextureNode('metalrough');
      const trace = ssr(beauty, depth, normals, {
        stochastic: false, metalnessNode: metalrough.r, roughnessNode: metalrough.g,
        reflectNonMetals: true,
      });
      trace.resolutionScale = method === 'ultra' ? .68 : .42;
      trace.maxDistance.value = 6.5;
      trace.thickness.value = .11;
      trace.intensity.value = .48;
      this.resources.push(trace);
      const hits = trace.getTextureNode();
      const mask = metalrough.b
        .mul(metalrough.g.oneMinus().pow(3)).mul(metalrough.r.mul(.68).add(.32));
      const edge = screenUV.min(screenUV.oneMinus());
      const amount = hits.a.greaterThan(.001).select(float(1), float(0))
        .mul(edge.x.min(edge.y).smoothstep(.014, .10)).mul(mask);
      const composite = beauty.rgb.mul(amount.mul(.042).oneMinus()).add(hits.rgb.mul(amount));
      result = vec4(composite, beauty.a);
      if (this.debugMode === 'reflection') result = vec4(beauty.rgb.add(hits.rgb.mul(amount).mul(2.2)), 1);
    }
    if (contact && normals) {
      const ambient = ao(depth, normals, this.camera);
      ambient.radius.value = .55;
      ambient.thickness.value = .26;
      ambient.samples.value = temporal || post === 'ultra' ? 12 : 8;
      ambient.useTemporalFiltering = temporal;
      ambient.resolutionScale = post === 'ultra' ? .65 : .5;
      this.resources.push(ambient);
      const visibility = ambient.getTextureNode().r;
      result = vec4(result.rgb.mul(mix(1, visibility, .34)), result.a);
      if (this.debugMode === 'AO') result = vec4(vec3(visibility), 1);
    }
    if (temporal) {
      const antialias = traa(result, depth, scenePass.getTextureNode('velocity'), this.camera);
      this.resources.push(antialias);
      result = vec4(antialias);
    }
    if (glow) {
      const glowNode = bloom(result, post === 'ultra' ? .15 : .11, .35, 1.65);
      this.resources.push(glowNode);
      result = vec4(result.rgb.add(vec4(glowNode).rgb), result.a);
    }
    if (normalMode && normals) result = vec4(normals.mul(.5).add(.5), 1);
    if (roughMode) result = vec4(vec3(scenePass.getTextureNode('metalrough').g), 1);
    if (this.debugMode === 'depth') result = vec4(vec3(scenePass.getLinearDepthNode().mul(17).oneMinus().clamp()), 1);

    this.pipeline = new RenderPipeline(this.renderer);
    if (spatial) {
      const aaNode = fxaa(renderOutput(result));
      this.resources.push(aaNode);
      this.pipeline.outputColorTransform = false;
      this.pipeline.outputNode = aaNode;
    } else {
      this.pipeline.outputNode = result;
    }
    previous?.dispose();
    for (const actor of resources) actor.dispose();
  }

  resize(width: number, height: number) {
    this.width = Math.max(width, 1);
    this.height = Math.max(height, 1);
    this.camera.aspect = this.pinnedAspect ?? (this.width / this.height);
    this.camera.updateProjectionMatrix();
    const dpr = Math.min(devicePixelRatio, 1.5);
    const limit = Math.min(1, 1920 / (this.width * dpr), 1080 / (this.height * dpr));
    this.renderer.setPixelRatio(dpr * limit * (this.pinnedAspect ? 1 : (this.graphics?.resolution ?? 1)));
    this.renderer.setSize(this.width, this.height, false);
    this.renderer.getDrawingBufferSize(this.lastRenderSize);
  }

  useShot(shot: Shot, fixedAspect = false) {
    this.camera.position.fromArray(shot.position);
    this.camera.lookAt(new Vector3().fromArray(shot.target));
    this.camera.fov = shot.fov;
    this.pinnedAspect = fixedAspect ? 16 / 9 : null;
    this.resize(this.width, this.height);
  }

  update(seconds: number, frozen = false) {
    this.controls.clock.value = seconds;
    for (const [index, { node, rest, tail }] of this.fish.entries()) {
      const time = seconds * (.64 + index * .18) + index * 2.65;
      const offset = frozen ? 0 : Math.sin(time) * (.38 - index * .07);
      node.position.set(rest.x + offset, rest.y + (frozen ? 0 : Math.sin(time * 1.75) * .09), rest.z);
      if (tail) tail.rotation.y = frozen ? 0 : Math.sin(time * 6.8) * .54;
    }
    updateBubbles(this.bubbles, seconds);
  }

  render() {
    const size = this.active.planar && this.reflections.reflector.resolutionScale;
    if (size) this.reflections.reflector.updateBeforeType = this.planarBaseUpdate;
    this.updateSunCapture();
    const sphereMoved = this.assets.sphere.position.distanceToSquared(this.lastSphereShadow) > .00015;
    if (this.shadowNeedsUpdate || sphereMoved) {
      this.sun.shadow.needsUpdate = true;
      this.lastSphereShadow.copy(this.assets.sphere.position);
      this.shadowNeedsUpdate = false;
    }
    this.controls.spherePosition.value.copy(this.assets.sphere.position);
    this.renderer.info.reset();
    const timed = this.timing && ++this.frame % 12 === 0 && this.timer?.begin();
    try {
      this.pipeline?.render();
    } finally {
      if (timed) this.timer?.end();
    }
  }

  private updateSunCapture() {
    const outdoor = this.camera.position.x > 8.1;
    if (outdoor === this.outdoorShadow) return;
    this.outdoorShadow = outdoor;
    const shadow = this.sun.shadow;
    const capture = shadow.camera;
    this.sun.position.fromArray(this.assets.suite.sun.position);
    this.sun.target.position.fromArray(this.assets.suite.sun.target);
    if (outdoor) {
      // Move the shadow capture over the campus while keeping the same sunlight direction.
      this.sun.position.sub(this.sun.target.position).setLength(62);
      this.sun.target.position.set(28, 2, 4);
      this.sun.position.add(this.sun.target.position);
    }
    capture.left = outdoor ? -24 : -19;
    capture.right = outdoor ? 25 : 22;
    capture.top = outdoor ? 19 : 20;
    capture.bottom = outdoor ? -17 : -19;
    capture.far = outdoor ? 106 : 58;
    capture.updateProjectionMatrix();
    shadow.radius = .10 * shadow.mapSize.x / (capture.right - capture.left);
    this.shadowNeedsUpdate = true;
  }

  async warmup() {
    const device = this.device;
    device?.pushErrorScope('validation');
    // Warm the real render passes with materials from every room before the first turn.
    this.warmingUp = true;
    const culled: Object3D[] = [];
    this.scene.traverse(object => {
      if (object.frustumCulled) {
        culled.push(object);
        object.frustumCulled = false;
      }
    });
    try {
      this.render();
      await device?.queue.onSubmittedWorkDone();
    } finally {
      for (const object of culled) object.frustumCulled = true;
      this.warmingUp = false;
      const error = await device?.popErrorScope();
      if (error) throw new Error(error.message);
    }
  }

  animate(callback: ((time: number) => void) | null) {
    void this.renderer.setAnimationLoop(callback);
  }

  stats() {
    this.renderer.getDrawingBufferSize(this.viewSize);
    const { render, memory } = this.renderer.info;
    return {
      backend: this.backend,
      resolution: [this.viewSize.x, this.viewSize.y],
      active: { ...this.active },
      drawCalls: render.drawCalls,
      triangles: render.triangles,
      geometries: memory.geometries,
      textures: memory.textures,
      gpuMs: this.timer?.latest,
      gpuTimestamps: this.device?.features.has('timestamp-query') ?? false,
    };
  }

  dispose() {
    this.bubbles.geometry.dispose();
    this.bubbles.material.dispose();
    this.bubbles.dispose();
    this.timer?.dispose();
    this.pipeline?.dispose();
    this.resources.forEach(item => item.dispose());
    this.reflections.dispose();
    const textures = new Set<Texture>([this.assets.sky, this.assets.radiance, ...this.assets.probes, ...this.assets.lightmaps.values()]);
    textures.forEach(item => item.dispose());
    this.stage.artDebug.forEach((mesh, index) => {
      mesh.geometry.dispose();
      const materials = this.originalMaterials[index];
      (Array.isArray(materials) ? materials : [materials]).forEach(item => item.dispose());
    });
    this.debugMaterials.forEach(item => item.dispose());
    this.renderer.dispose();
  }
}

const bubbleCount = 20;
const transform = new Matrix4();

function makeBubbles() {
  const material = new MeshBasicNodeMaterial({ transparent: true, opacity: .31, depthWrite: false });
  material.colorNode = color(0xb4f8ed);
  const geometry = new SphereGeometry(1, 7, 5);
  const bubbles = new InstancedMesh(geometry, material, bubbleCount);
  bubbles.name = 'Water Bubbles';
  bubbles.instanceMatrix.setUsage(DynamicDrawUsage);
  bubbles.frustumCulled = false;
  updateBubbles(bubbles, 0);
  return bubbles;
}

function updateBubbles(bubbles: InstancedMesh, t: number) {
  for (let i = 0; i < bubbleCount; i++) {
    const age = (t * (.20 + (i % 3) * .035) + i * .247) % 1;
    const size = .012 + (i % 6) * .003;
    transform.makeScale(size, size, size);
    transform.setPosition(-1.23 + (i % 2 ? .92 : -.84) + Math.sin(age * 7 + i) * .055, 1.02 + age * 2.48, -7.61);
    bubbles.setMatrixAt(i, transform);
  }
  bubbles.instanceMatrix.needsUpdate = true;
}
