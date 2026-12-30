import * as THREE from 'three';
import type { SeaState } from '../world/seaState';
import type { BoatAppearance } from '../boats/appearance';
import type { BoatState, Telemetry } from '../physics/boat';
import type { BoatSpec } from '../physics/boatSpec';
import {
  coachroofGeometry,
  hullColourTexture,
  hullDeckGeometry,
  hullGeometry,
  keelGeometry,
  nacelleGeometry,
  sheerPoint,
} from './hullGeometry';
import { RigModel } from './rig';

/**
 * Catamaran model built from the boat spec and its appearance data.
 *
 * Scene axes: x = east, y = up, z = south. In the boat's local frame forward
 * is −z and starboard is +x, so a position x metres forward of the CG maps to
 * local z = −x.
 */
export class BoatModel {
  readonly root = new THREE.Group();
  private readonly hullGroup = new THREE.Group();
  private readonly rudders: THREE.Object3D[] = [];
  private tieBar!: THREE.Mesh;
  private tieBarZ = 0;
  private wheel!: THREE.Group;
  /** Where a person standing at the helm has their eyes, for the cockpit view. */
  readonly eye = new THREE.Object3D();
  /** Fore-and-aft distance from the middle to where the hulls ride on the water, and half the hull spacing, m. */
  private readonly hullReach: number;
  private readonly halfSpacing: number;
  /** The cloth covers and their windows, which come off for the cockpit view. */
  private readonly covers: THREE.Object3D[] = [];
  private screenGlass!: THREE.MeshStandardMaterial;
  private readonly rig: RigModel;

