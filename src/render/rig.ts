import * as THREE from 'three';
import { reefedSize, type BoatState, type Telemetry } from '../physics/boat';
import type { BoatSpec } from '../physics/boatSpec';

/**
 * Mast, boom, stays and sails. Positions are in the boat's local frame
 * (forward = −z, starboard = +x, up = +y).
 */
export class RigModel {
  readonly group = new THREE.Group();
  private readonly mainPivot = new THREE.Group();
  private readonly mainSail: THREE.Mesh;
  private readonly reefBundle: THREE.Mesh;
  /** The genoa hangs in a frame whose +y runs up the forestay; it spins about that axis. */
  private readonly jibSpin = new THREE.Group();
  private readonly jibSail: THREE.Mesh;
  private readonly furledRoll: THREE.Mesh;
  private readonly forestayAxis: THREE.Vector3;
  private readonly jibClew: THREE.Vector3;
  private readonly windArrow = new THREE.Group();

  constructor(
    private readonly spec: BoatSpec,
    materials: { spar: THREE.Material; sailcloth: THREE.Material; cover: THREE.Material },
  ) {
    const { rig } = spec;
    const mastTop = rig.deckHeight + rig.I + 0.5;
    const mastZ = -rig.mastX;

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, mastTop - rig.deckHeight, 10), materials.spar);
    mast.position.set(0, (rig.deckHeight + mastTop) / 2, mastZ);
    mast.castShadow = true;
    this.group.add(mast);

    // Mainsail and boom swing about the mast.
    this.mainPivot.position.set(0, rig.boomHeight, mastZ);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, rig.E + 0.2, 8), materials.spar);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(0, 0, rig.E / 2);
    this.mainPivot.add(boom);
    this.mainSail = new THREE.Mesh(
      sailGeometry(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, rig.P, 0), new THREE.Vector3(0, 0, rig.E), 0.1),
      materials.sailcloth,
    );
    this.mainSail.castShadow = true;
    this.mainPivot.add(this.mainSail);
    // Sail lowered or reefed onto the boom.
    this.reefBundle = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, rig.E * 0.95, 10), materials.cover);
    this.reefBundle.rotation.x = Math.PI / 2;
    this.reefBundle.position.set(0, 0.12, rig.E * 0.5);
    this.mainPivot.add(this.reefBundle);
    this.group.add(this.mainPivot);

    // Genoa on a roller furler.
    const tack = new THREE.Vector3(0, rig.deckHeight + rig.jibTackHeight, -(rig.mastX + rig.J));
    const head = new THREE.Vector3(0, rig.I - rig.jibTackHeight, rig.J); // relative to the tack
    this.jibClew = new THREE.Vector3(0, rig.jibClewHeight - rig.jibTackHeight, rig.jibFoot);
    this.forestayAxis = head.clone().normalize();
    const rake = Math.atan2(head.z, head.y);

    const jibFrame = new THREE.Group();
    jibFrame.position.copy(tack);
    jibFrame.rotation.x = rake;
    jibFrame.add(this.jibSpin);
    this.group.add(jibFrame);

    const toFrame = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -rake);
    this.jibSail = new THREE.Mesh(
      sailGeometry(
        new THREE.Vector3(0, 0, 0),
        head.clone().applyQuaternion(toFrame),
        this.jibClew.clone().applyQuaternion(toFrame),
        0.12,
      ),
      materials.sailcloth,
    );
    this.jibSail.castShadow = true;
    this.jibSpin.add(this.jibSail);

    const forestayLength = head.length();
    this.furledRoll = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, forestayLength * 0.96, 10), materials.cover);
    this.furledRoll.position.set(0, forestayLength / 2, 0);
    jibFrame.add(this.furledRoll);

    const forestay = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, forestayLength, 4), materials.spar);
    forestay.position.set(0, forestayLength / 2, 0);
    jibFrame.add(forestay);

    // Shrouds from the hounds down to the chainplates on each hull, a little aft of the mast.
    const hounds = new THREE.Vector3(0, rig.deckHeight + rig.I, mastZ);
    for (const side of [-1, 1]) {
      const chainplate = new THREE.Vector3(side * (rig.chainplateAcross ?? spec.hull.spacing / 2), rig.chainplateHeight ?? rig.deckHeight - 0.1, mastZ + 0.9);
      this.group.add(wire(hounds, chainplate, materials.spar));
    }

    // Masthead wind indicator, pointing the way the apparent wind blows.
    const vane = new THREE.Mesh(
      new THREE.ConeGeometry(0.12, 0.9, 8).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xff5a36 }),
    );
    this.windArrow.add(vane);
    this.windArrow.position.set(0, mastTop + 0.3, mastZ);
    this.group.add(this.windArrow);
  }

  update(state: BoatState, telemetry: Telemetry, time: number): void {
    const flap = (luffing: boolean) => (luffing ? 0.06 * Math.sin(time * 23) + 0.03 * Math.sin(time * 37) : 0);

    // Main: lowering slides the head down the mast; a reef ties down the bottom of the sail,
    // leaving a smaller, similar triangle.
    const reef = reefedSize(this.spec.sails.main, state.mainReef);
    const mainAngle = restingAngle(telemetry.main.sheetAngle, telemetry.awa);
    const mainHeight = state.mainHoist * reef.height;
    this.mainSail.visible = mainHeight > 0.01;
    this.mainPivot.rotation.y = mainAngle + flap(telemetry.main.luffing);
    this.mainSail.scale.set(Math.sign(mainAngle) || 1, Math.max(mainHeight, 0.01), reef.height);
    const stowed = 1 - mainHeight;
    this.reefBundle.visible = stowed > 0.03;
    const bundleRadius = 0.05 + 0.13 * Math.sqrt(stowed);
    this.reefBundle.scale.set(bundleRadius, 1, bundleRadius);

    // Genoa: rolling it away winds the clew in towards the forestay.
    const jibAngle = restingAngle(telemetry.jib.sheetAngle, telemetry.awa);
    const out = state.jibHoist;
    this.jibSail.visible = out > 0.01;
    this.jibSpin.rotation.y = rotationForClewAngle(this.forestayAxis, this.jibClew, jibAngle) + flap(telemetry.jib.luffing);
    this.jibSail.scale.set(Math.sign(jibAngle) || 1, 1, Math.max(out, 0.01));
    const rollRadius = 0.035 + 0.1 * Math.sqrt(1 - out);
    this.furledRoll.scale.set(rollRadius, 1, rollRadius);

    this.windArrow.rotation.y = -telemetry.awa;
  }
}

