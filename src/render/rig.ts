import * as THREE from 'three';
import { reefedSize, type BoatState, type Telemetry } from '../physics/boat';
import type { BoatSpec, LedSheets, StaysailGeometry } from '../physics/boatSpec';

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
  private readonly jibClewMarker = new THREE.Object3D();
  private readonly jibSheets?: LedSheetModel;
  private readonly windArrow = new THREE.Group();
  private readonly staysail?: StaysailModel;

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
    this.jibClewMarker.position.copy(this.jibClew).applyQuaternion(toFrame);
    this.jibSpin.add(this.jibClewMarker);
    if (rig.jibSheeting) this.jibSheets = new LedSheetModel(this.group, rig.jibSheeting, materials.spar);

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

    // Twin backstays from the masthead to the sterns.
    if (rig.backstay) {
      const top = new THREE.Vector3(0, mastTop - 0.05, mastZ);
      for (const side of [-1, 1]) {
        this.group.add(wire(top, new THREE.Vector3(side * rig.backstay.across, rig.backstay.height, -rig.backstay.x), materials.spar));
      }
    }

    if (rig.staysail) {
      this.staysail = new StaysailModel(rig.staysail, mastZ, materials);
      this.group.add(this.staysail.group);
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
    if (this.jibSheets) {
      const local = this.jibClewMarker.position.clone();
      local.x *= Math.sign(jibAngle) || 1;
      local.z *= Math.max(out, 0.01);
      this.jibSpin.updateWorldMatrix(true, false);
      this.jibSheets.update(this.group.worldToLocal(this.jibSpin.localToWorld(local)), this.jibSail.visible);
    }
    const rollRadius = 0.035 + 0.1 * Math.sqrt(1 - out);
    this.furledRoll.scale.set(rollRadius, 1, rollRadius);

    if (this.staysail) {
      const angle = restingAngle(telemetry.staysail.sheetAngle, telemetry.awa);
      this.staysail.update(state.staysailHoist, angle + flap(telemetry.staysail.luffing));
    }

    this.windArrow.rotation.y = -telemetry.awa;
  }
}

/**
 * Inner forestay with a staysail. A hank-on one is lowered down the stay into a
 * heap on the foredeck; a furling one rolls up round the stay. Its sheets are drawn from the clew to the
 * self-tacking block, or through a fairlead each side and back to the cockpit.
 */
class StaysailModel {
  readonly group = new THREE.Group();
  private readonly spin = new THREE.Group();
  private readonly sail: THREE.Mesh;
  private readonly bundle: THREE.Mesh;
  private readonly axis: THREE.Vector3;
  private readonly clew: THREE.Vector3;
  private readonly clewMarker = new THREE.Object3D();
  private readonly block?: THREE.Mesh;
  private readonly blockSheet?: THREE.Line;
  private readonly ledSheets?: LedSheetModel;

  constructor(
    private readonly geometry: StaysailGeometry,
    mastZ: number,
    materials: { spar: THREE.Material; sailcloth: THREE.Material; cover: THREE.Material },
  ) {
    const { tack: t, headHeight, clewHeight, foot, sheeting } = geometry;
    const tack = new THREE.Vector3(0, t.height, -t.x);
    const head = new THREE.Vector3(0, headHeight, mastZ).sub(tack); // relative to the tack
    this.clew = new THREE.Vector3(0, clewHeight - t.height, foot);
    this.axis = head.clone().normalize();
    const rake = Math.atan2(head.z, head.y);

    const frame = new THREE.Group();
    frame.position.copy(tack);
    frame.rotation.x = rake;
    frame.add(this.spin);
    this.group.add(frame);

    const toFrame = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -rake);
    this.sail = new THREE.Mesh(
      sailGeometry(new THREE.Vector3(), head.clone().applyQuaternion(toFrame), this.clew.clone().applyQuaternion(toFrame), 0.1),
      materials.sailcloth,
    );
    this.sail.castShadow = true;
    this.spin.add(this.sail);
    this.clewMarker.position.copy(this.clew).applyQuaternion(toFrame);
    this.spin.add(this.clewMarker);

