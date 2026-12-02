import { BoxGeometry, Group, Mesh, Vector3 } from 'three/webgpu';
import type { Triple } from './assets';
import { CampusBuilder, campusPalette, loop, walkSurface } from './campus-geometry';
import type { BoxCollider, CampusPalette, SolidCampus } from './campus-geometry';

const exitCenter: Triple = [7.40, .331, 5.13];
const doorWidth = 1.54;
const pavement = .043;
const galleryDeck = 4.2;

type Side = 'north' | 'south' | 'west' | 'east';
type Pavilion = {
  name: string;
  center: [number, number];
  size: [number, number];
  accent: 'sage' | 'aqua' | 'blue';
  entries: [Side[], Side[]];
};

const pavilions: Pavilion[] = [
  { name: 'Solarium', center: [22, -4.2], size: [10.8, 8], accent: 'sage', entries: [['south'], ['south', 'east']] },
  { name: 'Aqua Terminal', center: [24.5, 14], size: [9.2, 8.4], accent: 'aqua', entries: [['north'], ['north', 'south']] },
  { name: 'Cloud Observatory', center: [41.5, -.8], size: [9.4, 9.4], accent: 'blue', entries: [['south'], ['west', 'east']] },
];

function wall(builder: CampusBuilder, pavilion: Pavilion, side: Side, base: number, ceiling: number, entry: boolean) {
  const alongX = side === 'north' || side === 'south';
  const span = pavilion.size[alongX ? 0 : 1];
  const [x, z] = pavilion.center;
  const facing = side === 'north' || side === 'west' ? -1 : 1;
  const plane = facing * pavilion.size[alongX ? 1 : 0] / 2;
  const door = 2.72;
  const frame = (offset: number, y: number, width: number, height: number, depth: number,
                 finish: 'pearl' | 'glass' | 'glow' | Pavilion['accent'], solid = false) => {
    builder.block(alongX ? [x + offset, y, z + plane] : [x + plane, y, z + offset],
      alongX ? [width, height, depth] : [depth, height, width], finish, solid);
  };

  const sections = entry ? [[-span / 2, -door / 2], [door / 2, span / 2]] : [[-span / 2, span / 2]];
  for (const [start, end] of sections) {
    const width = end - start;
    const mid = (start + end) / 2;
    // Full-height collision follows each window section and leaves the doorway clear.
    frame(mid, (base + ceiling) / 2, width, ceiling - base, .11, 'glass', true);
    frame(mid, base + .19, width, .38, .30, 'pearl');
    frame(mid, base + .40, width, .10, .32, pavilion.accent);
    frame(mid, ceiling - .18, width, .36, .32, 'pearl');
    const bays = Math.ceil(width / 2.15);
    for (let i = 0; i <= bays; i++) {
      frame(start + width * i / bays, (base + ceiling) / 2, .12, ceiling - base, .22, 'pearl');
    }
  }
  if (entry) {
    const head = base + 2.84;
    frame(0, (ceiling + head) / 2, door, ceiling - head, .28, 'pearl', true);
    frame(0, head, door, .12, .35, pavilion.accent);
    frame(0, head - .075, door, .039, .36, 'glow');
    for (const offset of [-door / 2, door / 2]) {
      frame(offset, base + 1.40, .14, 2.80, .35, pavilion.accent);
    }
  }
}

function planter(builder: CampusBuilder, x: number, y: number, z: number, scale: number) {
  builder.column([x, y + .21 * scale, z], .58 * scale, .47 * scale, .42 * scale, 'pearl', 20);
  builder.column([x, y + .40 * scale, z], .55 * scale, .55 * scale, .07 * scale, 'sage', 20);
  for (let i = 0; i < 6; i++) {
    const angle = i * Math.PI / 3;
    const dx = Math.cos(angle) * .29 * scale;
    const dz = Math.sin(angle) * .29 * scale;
    const leaf = y + (.76 + (i % 3) * .13) * scale;
    builder.tube([new Vector3(x, y + .38 * scale, z), new Vector3(x + dx, leaf, z + dz)], .029 * scale, 'darkLeaf');
    builder.oval([x + dx, leaf, z + dz], [.22 * scale, .33 * scale, .22 * scale], i % 2 ? 'darkLeaf' : 'leaf');
  }
}

