import { Color, Mesh, MeshStandardMaterial, Vector3 } from 'three/webgpu';
import type { Group, Material } from 'three/webgpu';
import type { Campus } from './campus';

const grade = .017;
const grassColors = new Map([
  ['Meadow', 0x50da1b],
  ['Meadow Blade 0', 0x3ba413],
  ['Meadow Blade 1', 0x48be14],
  ['Meadow Blade 2', 0x61cc20],
]);

function blend(start: number, end: number, value: number) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

function terrace(x: number, z: number) {
  return blend(7.55, 10.5, x) * (1 - blend(55, 66, x)) * blend(-23, -12, z) * (1 - blend(23.2, 33, z));
}

function originalGrassBase(x: number, z: number) {
  const distance = Math.max(0, Math.abs(x) - 6, Math.abs(z) - 6);
  return -.24 + Math.min(1, distance / 18) * (1.18 + 1.08 * Math.sin(x * .16 + z * .05) +
    .92 * Math.cos(z * .21 - x * .07) + .33 * Math.sin(z * .44 + x * .29));
}

function paved(x: number, z: number, campus: Campus) {
  if (campus.footprints.some(footprint => Math.abs(x - footprint.x) < footprint.width / 2 + .14 &&
    Math.abs(z - footprint.z) < footprint.depth / 2 + .14)) return true;
  return campus.hardscape.some(({ points, halfWidthSq }) => {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (Math.min(a.y, b.y) > .4) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
      if ((x - a.x - dx * t) ** 2 + (z - a.z - dz * t) ** 2 < halfWidthSq) return true;
    }
    return false;
  });
}

export function prepareLandscape(model: Group, campus: Campus) {
  model.updateMatrixWorld(true);
  const point = new Vector3();
  const turf = new Set<Material>();
  model.traverse(object => {
    if (!(object instanceof Mesh) || !/^(Rolling[ _]Meadow|Meadow[ _]Grass)/.test(object.name)) return;
    const terrain = object.name.startsWith('Rolling');
    const geometry = object.geometry;
    const position = geometry.getAttribute('position');
    const inverseWorld = object.matrixWorld.clone().invert();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld);
      const height = terrain ? point.y : originalGrassBase(point.x, point.z);
      point.y += (grade - height) * terrace(point.x, point.z);
      point.applyMatrix4(inverseWorld);
      position.setY(i, point.y);
    }
    position.needsUpdate = true;
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    if (terrain) {
      geometry.computeVertexNormals();
      campus.solids.surfaces.push(geometry.clone().applyMatrix4(object.matrixWorld));
    } else {
      const index = geometry.index;
      if (index) {
        const visibleTriangles: number[] = [];
        for (let i = 0; i < index.count; i += 3) {
          const a = index.getX(i);
          const b = index.getX(i + 1);
          const c = index.getX(i + 2);
          point.set((position.getX(a) + position.getX(b) + position.getX(c)) / 3, 0,
            (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3).applyMatrix4(object.matrixWorld);
          if (!paved(point.x, point.z, campus)) visibleTriangles.push(a, b, c);
        }
        geometry.setIndex(visibleTriangles);
      }
    }
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) turf.add(material);
  });
  return Object.fromEntries([...turf].flatMap(material => {
    const hex = grassColors.get(material.name);
    return hex !== undefined && material instanceof MeshStandardMaterial ? [[material.name, new Color(hex).toArray()]] : [];
  }));
}
