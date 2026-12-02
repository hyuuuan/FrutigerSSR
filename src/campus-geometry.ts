import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  Group, Mesh, MeshPhysicalMaterial, SphereGeometry, TubeGeometry, Vector3,
} from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Suite, Triple } from './assets';

export type BoxCollider = Suite['colliders'][number];
export type SolidCampus = { boxes: BoxCollider[]; surfaces: BufferGeometry[] };

export function campusPalette() {
  const enamel = (name: string, color: number, roughness: number, metalness = 0, clearcoat = .36) =>
    new MeshPhysicalMaterial({ name: 'Campus ' + name, color, roughness, metalness, clearcoat });
  return {
    pearl: enamel('Porcelain', 0xf2faf5, .3),
    blue: enamel('Cobalt', 0x087eae, .24, .23),
    aqua: enamel('Lagoon', 0x08bbc1, .22, .18),
    sage: enamel('Pistachio', 0x91ce34, .42),
    silver: enamel('Titanium', 0xa2c9d9, .26, .65),
    paving: enamel('Paving', 0xdbebdd, .74, 0, 0),
    floor: enamel('Floor', 0xb8deda, .4),
    glass: new MeshPhysicalMaterial({ name: 'Campus Glazing', color: 0x48beda, roughness: .13, clearcoat: .65,
      transparent: true, opacity: .29, side: DoubleSide, depthWrite: false }),
    glow: new MeshPhysicalMaterial({ name: 'Campus Light', color: 0x84eaff, emissive: 0x2acdec,
      emissiveIntensity: .59, roughness: .34 }),
    leaf: enamel('Leaves', 0x36a81b, .78, 0, 0),
    darkLeaf: enamel('Evergreen', 0x197842, .68, 0, 0),
  };
}

export type CampusPalette = ReturnType<typeof campusPalette>;
type Finish = keyof CampusPalette;

export class CampusBuilder {
  private readonly batches = new Map<Finish, BufferGeometry[]>();
  private readonly name: string;

  constructor(name: string, private readonly palette: CampusPalette, private readonly solids: SolidCampus) {
    this.name = 'Campus ' + name;
  }

  add(geometry: BufferGeometry, finish: Finish) {
    const batch = this.batches.get(finish) ?? [];
    batch.push(geometry);
    this.batches.set(finish, batch);
  }

  block(position: Triple, size: Triple, finish: Finish, solid = false) {
    this.add(new BoxGeometry(...size).translate(...position), finish);
    if (solid) this.solids.boxes.push({ id: this.name, position, size });
  }

  column(position: Triple, top: number, bottom: number, height: number, finish: Finish, segments = 32) {
    this.add(new CylinderGeometry(top, bottom, height, segments).translate(...position), finish);
  }

  oval(position: Triple, scale: Triple, finish: Finish, dome = false) {
    this.add(new SphereGeometry(1, 36, 16, 0, Math.PI * 2, 0, dome ? Math.PI / 2 : Math.PI)
      .scale(...scale).translate(...position), finish);
  }

  tube(points: Vector3[], radius: number, finish: Finish, closed = false, segments = points.length * 2) {
    this.add(new TubeGeometry(new CatmullRomCurve3(points, closed), segments, radius, 6, closed), finish);
  }

  build(group: Group) {
    for (const [finish, geometries] of this.batches) {
      const geometry = mergeGeometries(geometries)!;
      for (const part of geometries) part.dispose();
      const mesh = new Mesh(geometry, this.palette[finish]);
      mesh.name = `${this.name} ${finish}`;
      group.add(mesh);
    }
    this.batches.clear();
  }
}

export function loop(x: number, y: number, z: number, rx: number, rz: number) {
  return Array.from({ length: 32 }, (_, i) => {
    const angle = i * Math.PI / 16;
    return new Vector3(x + rx * Math.cos(angle), y, z + rz * Math.sin(angle));
  });
}

function ribbon(left: Vector3[], right: Vector3[]) {
  const vertices: number[] = [];
  const uvs: number[] = [];
  const triangles: number[] = [];
  for (let i = 0; i < left.length; i++) {
    vertices.push(...left[i].toArray(), ...right[i].toArray());
    uvs.push(0, i / (left.length - 1), 1, i / (left.length - 1));
    const n = i * 2;
    if (i) triangles.push(n - 2, n - 1, n, n, n - 1, n + 1);
  }
  // Match the primitive attributes so the surface can share its architectural material batch.
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

export function walkSurface(builder: CampusBuilder, solids: SolidCampus, points: Triple[], width: number,
                            kind: 'porch' | 'path' | 'sky') {
  const waypoints = points.map(point => new Vector3(...point));
  const curve = new CatmullRomCurve3(waypoints);
  const centers = kind === 'porch' ? waypoints : curve.getSpacedPoints(Math.ceil(curve.getLength() * 2));
  const left: Vector3[] = [];
  const right: Vector3[] = [];
  for (let i = 0; i < centers.length; i++) {
    const direction = centers[Math.min(i + 1, centers.length - 1)].clone().sub(centers[Math.max(0, i - 1)]);
    const offset = new Vector3(direction.z, 0, -direction.x).normalize().multiplyScalar(width / 2);
    left.push(centers[i].clone().add(offset));
    right.push(centers[i].clone().sub(offset));
  }
  const top = ribbon(left, right);
  builder.add(top, kind === 'path' ? 'paving' : 'pearl');
  solids.surfaces.push(top.clone());
  const fasciaDepth = kind === 'sky' ? .36 : kind === 'porch' ? .34 : .09;
  const underside = (edge: Vector3[]) => edge.map(point => point.clone().add(new Vector3(0, -fasciaDepth, 0)));
  builder.add(ribbon(underside(left), left), kind === 'sky' ? 'blue' : 'paving');
  builder.add(ribbon(right, underside(right)), kind === 'sky' ? 'blue' : 'paving');
  if (kind !== 'sky') return centers;
  builder.add(ribbon(underside(right), underside(left)), 'blue');

  for (const [index, edge] of [left, right].entries()) {
    const raised = (y: number) => edge.map(point => point.clone().add(new Vector3(0, y, 0)));
    builder.tube(raised(.90), .045, 'pearl', false, centers.length);
    builder.tube(raised(.42), .035, 'aqua', false, centers.length);
    builder.tube(raised(-.11), .041, 'glow', false, centers.length);
    const bottom = raised(-.08);
    const top = raised(1.09);
    solids.surfaces.push(index ? ribbon(top, bottom) : ribbon(bottom, top));
    for (let i = 1; i < edge.length - 1; i += 4) {
      const { x, y, z } = edge[i];
      builder.column([x, y + .45, z], .043, .062, .89, 'silver', 8);
    }
    for (let i = 7; i < edge.length - 5; i += 13) {
      const { x, y, z } = edge[i];
      if (y < 1.4) continue;
      builder.column([x, (y - .49) / 2, z], .18, .26, y - .23, 'pearl', 12);
      solids.boxes.push({ id: 'Skywalk support', position: [x, y / 2, z], size: [.38, y + .3, .38] });
    }
  }
  return centers;
}