function bench(builder: CampusBuilder, x: number, y: number, z: number, accent: Pavilion['accent']) {
  builder.block([x, y + .21, z], [1.92, .42, .68], 'pearl', true);
  builder.oval([x, y + .44, z], [1.01, .13, .38], accent);
  builder.oval([x, y + .66, z - .29], [.98, .27, .14], accent);
}

function display(builder: CampusBuilder, x: number, y: number, z: number, accent: Pavilion['accent']) {
  builder.block([x, y + .35, z], [1.75, .70, 1.02], 'pearl', true);
  builder.oval([x, y + .70, z], [.94, .12, .59], accent);
  builder.oval([x, y + 1.14, z], [.38, .38, .38], 'glass');
  builder.tube(loop(x, y + 1.14, z, .56, .56).map(point => {
    point.y += (point.x - x) * .64;
    return point;
  }), .044, 'glow', true);
}

function pavilionRooms(pavilion: Pavilion, material: CampusPalette, solids: SolidCampus, parent: Group) {
  const builder = new CampusBuilder(pavilion.name, material, solids);
  const [x, z] = pavilion.center;
  const [width, depth] = pavilion.size;
  for (const [index, floor] of [pavement, galleryDeck].entries()) {
    const ceiling = index ? 7.62 : galleryDeck - .21;
    builder.block([x, floor - .11, z], [width + .09, .22, depth + .09], 'floor', true);
    builder.tube(loop(x, floor + .04, z, width * .48, depth * .47), .023, pavilion.accent, true);
    for (const side of ['north', 'south', 'west', 'east'] as const) {
      wall(builder, pavilion, side, floor, ceiling, pavilion.entries[index].includes(side));
    }
    for (const dx of [-1, 1]) {
      for (const dz of [-1, 1]) {
        builder.column([x + dx * width / 2, (floor + ceiling) / 2, z + dz * depth / 2], .22, .26,
          ceiling - floor, 'pearl', 16);
      }
    }
    bench(builder, x + width * .25, floor, z - depth * .30, pavilion.accent);
    planter(builder, x - width * .34, floor, z - depth * .30, index ? .91 : 1.25);
  }
  builder.block([x, 4.10, z], [width + .24, .145, depth + .24], pavilion.accent);
  builder.tube(loop(x, 7.61, z, width * .56, depth * .57), .15, 'pearl', true);

  switch (pavilion.name) {
    case 'Solarium': {
      planter(builder, x + 2.8, pavement, z + .35, 1.72);
      display(builder, x - 2.35, galleryDeck, z + .30, 'sage');
      builder.oval([x, 7.62, z], [width * .56, 2.55, depth * .57], 'glass', true);
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4;
        const rib = Array.from({ length: 13 }, (_, n) => {
          const arc = n * Math.PI / 24;
          return new Vector3(x + width * .56 * Math.cos(arc) * Math.cos(angle), 7.62 + 2.55 * Math.sin(arc),
            z + depth * .57 * Math.cos(arc) * Math.sin(angle));
        });
        builder.tube(rib, .066, 'pearl');
      }
      builder.tube(loop(x, 8.85, z, width * .49, depth * .50), .046, 'glow', true);
      break;
    }
    case 'Aqua Terminal': {
      display(builder, x - 2.5, pavement, z + .2, 'aqua');
      display(builder, x + 2.5, galleryDeck, z + .45, 'blue');
      builder.block([x, 7.63, z], [width, .18, depth], 'pearl');
      builder.oval([x, 7.86, z], [width * .64, .61, depth * .64], 'blue');
      builder.oval([x, 8.10, z], [width * .59, .93, depth * .62], 'pearl');
      builder.oval([x, 8.77, z], [2.83, .68, 2.32], 'glass');
      builder.tube(loop(x, 7.67, z, width * .60, depth * .60), .048, 'glow', true);
      break;
    }
    default: {
      display(builder, x + 2.4, pavement, z - 1.05, 'blue');
      display(builder, x, galleryDeck, z + 2.24, 'aqua');
      builder.block([x, 7.65, z], [width, .23, depth], 'pearl');
      builder.column([x, 9.75, z], 1.29, 2.49, 4.12, 'blue');
      builder.column([x, 11.87, z], 2.48, 1.19, 2.85, 'aqua');
      builder.oval([x, 12.47, z], [3.25, .47, 3.25], 'pearl');
      builder.oval([x, 13.72, z], [2.66, 1.28, 2.66], 'blue');
      builder.oval([x, 14.57, z], [3.34, .63, 3.34], 'pearl');
      builder.tube(loop(x, 13.32, z, 2.57, 2.57), .065, 'glow', true);
      builder.tube(loop(x, 12.32, z, 3.04, 3.04), .073, 'aqua', true);
      builder.column([x, 15.53, z], .022, .076, 2.62, 'silver', 12);
      break;
    }
  }
  builder.build(parent);
}