  constructor(spec: BoatSpec, look: BoatAppearance) {
    this.root.add(this.hullGroup);
    const { colours } = look;
    const halfSpacing = spec.hull.spacing / 2;
    this.halfSpacing = halfSpacing;
    this.hullReach = spec.loa * 0.38;
    const deckHeight = spec.rig.deckHeight;

    const hullSkin = new THREE.MeshStandardMaterial({
      map: hullColourTexture(colours),
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    const gelcoat = new THREE.MeshStandardMaterial({ color: colours.topsides, roughness: 0.45, side: THREE.DoubleSide });
    const deck = new THREE.MeshStandardMaterial({ color: colours.deck, roughness: 0.8, side: THREE.DoubleSide });
    const antifoul = new THREE.MeshStandardMaterial({ color: colours.antifouling, roughness: 0.85 });
    const glass = new THREE.MeshStandardMaterial({
      color: colours.windowBand,
      roughness: 0.15,
      metalness: 0.4,
      side: THREE.DoubleSide,
    });
    const canvas = new THREE.MeshStandardMaterial({ color: colours.canvas, roughness: 0.9, side: THREE.DoubleSide });
    const enclosureCloth = new THREE.MeshStandardMaterial({ color: colours.enclosure, roughness: 0.9, side: THREE.DoubleSide });
    const steel = new THREE.MeshStandardMaterial({ color: 0xd5d9dd, roughness: 0.25, metalness: 0.8 });
    const teak = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.7 });
    const spar = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.3, metalness: 0.7 });
    const sailcloth = new THREE.MeshStandardMaterial({ color: 0xfbfaf5, roughness: 0.85, side: THREE.DoubleSide });

    const add = (mesh: THREE.Mesh, shadow = true) => {
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.hullGroup.add(mesh);
      return mesh;
    };

    // Hulls, side decks, keels, skegs and rudders.
    const hullGeo = hullGeometry(look.hull, spec.loa);
    const deckGeo = hullDeckGeometry(look.hull, spec.loa);
    const keelGeo = keelGeometry(look.keel, look.hull.maxDepth);
    for (const side of [-1, 1]) {
      const x = side * halfSpacing;
      add(new THREE.Mesh(hullGeo, hullSkin)).position.x = x;
      // The hull below casts the shadow; a deck skin casting its own stripes itself with acne.
      add(new THREE.Mesh(deckGeo, deck), false).position.x = x;
      add(new THREE.Mesh(keelGeo, antifoul)).position.x = x;

      const rudderX = spec.rudder.centreOfPressure.x;
      const skeg = add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.45, 0.7), antifoul));
      skeg.position.set(x, -0.42, -(rudderX + 0.55));

      const rudderPivot = new THREE.Group();
      const pivotY = -0.25;
      const pivotX = rudderX + 0.15;
      rudderPivot.position.set(x, pivotY, -pivotX);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.42), antifoul);
      blade.position.set(0, -0.3, 0.2);
      rudderPivot.add(blade);
      // Stock up through the aft deck to a tiller pointing forward; all turn with the blade.
      const tillerY = sheerAt(look.hull, spec.loa, pivotX) + TILLER_HEIGHT - pivotY;
      const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, tillerY, 10), steel);
      stock.position.y = tillerY / 2;
      const tiller = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, TILLER_LENGTH), teak);
      tiller.position.set(0, tillerY, -TILLER_LENGTH / 2);
      tiller.castShadow = true;
      rudderPivot.add(stock, tiller);
      this.hullGroup.add(rudderPivot);
      this.rudders.push(rudderPivot);
      this.tieBarZ = -pivotX;
    }

    // Tie bar joining the two tiller ends, so the rudders turn together.
    const tieBarY = sheerAt(look.hull, spec.loa, spec.rudder.centreOfPressure.x + 0.15) + TILLER_HEIGHT;
    // Dark so it stands out against the deck.
    const tieBarPaint = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.4, metalness: 0.5 });
    this.tieBar = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, spec.hull.spacing, 10), tieBarPaint));
    this.tieBar.rotation.z = Math.PI / 2;
    this.tieBar.position.set(0, tieBarY, this.tieBarZ - TILLER_LENGTH);

    // Bridgedeck between the hulls, with the nacelle underneath.
    const bd = look.bridgedeck;
    const bridgedeck = add(
      new THREE.Mesh(
        new THREE.BoxGeometry(spec.hull.spacing, deckHeight - bd.undersideHeight, bd.frontX - bd.backX),
        gelcoat,
      ),
    );
    bridgedeck.position.set(0, (deckHeight + bd.undersideHeight) / 2, -(bd.frontX + bd.backX) / 2);
    const foredeck = add(new THREE.Mesh(new THREE.PlaneGeometry(spec.hull.spacing, bd.frontX - bd.backX), deck), false);
    foredeck.rotation.x = -Math.PI / 2;
    foredeck.position.set(0, deckHeight + 0.006, -(bd.frontX + bd.backX) / 2);
    add(new THREE.Mesh(nacelleGeometry(look.nacelle, bd.undersideHeight + 0.02), gelcoat));

    // Flush foredeck hatches.
    for (const [hx, hz] of [
      [-0.55, 3.4],
      [0.55, 3.4],
      [0, 2.9],
    ] as const) {
      const hatch = add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, 0.6), glass), false);
      hatch.position.set(hx, deckHeight + 0.02, -hz);
    }

    // Coachroof with its dark window band.
    const c = look.coachroof;
    add(new THREE.Mesh(coachroofGeometry(c, deckHeight), gelcoat));
    const bandBottom = deckHeight + 0.42;
    const bandTop = c.roofHeight - 0.2;
    const slopeX = (y: number) => c.frontX + ((c.windscreenTopX - c.frontX) * (y - deckHeight)) / (c.roofHeight - deckHeight);
    const band = new THREE.Shape();
    band.moveTo(c.backX + 0.2, bandBottom);
    band.lineTo(slopeX(bandBottom) - 0.15, bandBottom);
    band.lineTo(slopeX(bandTop) - 0.15, bandTop);
    band.lineTo(c.backX + 0.2, bandTop);
    const bandGeo = new THREE.ShapeGeometry(band);
    bandGeo.rotateY(Math.PI / 2);
    for (const side of [-1, 1]) {
      const sideBand = add(new THREE.Mesh(bandGeo, glass), false);
      sideBand.position.x = side * (c.halfWidth + 0.065);
    }
    const screenAt = (f: number, across: number) => {
      const y = deckHeight + f * (c.roofHeight - deckHeight);
      return new THREE.Vector3(across, y, -(slopeX(y) + 0.07));
    };
    const w = c.halfWidth - 0.15;
    add(
      new THREE.Mesh(quad(screenAt(0.4, -w), screenAt(0.4, w), screenAt(0.85, w), screenAt(0.85, -w)), glass),
      false,
    );

    // Cockpit sole between the hulls, aft of the coachroof.
    const cockpitLength = bd.backX - look.cockpit.backX;
    const soleDepth = look.cockpit.soleHeight - bd.undersideHeight;
    const sole = add(new THREE.Mesh(new THREE.BoxGeometry(spec.hull.spacing, soleDepth, cockpitLength), deck));
    sole.position.set(0, bd.undersideHeight + soleDepth / 2, -(bd.backX + look.cockpit.backX) / 2);

    // Wheel with spokes, so it can be seen turning.
    this.wheel = new THREE.Group();
    this.wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 8, 24), steel));
    for (let k = 0; k < 3; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.025, 0.02), steel);
      spoke.rotation.z = (k * Math.PI) / 3;
      this.wheel.add(spoke);
    }
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), teak);
    knob.position.y = 0.34;
    this.wheel.add(knob);
    this.wheel.position.set(halfSpacing - 0.8, deckHeight + 0.45, -(c.backX - 0.6));
    this.hullGroup.add(this.wheel);
    // Standing behind the wheel, eyes just under the hard top, looking forward.
    this.eye.position.set(halfSpacing - 0.8, look.cockpit.soleHeight + 1.45, -(c.backX - 0.6) + 0.85);
    this.hullGroup.add(this.eye);

    // Cockpit enclosure: a windscreen rising from the back of the coachroof to a flat hard top
    // just under the boom, running back to the end of the cockpit, with cloth sides and back.
    const e = look.cockpitEnclosure;
    const aft = e.backX;
    const roofThickness = 0.07;
    // Flat hard top drawn in plan (across, fore-and-aft), with a window over the boom
    // so the mainsail can be watched from the helm.
    const hardTopShape = new THREE.Shape();
    hardTopShape.moveTo(-e.halfWidth, aft);
    hardTopShape.lineTo(e.halfWidth, aft);
    hardTopShape.lineTo(e.halfWidth, e.windscreenTopX);
    hardTopShape.lineTo(-e.halfWidth, e.windscreenTopX);
    const roofWindow = {
      halfWidth: ROOF_WINDOW_HALF_WIDTH,
      frontX: e.windscreenTopX - 0.2,
      backX: aft + 0.35,
    };
    const hole = new THREE.Path();
    hole.moveTo(-roofWindow.halfWidth, roofWindow.backX);
    hole.lineTo(-roofWindow.halfWidth, roofWindow.frontX);
    hole.lineTo(roofWindow.halfWidth, roofWindow.frontX);
    hole.lineTo(roofWindow.halfWidth, roofWindow.backX);
    hardTopShape.holes.push(hole);
    const hardTopGeo = new THREE.ExtrudeGeometry(hardTopShape, { depth: roofThickness, bevelEnabled: false });
    // Plan (across, forward, up) to the boat frame (x starboard, z aft, y up).
    hardTopGeo.rotateX(-Math.PI / 2);
    hardTopGeo.translate(0, e.roofHeight - roofThickness, 0);
    add(new THREE.Mesh(hardTopGeo, gelcoat));
    // Smoked clear panel: tinted from outside, the sail shows through it from below.
    const roofGlass = new THREE.MeshStandardMaterial({
      color: colours.clearPanel,
      roughness: 0.1,
      metalness: 0.2,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const roofPane = add(
      new THREE.Mesh(
        new THREE.PlaneGeometry(2 * roofWindow.halfWidth, roofWindow.frontX - roofWindow.backX),
        roofGlass,
      ),
      false,
    );
    roofPane.rotation.x = -Math.PI / 2;
    roofPane.position.set(0, e.roofHeight - roofThickness / 2, -(roofWindow.frontX + roofWindow.backX) / 2);

    const cockpitScreenAt = (f: number, across: number) => {
      const x = c.backX + f * (e.windscreenTopX - c.backX);
      const y = c.roofHeight + f * (e.roofHeight - c.roofHeight);
      return new THREE.Vector3(across, y + 0.02, -(x + 0.02));
    };
    const sw = e.halfWidth - 0.12;
    // Gelcoat frame round the glass: bottom and top rails and the corner posts.
    const frameAt = (f: number, across: number) => {
      const p = cockpitScreenAt(f, across);
      p.z -= 0.01;
      return p;
    };
    for (const [from, to, inner, outer] of [
      [0, 0.12, -e.halfWidth, e.halfWidth],
      [0.9, 1, -e.halfWidth, e.halfWidth],
      [0.12, 0.9, -e.halfWidth, -sw],
      [0.12, 0.9, sw, e.halfWidth],
    ] as const) {
      add(new THREE.Mesh(quad(frameAt(from, inner), frameAt(from, outer), frameAt(to, outer), frameAt(to, inner)), gelcoat));
    }
    // Tinted glass that looks dark from outside; see-through from the helm.
    this.screenGlass = glass.clone();
    this.screenGlass.transparent = true;
    add(
      new THREE.Mesh(
        quad(cockpitScreenAt(0.12, -sw), cockpitScreenAt(0.12, sw), cockpitScreenAt(0.9, sw), cockpitScreenAt(0.9, -sw)),
        this.screenGlass,
      ),
      false,
    );

    const clear = new THREE.MeshStandardMaterial({
      color: colours.clearPanel,
      roughness: 0.1,
      metalness: 0.2,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const under = e.roofHeight - roofThickness;
    const sideShape = new THREE.Shape();
    sideShape.moveTo(c.backX, deckHeight);
    sideShape.lineTo(c.backX, c.roofHeight);
    sideShape.lineTo(e.windscreenTopX, under);
    sideShape.lineTo(aft, under);
    sideShape.lineTo(aft, deckHeight);
    const sideGeo = new THREE.ShapeGeometry(sideShape);
    sideGeo.rotateY(Math.PI / 2);
    const windowShape = new THREE.Shape();
    windowShape.moveTo(e.windscreenTopX - 0.3, deckHeight + 0.55);
    windowShape.lineTo(aft + 0.3, deckHeight + 0.55);
    windowShape.lineTo(aft + 0.3, under - 0.18);
    windowShape.lineTo(e.windscreenTopX - 0.3, under - 0.18);
    const windowGeo = new THREE.ShapeGeometry(windowShape);
    windowGeo.rotateY(Math.PI / 2);
    for (const side of [-1, 1]) {
      const cloth = add(new THREE.Mesh(sideGeo, enclosureCloth), false);
      cloth.position.x = side * (e.halfWidth - 0.01);
      const window = add(new THREE.Mesh(windowGeo, clear), false);
      window.position.x = side * (e.halfWidth + 0.005);
      this.covers.push(cloth, window);
    }
    const backHeight = under - deckHeight;
    const backPanel = add(new THREE.Mesh(new THREE.PlaneGeometry(2 * e.halfWidth, backHeight), enclosureCloth), false);
    backPanel.position.set(0, deckHeight + backHeight / 2, -aft);
    const backWindow = add(
      new THREE.Mesh(new THREE.PlaneGeometry(2 * e.halfWidth - 0.7, backHeight - 0.75), clear),
      false,
    );
    backWindow.position.set(0, deckHeight + 0.55 + (backHeight - 0.75) / 2, -aft + 0.01);
    this.covers.push(backPanel, backWindow);

    // Guardrails, stanchions and bow pulpits.
    const railHeight = 0.6;
    for (const side of [-1, 1]) {
      const x = side * halfSpacing;
      const rail: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const s = 0.04 + (0.88 * i) / 14;
        const p = sheerPoint(look.hull, spec.loa, s, side);
        p.x = x + p.x * 0.92;
        const stanchionBase = p.clone();
        p.y += railHeight;
        rail.push(p);
        if (i % 2 === 0) this.hullGroup.add(tube(stanchionBase, p, 0.018, steel));
      }
      // Pulpit around the bow, back along the inner edge.
      const bowTip = sheerPoint(look.hull, spec.loa, 0.99, side);
      bowTip.x = x;
      bowTip.y += railHeight;
      const inner = sheerPoint(look.hull, spec.loa, 0.88, -side);
      inner.x = x + inner.x * 0.92;
      inner.y += railHeight;
      rail.push(bowTip, inner);
      for (let i = 0; i < rail.length - 1; i++) {
        this.hullGroup.add(tube(rail[i]!, rail[i + 1]!, 0.014, steel));
        // Lower guardwire, halfway up.
        const lowA = rail[i]!.clone();
        const lowB = rail[i + 1]!.clone();
        lowA.y -= railHeight / 2;
        lowB.y -= railHeight / 2;
        this.hullGroup.add(tube(lowA, lowB, 0.006, steel));
      }
      const pulpitLegFront = bowTip.clone();
      pulpitLegFront.y -= railHeight;
      this.hullGroup.add(tube(pulpitLegFront, bowTip, 0.018, steel));
    }

    this.rig = new RigModel(spec, { spar, sailcloth, cover: canvas });
    this.hullGroup.add(this.rig.group);
  }

  /** Take the covers off and clear the windscreen for the view from the helm, or put them back. */
  setCockpitView(on: boolean): void {
    for (const cover of this.covers) cover.visible = !on;
    this.screenGlass.opacity = on ? 0.18 : 1;
    this.screenGlass.depthWrite = !on;
    this.screenGlass.needsUpdate = true;
  }

  update(state: BoatState, telemetry: Telemetry, time: number, sea: SeaState): void {
    const x = state.east;
    const z = -state.north;
    const sinH = Math.sin(state.heading);
    const cosH = Math.cos(state.heading);

    // The water under the bow and stern of each hull: the boat rides on the
    // average, so waves much shorter than the boat barely move it.
    const reach = this.hullReach;
    const halfSpacing = this.halfSpacing;
    const at = (forward: number, starboard: number) =>
      sea.sample(x + forward * sinH + starboard * cosH, z - forward * cosH + starboard * sinH).height;
    const portBow = at(reach, -halfSpacing);
    const portStern = at(-reach, -halfSpacing);
    const starboardBow = at(reach, halfSpacing);
    const starboardStern = at(-reach, halfSpacing);
    const heave = (portBow + portStern + starboardBow + starboardStern) / 4;
    const pitch = Math.atan((portBow + starboardBow - portStern - starboardStern) / (4 * reach));
    const roll = Math.atan((starboardBow + starboardStern - portBow - portStern) / (4 * halfSpacing));

    this.root.position.set(x, heave, z);
    this.root.rotation.set(0, -state.heading, 0);
    // Bow up is a positive rotation about x; starboard side up rolls the boat to port.
    this.hullGroup.rotation.set(pitch, 0, -state.heel + roll);

    this.rig.update(state, telemetry, time);
    for (const rudder of this.rudders) rudder.rotation.y = telemetry.rudder;
    // A positive (starboard) rudder swings the tillers to port.
    this.tieBar.position.x = -Math.sin(telemetry.rudder) * TILLER_LENGTH;
    this.tieBar.position.z = this.tieBarZ - Math.cos(telemetry.rudder) * TILLER_LENGTH;
    // Turning the wheel to starboard (clockwise, seen from aft) turns the boat to starboard.
    this.wheel.rotation.z = -telemetry.rudder * WHEEL_TURNS_PER_RADIAN;
  }
}

/** Half the width of the clear panel in the hard top: from over the boom out above the helm, m. */
const ROOF_WINDOW_HALF_WIDTH = 1.3;

/** Short enough that the tie bar crosses the open aft deck, behind the enclosure. */
const TILLER_LENGTH = 0.55;
/** Tiller height above the side deck, m. */
const TILLER_HEIGHT = 0.12;
/** About 1½ turns of the wheel from centre to full rudder (25°). */
const WHEEL_TURNS_PER_RADIAN = (1.5 * 2 * Math.PI) / (25 * (Math.PI / 180));

/** Height of the sheer (side deck) at a fore-and-aft position x, as in hullGeometry. */
function sheerAt(hull: BoatAppearance['hull'], loa: number, x: number): number {
  const s = THREE.MathUtils.clamp((x + loa / 2) / loa, 0, 1);
  return hull.sheerHeight.stern + (hull.sheerHeight.bow - hull.sheerHeight.stern) * s * s;
}

function quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry().setFromPoints([a, b, c, a, c, d]);
  geometry.computeVertexNormals();
  return geometry;
}

function tube(from: THREE.Vector3, to: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const length = from.distanceTo(to);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 6), material);
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  return mesh;
}