function wire(from: THREE.Vector3, to: THREE.Vector3, material: THREE.Material): THREE.Mesh {
  const length = from.distanceTo(to);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, length, 4), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return mesh;
}

/** A sail with no load hangs just to leeward. */
function restingAngle(sheetAngle: number, awa: number): number {
  return sheetAngle !== 0 ? sheetAngle : -Math.sign(awa) * 0.02;
}

const scratchQuaternion = new THREE.Quaternion();
const scratchVector = new THREE.Vector3();

/**
 * Rotation about the raked forestay that swings the clew to `targetAngle` off
 * the centreline (positive = starboard), found by bisection. The range is wide
 * enough to reach the genoa's full ease despite the rake.
 */
function rotationForClewAngle(axis: THREE.Vector3, clew: THREE.Vector3, targetAngle: number): number {
  const angleAt = (rotation: number) => {
    const p = scratchVector.copy(clew).applyQuaternion(scratchQuaternion.setFromAxisAngle(axis, rotation));
    return Math.atan2(p.x, p.z);
  };
  let lo = -2;
  let hi = 2;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (angleAt(mid) < targetAngle) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** A cambered triangular sail; the camber bulges towards local +x. */
function sailGeometry(tack: THREE.Vector3, head: THREE.Vector3, clew: THREE.Vector3, camber: number): THREE.BufferGeometry {
  const rows = 10;
  const cols = 8;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const luff = tack.clone().lerp(head, v);
    const leech = clew.clone().lerp(head, v);
    const chord = luff.distanceTo(leech);
    for (let j = 0; j <= cols; j++) {
      const u = j / cols;
      const p = luff.clone().lerp(leech, u);
      p.x += camber * chord * 4 * u * (1 - u) * (1 - 0.5 * u);
      positions.push(p.x, p.y, p.z);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = i * (cols + 1) + j;
      const b = a + cols + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