function buildExit(parent: Group, material: CampusPalette, solids: SolidCampus) {
  const [x, y, z] = exitCenter;
  const height = 2.62;
  const frame = new CampusBuilder('Garden Exit', material, solids);
  for (const side of [-1, 1]) {
    frame.block([x, y + height / 2, z + side * .84], [.26, height, .14], 'pearl');
    frame.block([x + .018, y + 1.38, z + side * 1.089], [.084, 2.32, .39], 'glass');
  }
  frame.block([x, y + height, z], [.34, .20, 2.44], 'pearl');
  frame.block([x - .17, y + height + .045, z], [.043, .047, 1.25], 'glow');
  frame.block([x + .17, y + height + .045, z], [.043, .047, 1.25], 'glow');
  frame.build(parent);

  const leaves = [-1, 1].map(side => {
    const hinge = new Group();
    hinge.name = 'Campus Sliding Door';
    const panel = new Mesh(new BoxGeometry(.064, 2.40, doorWidth / 2), material.glass);
    panel.position.y = y + 1.20;
    panel.name = 'Campus Door glazing';
    hinge.add(panel);
    for (const dy of [.07, 2.35]) {
      const flange = new Mesh(new BoxGeometry(.097, .10, doorWidth / 2), material.aqua);
      flange.position.y = y + dy;
      flange.name = 'Campus Door flange';
      hinge.add(flange);
    }
    const stile = new Mesh(new BoxGeometry(.096, 2.30, .064), material.pearl);
    stile.position.set(0, y + 1.21, -side * .35);
    stile.name = 'Campus Door stile';
    hinge.add(stile);
    hinge.position.set(x, 0, z + side * doorWidth / 4);
    parent.add(hinge);
    return { hinge, side };
  });
  let fraction = 0;
  return {
    collider: { id: 'Garden sliding door', position: [x, y + 1.25, z], size: [.13, 2.50, doorWidth] } satisfies BoxCollider,
    update(player: { x: number; y: number; z: number }, dt: number) {
      const nearby = Math.abs(player.x - x) < 2.85 && Math.abs(player.z - z) < 1.22 && Math.abs(player.y - y) < 2.32;
      fraction = nearby ? Math.min(1, fraction + dt * 3.4) : Math.max(0, fraction - dt * 1.55);
      const slide = fraction * fraction * (3 - 2 * fraction);
      for (const { hinge, side } of leaves) {
        hinge.position.z = z + side * (doorWidth / 4 + slide * .80);
      }
      return slide < .70;
    },
  };
}