    // Inner forestay, with a short pendant down to the deck.
    const stayLength = head.length();
    const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, stayLength, 4), materials.spar);
    stay.position.y = stayLength / 2;
    frame.add(stay);
    if (t.pendant > 0) this.group.add(wire(new THREE.Vector3(0, t.height - t.pendant, -t.x), tack, materials.spar));

    if (geometry.furling) {
      // Rolled up round the stay.
      this.bundle = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, stayLength * 0.96, 10), materials.cover);
      this.bundle.position.y = stayLength / 2;
      frame.add(this.bundle);
    } else {
      // Lowered: a heap of sail on deck at the foot of the stay.
      this.bundle = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), materials.cover);
      this.bundle.position.set(0, t.height - t.pendant, -t.x + 0.3);
      this.group.add(this.bundle);
    }

    if (sheeting.selfTacking) {
      const { block } = sheeting;
      const track = new THREE.Mesh(new THREE.BoxGeometry(block.trackHalfWidth * 2, 0.03, 0.05), materials.spar);
      track.position.set(0, block.height, -block.x);
      this.group.add(track);
      this.block = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), materials.spar);
      this.block.position.set(0, block.height + 0.04, -block.x);
      this.group.add(this.block);
      this.blockSheet = ropeLine(3);
      this.group.add(this.blockSheet);
    } else {
      this.ledSheets = new LedSheetModel(this.group, sheeting, materials.spar);
    }
  }

  update(hoist: number, clewAngle: number): void {
    const up = Math.max(hoist, 0.01);
    this.sail.visible = hoist > 0.02;
    this.spin.rotation.y = rotationForClewAngle(this.axis, this.clew, clewAngle);
    const furling = this.geometry.furling === true;
    // Hoisting slides the head up the stay; unrolling draws the clew out from it.
    this.sail.scale.set(Math.sign(clewAngle) || 1, furling ? 1 : up, furling ? up : 1);
    const stowed = Math.sqrt(1 - hoist);
    if (furling) {
      const radius = 0.03 + 0.07 * stowed;
      this.bundle.scale.set(radius, 1, radius);
    } else {
      this.bundle.visible = hoist < 0.97;
      this.bundle.scale.set(0.25 * stowed + 0.01, 0.1 * stowed + 0.01, 0.35 * stowed + 0.01);
    }

    // The clew in the rig's frame, following the spin and the hoist.
    this.spin.updateWorldMatrix(true, false);
    const local = this.clewMarker.position.clone();
    local.x *= Math.sign(clewAngle) || 1;
    if (furling) local.z *= up;
    else local.y *= up;
    const clew = this.group.worldToLocal(this.spin.localToWorld(local));

    const { sheeting } = this.geometry;
    if (sheeting.selfTacking) {
      const block = this.block!.position;
      block.x = THREE.MathUtils.clamp(clew.x, -sheeting.block.trackHalfWidth, sheeting.block.trackHalfWidth);
      setLine(this.blockSheet!, [clew, block]);
      this.blockSheet!.visible = this.sail.visible;
    } else {
      this.ledSheets!.update(clew, this.sail.visible);
    }
  }
}

/**
 * A sheet each side from the clew through a fairlead and back to a winch, with
 * the fairleads and winches themselves.
 */
class LedSheetModel {
  private readonly lines = [ropeLine(3), ropeLine(3)];
  private readonly leads: THREE.Vector3[][];

  constructor(group: THREE.Group, sheets: LedSheets, metal: THREE.Material) {
    const { fairlead, winch } = sheets;
    this.leads = [-1, 1].map((side) => [
      new THREE.Vector3(side * fairlead.across, fairlead.height, -fairlead.x),
      new THREE.Vector3(side * winch.across, winch.height + 0.1, -winch.x),
    ]);
    for (const [lead, drumTop] of this.leads) {
      const block = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), metal);
      block.position.copy(lead!);
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.14, 10), metal);
      drum.position.copy(drumTop!).setY(winch.height + 0.07);
      group.add(block, drum);
    }
    group.add(...this.lines);
  }

  /**
   * Only the working sheet, on the side the clew is on, is drawn; the lazy one
   * would cut across the boat. With the sail down neither is.
   */
  update(clew: THREE.Vector3, sailSet = true): void {
    const working = clew.x < 0 ? 0 : 1;
    this.lines.forEach((line, i) => {
      line.visible = sailSet && i === working;
      if (line.visible) setLine(line, [clew, ...this.leads[i]!]);
    });
  }
}

const ROPE = new THREE.LineBasicMaterial({ color: 0x1d2a44 });

function ropeLine(points: number): THREE.Line {
  const line = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(Array.from({ length: points }, () => new THREE.Vector3())),
    ROPE,
  );
  line.frustumCulled = false;
  return line;
}

function setLine(line: THREE.Line, points: THREE.Vector3[]): void {
  const position = line.geometry.getAttribute('position') as THREE.BufferAttribute;
  points.forEach((p, i) => position.setXYZ(i, p.x, p.y, p.z));
  for (let i = points.length; i < position.count; i++) position.setXYZ(i, points.at(-1)!.x, points.at(-1)!.y, points.at(-1)!.z);
  position.needsUpdate = true;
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
