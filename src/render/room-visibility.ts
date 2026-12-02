import { Box3, Camera, Frustum, Matrix4, Vector3 } from 'three/webgpu';
import type { LoungeAssets } from '../assets';

const shared = 0;
const lounge = 1;
const gallery = 2;
const suite = 3;
const exterior = 4;

function opening(assets: LoungeAssets, name: string, wallAxis: 'x' | 'z') {
  const first = assets.suite.colliders.find(collider => collider.id === name + ' wall 0');
  const last = assets.suite.colliders.find(collider => collider.id === name + ' wall 1');
  if (!first || !last) return;

  const axis = wallAxis === 'x' ? 0 : 2;
  const span = wallAxis === 'x' ? 2 : 0;
  const low = first.position[span] + first.size[span] / 2;
  const high = last.position[span] - last.size[span] / 2;
  const plane = first.position[axis];
  const depth = first.size[axis] / 2 + .25;
  // Leave room around the rounded arch and keep both rooms active while crossing the wall.
  const min = new Vector3(low - .25, -.15, low - .25);
  const max = new Vector3(high + .25, 3.65, high + .25);
  min[wallAxis] = plane - depth;
  max[wallAxis] = plane + depth;
  return new Box3(min, max);
}

export function roomVisibility(assets: LoungeAssets) {
  const galleryOpening = opening(assets, 'Gallery Portal', 'x');
  const suiteOpening = opening(assets, 'Suite Portal', 'z');
  if (!galleryOpening || !suiteOpening) return;

  for (const object of assets.model.children) {
    const name = object.name.replaceAll('_', ' ');
    let layer = shared;
    if (/^(Baked )?Gallery/.test(name)) layer = gallery;
    if (/^(Baked )?Suite/.test(name)) layer = suite;
    if (/^(Baked (Floor|Furnishings)|Aquarium|Tank Background|Goldfish|Calibration Sphere)/.test(name)) layer = lounge;
    if (/^(Landscape|Rolling Meadow|Meadow Grass|Campus)/.test(name)) layer = exterior;
    object.traverse(child => child.layers.set(layer));
  }

  const frustum = new Frustum();
  const projection = new Matrix4();
  return (camera: Camera) => {
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
    const { x, y, z } = camera.position;
    if (x > 7.38 || x < -22.84 || z < -8.14 || z > 19.59 || y > 5.4) {
      // The public paths can look back into the pavilion through its exterior windows and door.
      camera.layers.set(shared);
      for (const layer of [lounge, gallery, suite, exterior]) camera.layers.enable(layer);
      return;
    }
    const inGallery = x <= galleryOpening.max.x && z <= suiteOpening.max.z;
    const inSuite = z >= suiteOpening.min.z && x >= galleryOpening.min.x;
    const inLounge = x >= galleryOpening.min.x && z <= suiteOpening.max.z;
    const seesGalleryDoor = frustum.intersectsBox(galleryOpening);
    const seesSuiteDoor = frustum.intersectsBox(suiteOpening);
    const seesLounge = inLounge || (inGallery && seesGalleryDoor) || (inSuite && seesSuiteDoor);

    camera.layers.set(shared);
    if (seesLounge) camera.layers.enable(lounge);
    if (inGallery || (seesLounge && seesGalleryDoor)) camera.layers.enable(gallery);
    if (inSuite || (seesLounge && seesSuiteDoor)) camera.layers.enable(suite);
    if (seesLounge || inSuite) camera.layers.enable(exterior);
  };
}
