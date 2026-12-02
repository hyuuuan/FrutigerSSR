import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three/webgpu';
import type { LoungeAssets, Triple } from './assets';
import { eastWallWithoutDoor } from './campus';
import type { BoxCollider } from './campus-geometry';

const step = 1 / 120;
const eyeToCenter = .79;
const standingEye = 1.64;

export class LoungePhysics {
  private readonly world: RAPIER.World;
  private readonly player: RAPIER.RigidBody;
  private readonly capsule: RAPIER.Collider;
  private readonly character: RAPIER.KinematicCharacterController;
  private readonly sphere: RAPIER.RigidBody;
  private readonly door: RAPIER.Collider;
  private readonly spawn: RAPIER.Vector;
  private doorClosed = true;
  private accumulator = 0;
  private verticalSpeed = 0;
  private movement = new Vector3();

  static async create(assets: LoungeAssets, start: Triple) {
    await RAPIER.init();
    return new LoungePhysics(assets, start);
  }

  private constructor(private readonly assets: LoungeAssets, start: Triple) {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = step;
    for (const box of [...eastWallWithoutDoor(assets.suite.colliders), ...assets.campus.solids.boxes]) {
      this.addBox(box);
    }
    for (const geometry of assets.campus.solids.surfaces) {
      const vertices = new Float32Array(geometry.getAttribute('position').array);
      const indices = Uint32Array.from(geometry.index!.array);
      this.world.createCollider(RAPIER.ColliderDesc.trimesh(vertices, indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES));
      geometry.dispose();
    }
    this.door = this.addBox(assets.campus.door.collider);
    this.spawn = { x: start[0], y: standingEye - eyeToCenter, z: start[2] };
    this.player = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(this.spawn.x, this.spawn.y, this.spawn.z));
    this.capsule = this.world.createCollider(RAPIER.ColliderDesc.capsule(.52, .31), this.player);
    this.character = this.world.createCharacterController(.016);
    this.character.enableSnapToGround(.15);
    this.character.enableAutostep(.16, .14, false);
    this.character.setApplyImpulsesToDynamicBodies(true);
    this.character.setCharacterMass(56);

    const { position: [x, y, z], radius } = assets.suite.sphere;
    this.sphere = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z)
      .setCcdEnabled(true).setLinearDamping(.52).setAngularDamping(.67));
    this.world.createCollider(RAPIER.ColliderDesc.ball(radius).setDensity(1.6)
      .setRestitution(.22).setFriction(.8), this.sphere);
  }

  private addBox({ position: [x, y, z], size: [w, h, d], yaw = 0 }: BoxCollider) {
    const shape = RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setTranslation(x, y, z);
    if (yaw) shape.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });
    return this.world.createCollider(shape);
  }

  tick(dt: number, sideways: number, forward: number, yaw: number, sprint: boolean, eye: Vector3) {
    this.accumulator = Math.min(this.accumulator + dt, .06);
    const speed = sprint ? 4.75 : 2.55;
    this.movement.set(sideways, 0, -forward);
    if (this.movement.lengthSq() > 1) this.movement.normalize();
    this.movement.applyAxisAngle(up, yaw).multiplyScalar(speed * step);
    while (this.accumulator >= step) {
      const position = this.player.translation();
      const closed = this.assets.campus.door.update(position, step);
      if (this.doorClosed !== closed) {
        this.door.setEnabled(closed);
        this.doorClosed = closed;
      }
      this.verticalSpeed = Math.max(-12, this.verticalSpeed - 9.81 * step);
      this.movement.y = this.verticalSpeed * step;
      this.character.computeColliderMovement(this.capsule, this.movement);
      if (this.character.computedGrounded()) this.verticalSpeed = -.35;
      const allowed = this.character.computedMovement();
      this.player.setNextKinematicTranslation({
        x: position.x + allowed.x, y: position.y + allowed.y, z: position.z + allowed.z,
      });
      this.world.step();
      this.accumulator -= step;
    }
    let position = this.player.translation();
    if (position.y < -10) {
      this.verticalSpeed = 0;
      this.player.setTranslation(this.spawn, true);
      position = this.spawn;
    }
    eye.set(position.x, position.y + eyeToCenter, position.z);
    this.syncSphere();
  }

  private syncSphere() {
    const { x, y, z } = this.sphere.translation();
    const rotation = this.sphere.rotation();
    this.assets.sphere.position.set(x, y, z);
    this.assets.sphere.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
  }

  setSphereForCapture([x, y, z]: Triple) {
    this.sphere.setTranslation({ x, y, z }, true);
    this.sphere.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.syncSphere();
  }

  dispose() {
    this.world.free();
  }
}

const up = new Vector3(0, 1, 0);