export function buildCampus() {
  const root = new Group();
  root.name = 'Campus';
  const solids: SolidCampus = { boxes: [], surfaces: [] };
  const palette = campusPalette();
  const hardscape: { points: Vector3[]; halfWidthSq: number }[] = [];
  const addPath = (name: string, points: Triple[], width: number, kind: 'porch' | 'path' | 'sky') => {
    const builder = new CampusBuilder(name, palette, solids);
    const centers = walkSurface(builder, solids, points, width, kind);
    builder.build(root);
    if (kind !== 'sky' || points[0][1] < 1 || points.at(-1)![1] < 1) {
      hardscape.push({ points: centers, halfWidthSq: (width / 2 + .13) ** 2 });
    }
  };
  addPath('Pavilion Threshold', [[5.64, .015, 5.13], [6.99, .331, 5.13], [7.82, .331, 5.13], [9.45, .045, 5.13]], 1.99, 'porch');
  const groundPath = (name: string, points: [number, number][], width: number, y = pavement) =>
    addPath(name, points.map(([x, z]) => [x, y, z]), width, 'path');
  groundPath('Garden Promenade', [[9.35, 5.13], [13.9, 5.13], [20, 5.3], [26, 5.4], [32, 5.81], [37.8, 6.3], [41.5, 5.84], [41.5, 3.82]], 2.76);
  groundPath('Solarium Approach', [[19.9, 5.3], [21.65, 3.25], [22, 1.23], [22, -.29]], 2.22, pavement + .005);
  groundPath('Terminal Approach', [[23, 5.3], [24.27, 7.24], [24.5, 8.39], [24.5, 9.88]], 2.17, pavement + .007);
  groundPath('West Ramp Approach', [[12.8, 5.13], [14.1, 6.7], [14.95, 8.42]], 2.4, pavement + .008);
  groundPath('Lookout Garden', [[37.8, 6.25], [39.8, 10.84], [41.1, 13.34], [44.5, 13.7]], 2.21, pavement + .006);

  const skywalk = (name: string, points: Triple[]) => addPath(name, points, 2.52, 'sky');
  skywalk('West Garden Ramp', [[14.8, .047, 8.1], [16, .38, 10.7], [17.4, 1.50, 15], [17.85, 2.65, 19.0],
    [20.6, 3.55, 21.8], [24.2, 4.11, 21.3], [24.5, 4.2, 20.15], [24.5, 4.2, 18.14]]);
  skywalk('Solarium Skywalk', [[24.5, 4.2, 9.85], [24.5, 4.2, 8.23], [23.54, 4.2, 5.83],
    [22.08, 4.2, 2.46], [22, 4.2, -.26]]);
  skywalk('Observatory Skywalk', [[27.37, 4.2, -4.2], [29.12, 4.2, -4.2], [31.50, 4.2, -2.66],
    [33.76, 4.2, -.95], [35.22, 4.2, -.80], [36.84, 4.2, -.80]]);
  skywalk('East Lookout Ramp', [[46.15, 4.2, -.8], [48.7, 4.2, -.8], [51.13, 3.83, .4], [53.0, 3.05, 4.18],
    [52.58, 1.7, 9.7], [49.35, .64, 12.83], [46.83, .08, 13.62], [44.05, .046, 13.7]]);

  for (const pavilion of pavilions) pavilionRooms(pavilion, palette, solids, root);
  const plaza = new CampusBuilder('Garden Plaza', palette, solids);
  for (const [x, z] of [[11.9, 3.4], [13.1, 7.55], [26.73, 7.68], [29.1, 3.86], [34.5, 8.2], [41.85, 9.47]]) {
    plaza.column([x, .48, z], .071, .13, 1.30, 'pearl', 12);
    plaza.oval([x, 1.16, z], [.18, .11, .18], 'glow');
  }
  for (const [x, z, scale] of [[13.0, 2.25, 1.52], [17, 6.92, 1.7], [27.0, 8.75, 1.32], [33.1, 3.08, 1.65],
    [39.20, 8.08, 1.32], [43.1, 6.2, 1.47], [47.8, 14.9, 1.41]]) planter(plaza, x, .018, z, scale);
  plaza.build(root);
  const door = buildExit(root, palette, solids);
  const footprints = pavilions.map(({ center: [x, z], size: [width, depth] }) => ({ x, z, width, depth }));
  return { root, solids, door, hardscape, footprints };
}

export type Campus = ReturnType<typeof buildCampus>;

export function eastWallWithoutDoor(colliders: BoxCollider[]) {
  return colliders.flatMap(collider => {
    if (collider.id !== 'east perimeter') return [collider];
    const [x, y, z] = collider.position;
    const [width, height, depth] = collider.size;
    const exit = exitCenter[2];
    return [[z - depth / 2, exit - .84], [exit + .84, z + depth / 2]].map(([low, high]): BoxCollider => ({
      id: collider.id,
      position: [x, y, (low + high) / 2],
      size: [width, height, high - low],
    }));
  });
}
