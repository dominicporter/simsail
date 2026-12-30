import * as THREE from 'three';
import type { SeaState } from '../world/seaState';
import type { BoatAppearance, HullName } from '../boats/appearance';
import type { BoatState, Telemetry } from '../physics/boat';
import type { BoatSpec } from '../physics/boatSpec';
import {
  coachroofGeometry,
  sheerFraction,
  hullColourTexture,
  hullDeckGeometry,
  hullGeometry,
  keelGeometry,
  nacelleGeometry,
  sheerPoint,
  sheerStripeGeometry,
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

  /** The hull and rig as they heel, pitch and heave: attach anything fixed to the boat here. */
  get body(): THREE.Object3D {
    return this.hullGroup;
  }
  private readonly rudders: THREE.Object3D[] = [];
  private tieBar!: THREE.Mesh;
  private tieBarZ = 0;
  private wheel!: THREE.Group;
  /** Where a person standing at the helm has their eyes, for the cockpit view. */
  readonly eye = new THREE.Object3D();
  /** Fore-and-aft distance from the middle to where the hulls ride on the water, and half the hull spacing, m. */
  private readonly hullReach: number;
  private readonly halfSpacing: number;
  /** The cloth covers, sprayhood and their windows, which come off for the cockpit view. */
  private readonly covers: THREE.Object3D[] = [];
  private screenGlass: THREE.MeshStandardMaterial | null = null;
  private readonly tillerLength: number;
  private readonly rig: RigModel;

  constructor(spec: BoatSpec, look: BoatAppearance) {
    this.root.add(this.hullGroup);
    const { colours } = look;
    const halfSpacing = spec.hull.spacing / 2;
    this.halfSpacing = halfSpacing;
    this.hullReach = spec.loa * 0.38;
    this.tillerLength = look.rudders.tillerLength;
    const deckHeight = look.deckHeight;

    const hullSkin = new THREE.MeshStandardMaterial({
      map: hullColourTexture(colours),
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    const topsides = new THREE.MeshStandardMaterial({ color: colours.topsides, roughness: 0.45, side: THREE.DoubleSide });
    const gelcoat = new THREE.MeshStandardMaterial({
      color: colours.superstructure ?? colours.topsides,
      roughness: 0.45,
      side: THREE.DoubleSide,
    });
    const deck = new THREE.MeshStandardMaterial({ color: colours.deck, roughness: 0.8, side: THREE.DoubleSide });
    const antifoul = new THREE.MeshStandardMaterial({ color: colours.antifouling, roughness: 0.85 });
    const glass = new THREE.MeshStandardMaterial({
      color: colours.windowBand,
      roughness: 0.15,
      metalness: 0.4,
      side: THREE.DoubleSide,
    });
    const canvas = new THREE.MeshStandardMaterial({ color: colours.canvas, roughness: 0.9, side: THREE.DoubleSide });
    const steel = new THREE.MeshStandardMaterial({ color: 0xd5d9dd, roughness: 0.25, metalness: 0.8 });
    const teak = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.7 });
    const spar = new THREE.MeshStandardMaterial({ color: 0xc8ccd0, roughness: 0.3, metalness: 0.7 });
    const sailcloth = new THREE.MeshStandardMaterial({ color: 0xfbfaf5, roughness: 0.85, side: THREE.DoubleSide });
    const clear = new THREE.MeshStandardMaterial({
      color: colours.clearPanel,
      roughness: 0.1,
      metalness: 0.2,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const add = (mesh: THREE.Mesh, shadow = true) => {
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      this.hullGroup.add(mesh);
      return mesh;
    };
    const sheer = (x: number) => sheerAt(look.hull, spec.loa, x);

    // Hulls, side decks, paint stripes and keels.
    const hullGeo = hullGeometry(look.hull, spec.loa);
    const deckGeo = hullDeckGeometry(look.hull, spec.loa);
    const keelGeo = keelGeometry(look.keel, look.hull.maxDepth);
    const stripes = (look.sheerStripes ?? []).map((stripe) => ({
      geometry: sheerStripeGeometry(look.hull, spec.loa, stripe),
      material: new THREE.MeshStandardMaterial({
        color: stripe.colour,
        roughness: 0.45,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    }));
    const name = look.hullName;
    const nameMaterial = name
      ? new THREE.MeshStandardMaterial({
          map: nameTexture(name, (name.to - name.from) * spec.loa),
          transparent: true,
          roughness: 0.45,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
      : null;
    for (const side of [-1, 1]) {
      const x = side * halfSpacing;
      if (name && nameMaterial) {
        // On the outside of each hull only.
        add(new THREE.Mesh(sheerStripeGeometry(look.hull, spec.loa, name, [side]), nameMaterial), false).position.x = x;
      }
      add(new THREE.Mesh(hullGeo, hullSkin)).position.x = x;
      // The hull below casts the shadow; a deck skin casting its own stripes itself with acne.
      add(new THREE.Mesh(deckGeo, deck), false).position.x = x;
      add(new THREE.Mesh(keelGeo, antifoul)).position.x = x;
      for (const stripe of stripes) add(new THREE.Mesh(stripe.geometry, stripe.material), false).position.x = x;
    }

    // Rudders, each with a stock up to a tiller pointing forward; a tie bar joins the tillers.
    const transomRudders = look.rudders.mount === 'transom';
    const pivotX = transomRudders ? -spec.loa / 2 : spec.rudder.centreOfPressure.x + 0.15;
    const pivotY = transomRudders ? 0 : -0.25;
    const tillerY = sheer(pivotX) + TILLER_HEIGHT - pivotY;
    for (const side of [-1, 1]) {
      const x = side * halfSpacing;
      const rudderPivot = new THREE.Group();
      rudderPivot.position.set(x, pivotY, -pivotX);
      if (transomRudders) {
        // Hung on the transom: a deep blade from above the waterline to the boat's draft.
        const top = 0.3;
        const bottom = -(spec.draft - 0.05);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.04, top - bottom, 0.34), antifoul);
        blade.position.set(0, (top + bottom) / 2, 0.2);
        rudderPivot.add(blade);
      } else {
        const skeg = add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.45, 0.7), antifoul));
        skeg.position.set(x, -0.42, -(spec.rudder.centreOfPressure.x + 0.55));
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.42), antifoul);
        blade.position.set(0, -0.3, 0.2);
        rudderPivot.add(blade);
      }
      const stock = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, tillerY, 10), steel);
      stock.position.y = tillerY / 2;
      const tiller = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, this.tillerLength), teak);
      tiller.position.set(0, tillerY, -this.tillerLength / 2);
      tiller.castShadow = true;
      rudderPivot.add(stock, tiller);
      this.hullGroup.add(rudderPivot);
      this.rudders.push(rudderPivot);
    }
    this.tieBarZ = -pivotX;
    // Dark so it stands out against the deck.
    const tieBarPaint = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.4, metalness: 0.5 });
    this.tieBar = add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, spec.hull.spacing, 10), tieBarPaint));
    this.tieBar.rotation.z = Math.PI / 2;
    this.tieBar.position.set(0, pivotY + tillerY, this.tieBarZ - this.tillerLength);

    // Bridgedeck between the hulls, with the nacelle underneath.
    const bd = look.bridgedeck;
    const bridgedeck = add(
      new THREE.Mesh(
        new THREE.BoxGeometry(spec.hull.spacing, deckHeight - bd.undersideHeight, bd.frontX - bd.backX),
        topsides,
      ),
    );
    bridgedeck.position.set(0, (deckHeight + bd.undersideHeight) / 2, -(bd.frontX + bd.backX) / 2);
    const foredeck = add(new THREE.Mesh(new THREE.PlaneGeometry(spec.hull.spacing, bd.frontX - bd.backX), deck), false);
    foredeck.rotation.x = -Math.PI / 2;
    foredeck.position.set(0, deckHeight + 0.006, -(bd.frontX + bd.backX) / 2);
    if (look.nacelle) add(new THREE.Mesh(nacelleGeometry(look.nacelle, bd.undersideHeight + 0.02), topsides));
    for (const [hx, across] of look.foredeckHatches ?? []) {
      const hatch = add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.03, 0.6), glass), false);
      hatch.position.set(across, deckHeight + 0.02, -hx);
    }

    // Thin foredeck between the bows with trampoline panels set into it.
    if (look.foredeck) {
      const f = look.foredeck;
      const thickness = 0.06;
      const plan = new THREE.Shape();
      plan.moveTo(-halfSpacing, bd.frontX);
      plan.lineTo(halfSpacing, bd.frontX);
      plan.lineTo(halfSpacing, f.frontX);
      plan.lineTo(-halfSpacing, f.frontX);
      for (const t of f.trampolines) {
        const hole = new THREE.Path();
        hole.moveTo(t.across - t.halfWidth, t.backX);
        hole.lineTo(t.across - t.halfWidth, t.frontX);
        hole.lineTo(t.across + t.halfWidth, t.frontX);
        hole.lineTo(t.across + t.halfWidth, t.backX);
        plan.holes.push(hole);
      }
      const slab = new THREE.ExtrudeGeometry(plan, { depth: thickness, bevelEnabled: false });
      // Plan (across, forward, up) to the boat frame (x starboard, z aft, y up).
      slab.rotateX(-Math.PI / 2);
      slab.translate(0, deckHeight - thickness, 0);
      add(new THREE.Mesh(slab, deck));
      const netting = new THREE.MeshStandardMaterial({
        color: colours.trampoline ?? 0x2f4f3a,
        roughness: 0.9,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      for (const t of f.trampolines) {
        const net = add(new THREE.Mesh(new THREE.PlaneGeometry(2 * t.halfWidth, t.frontX - t.backX), netting), false);
        net.rotation.x = -Math.PI / 2;
        net.position.set(t.across, deckHeight - thickness / 2, -(t.frontX + t.backX) / 2);
      }
    }

    // Coachroof with its windows.
    const c = look.coachroof;
    const roofBase = Math.min(deckHeight, sheer(c.backX)) - 0.1;
    // Outer edge of the hull at deck level, x forward of the CG.
    const hullOuter = (x: number) =>
      halfSpacing + sheerPoint(look.hull, spec.loa, THREE.MathUtils.clamp((x + spec.loa / 2) / spec.loa, 0, 1), 1).x;
    // A full-width cabin's sides follow the hulls; otherwise they stand at halfWidth.
    const cabinSide = (x: number) => (c.lip === undefined ? c.halfWidth : Math.min(c.halfWidth, hullOuter(x) - c.lip));
    // Move every vertex out (or in) to the cabin side plus `offset`, keeping its side of the centreline.
    const toCabinSide = (geometry: THREE.BufferGeometry, offset: number, onlyBeyond = 0) => {
      const position = geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < position.count; i++) {
        const px = position.getX(i);
        const side = cabinSide(-position.getZ(i)) + offset;
        if (Math.abs(px) >= onlyBeyond) position.setX(i, Math.sign(px) * (onlyBeyond > 0 ? Math.min(Math.abs(px), side) : side));
      }
      geometry.computeVertexNormals();
      return geometry;
    };
    const roofGeometry = coachroofGeometry(c, roofBase);
    if (c.lip !== undefined) toCabinSide(roofGeometry, 0, 0.001);
    add(new THREE.Mesh(roofGeometry, gelcoat));
    const slopeX = (y: number) => c.frontX + ((c.windscreenTopX - c.frontX) * (y - deckHeight)) / (c.roofHeight - deckHeight);
    const sidePanel = (shape: THREE.Shape) => {
      const geometry = new THREE.ShapeGeometry(shape);
      geometry.rotateY(Math.PI / 2);
      return geometry;
    };
    const windowShapes: THREE.Shape[] = [];
    if (c.sideWindows) {
      for (const w of c.sideWindows) {
        const shape = new THREE.Shape();
        shape.moveTo(w.backX, w.bottom);
        shape.lineTo(w.frontX, w.bottom);
        shape.lineTo(w.frontX, w.top);
        shape.lineTo(w.backX, w.top);
        windowShapes.push(shape);
      }
    } else {
      // One long dark band.
      const bandBottom = deckHeight + 0.42;
      const bandTop = c.roofHeight - 0.2;
      const band = new THREE.Shape();
      band.moveTo(c.backX + 0.2, bandBottom);
      band.lineTo(slopeX(bandBottom) - 0.15, bandBottom);
      band.lineTo(slopeX(bandTop) - 0.15, bandTop);
      band.lineTo(c.backX + 0.2, bandTop);
      windowShapes.push(band);
    }
    for (const shape of windowShapes) {
      const geometry = sidePanel(shape);
      for (const side of [-1, 1]) {
        if (c.lip === undefined) add(new THREE.Mesh(geometry, glass), false).position.x = side * (c.halfWidth + 0.065);
        else add(new THREE.Mesh(toCabinSide(geometry.clone().translate(side, 0, 0), 0.008), glass), false);
      }
    }
    const screenAt = (f: number, across: number) => {
      const y = deckHeight + f * (c.roofHeight - deckHeight);
      return new THREE.Vector3(across, y, -(slopeX(y) + 0.07));
    };
    const w = cabinSide(c.frontX) - 0.15;
    add(
      new THREE.Mesh(quad(screenAt(0.4, -w), screenAt(0.4, w), screenAt(0.85, w), screenAt(0.85, -w)), glass),
      false,
    );
    // Cockpit coamings sloping down from the back of the roof to the deck.
    if (c.coamingFootX !== undefined) {
      const coaming = new THREE.Shape();
      coaming.moveTo(c.backX, roofBase);
      coaming.lineTo(c.backX, c.roofHeight);
      coaming.lineTo(c.coamingFootX, sheer(c.coamingFootX) + 0.05);
      coaming.lineTo(c.coamingFootX, roofBase);
      const geometry = sidePanel(coaming);
      for (const side of [-1, 1]) {
        if (c.lip === undefined) add(new THREE.Mesh(geometry, gelcoat)).position.x = side * (c.halfWidth + 0.03);
        else add(new THREE.Mesh(toCabinSide(geometry.clone().translate(side, 0, 0), 0.004), gelcoat));
      }
    }

    // Wooden rail round the cockpit, on posts.
    if (look.cockpitRail) {
      const r = look.cockpitRail;
      const length = r.fromX - r.backX;
      for (const side of [-1, 1]) {
        const rail = add(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, length), teak));
        rail.position.set(side * r.across, r.height, -(r.fromX + r.backX) / 2);
        const post = add(new THREE.Mesh(new THREE.BoxGeometry(0.06, r.height - sheer(r.backX), 0.06), teak));
        post.position.set(side * r.across, (r.height + sheer(r.backX)) / 2, -r.backX);
      }
      const back = add(new THREE.Mesh(new THREE.BoxGeometry(2 * r.across + 0.07, 0.09, 0.07), teak));
      back.position.set(0, r.height, -r.backX);
    }

    // Companionway: teak washboards in the back of the coachroof, and a sliding hatch above.
    if (look.companionway) {
      const cw = look.companionway;
      const doorHeight = c.roofHeight - 0.04 - deckHeight;
      const washboards = add(new THREE.Mesh(new THREE.BoxGeometry(2 * cw.halfWidth, doorHeight, 0.04), teak));
      washboards.position.set(cw.across, deckHeight + doorHeight / 2, -c.backX + 0.01);
      const hatch = add(new THREE.Mesh(new THREE.BoxGeometry(2 * cw.halfWidth + 0.1, 0.06, cw.hatchLength), gelcoat));
      hatch.position.set(cw.across, c.roofHeight + ROOF_BEVEL + 0.03, -(c.backX + cw.hatchLength / 2));
    }

    // Sprayhood over the companionway: tall at its open aft edge, curving down forward,
    // with cloth sides and a clear window in the front.
    if (look.sprayhood) {
      const h = look.sprayhood;
      const cloth = new THREE.MeshStandardMaterial({ color: colours.sprayhood ?? colours.canvas, roughness: 0.9, side: THREE.DoubleSide });
      const curve = new THREE.QuadraticBezierCurve(
        new THREE.Vector2(h.backX, c.roofHeight + h.height),
        new THREE.Vector2(h.frontX + 0.15, c.roofHeight + h.height),
        new THREE.Vector2(h.frontX, c.roofHeight),
      );
      const profile = curve.getPoints(12);
      const side = new THREE.Shape([new THREE.Vector2(h.backX, c.roofHeight), ...profile]);
      const sideGeo = sidePanel(side);
      for (const s of [-1, 1]) {
        const panel = add(new THREE.Mesh(sideGeo, cloth));
        panel.position.x = (h.across ?? 0) + s * h.halfWidth;
        this.covers.push(panel);
      }
      // The top: the aft part (the bow over the hatch) in cloth, the front in clear plastic.
      const ribbon = (from: number, to: number) => {
        const points = profile.slice(from, to + 1);
        const positions: number[] = [];
        const indices: number[] = [];
        points.forEach((p, i) => {
          const across = h.across ?? 0;
          positions.push(across - h.halfWidth, p.y, -p.x, across + h.halfWidth, p.y, -p.x);
          if (i > 0) indices.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i - 1, 2 * i + 1, 2 * i);
        });
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setIndex(indices);
        geometry.computeVertexNormals();
        return geometry;
      };
      // Folded down in the view from the helm, like Tahnee's covers.
      this.covers.push(add(new THREE.Mesh(ribbon(0, 5), cloth)), add(new THREE.Mesh(ribbon(5, 12), clear), false));
    }

    // Cockpit sole between the hulls, aft of the bridgedeck.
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
    const helm = look.helm;
    this.wheel.position.set(helm.across, helm.wheelHeight, -helm.x);
    this.hullGroup.add(this.wheel);
    // Standing behind the wheel, looking forward.
    this.eye.position.set(helm.across, helm.eyeHeight, -helm.eyeX);
    this.hullGroup.add(this.eye);

    if (look.cockpitEnclosure) this.buildEnclosure(look, look.cockpitEnclosure, { add, gelcoat, glass, clear });

    // Outboard motor tilted up on its bracket.
    if (look.outboard) {
      const o = look.outboard;
      const motor = new THREE.Group();
      const white = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5 });
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.42, 0.45), white);
      head.position.y = 0.05;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.75, 0.2), white);
      leg.position.set(0, -0.48, 0);
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.08), steel);
      bracket.position.set(0, -0.15, -0.25);
      motor.add(head, leg);
      motor.rotation.x = -1.1; // leg swung up and aft, clear of the water
      motor.position.set(o.across, look.cockpit.soleHeight + 0.2, -o.x + 0.25);
      for (const part of [head, leg]) part.castShadow = true;
      this.hullGroup.add(motor);
      bracket.position.set(o.across, look.cockpit.soleHeight + 0.05, -o.x);
      this.hullGroup.add(bracket);
    }

    // Guardrails, stanchions and bow pulpits, stepping up over the coachroof if it reaches the sides.
    const rails = look.guardrails;
    const railHeight = rails?.height ?? 0.6;
    const sAft = rails ? (rails.aftX + spec.loa / 2) / spec.loa : 0.04;
    const roofAt = (x: number) => {
      if (!rails?.overCoachroof || x < c.backX || x > c.frontX) return -Infinity;
      if (x <= c.windscreenTopX) return c.roofHeight;
      return deckHeight + ((c.roofHeight - deckHeight) * (c.frontX - x)) / (c.frontX - c.windscreenTopX);
    };
    const netting = rails?.netting
      ? new THREE.MeshStandardMaterial({ color: rails.netting, roughness: 0.9, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })
      : null;
    const railSteps = rails ? 28 : 14;
    for (const side of [-1, 1]) {
      const x = side * halfSpacing;
      const rail: THREE.Vector3[] = [];
      const bases: THREE.Vector3[] = [];
      for (let i = 0; i <= railSteps; i++) {
        const s = sAft + ((0.92 - sAft) * i) / railSteps;
        const p = sheerPoint(look.hull, spec.loa, s, side);
        p.x = x + p.x * 0.92;
        p.y = Math.max(p.y, roofAt(-p.z));
        bases.push(p.clone());
        p.y += railHeight;
        rail.push(p);
        if (i % (railSteps / 7) === 0) this.hullGroup.add(tube(bases[i]!, p, 0.018, steel));
      }
      if (netting) {
        const positions: number[] = [];
        for (let i = 0; i < railSteps; i++) {
          const [a, b, ra, rb] = [bases[i]!, bases[i + 1]!, rail[i]!, rail[i + 1]!];
          positions.push(a.x, a.y, a.z, b.x, b.y, b.z, rb.x, rb.y, rb.z, a.x, a.y, a.z, rb.x, rb.y, rb.z, ra.x, ra.y, ra.z);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.computeVertexNormals();
        this.hullGroup.add(new THREE.Mesh(geometry, netting));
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

  /**
   * Cockpit enclosure: a windscreen rising from the back of the coachroof to a flat hard top
   * just under the boom, running back to the end of the cockpit, with cloth sides and back.
   */
  private buildEnclosure(
    look: BoatAppearance,
    e: NonNullable<BoatAppearance['cockpitEnclosure']>,
    parts: {
      add: (mesh: THREE.Mesh, shadow?: boolean) => THREE.Mesh;
      gelcoat: THREE.Material;
      glass: THREE.MeshStandardMaterial;
      clear: THREE.Material;
    },
  ): void {
    const { add, gelcoat, glass, clear } = parts;
    const c = look.coachroof;
    const deckHeight = look.deckHeight;
    const colours = look.colours;
    const enclosureCloth = new THREE.MeshStandardMaterial({
      color: colours.enclosure ?? colours.canvas,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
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
  }

  /** Take the covers off and clear the windscreen for the view from the helm, or put them back. */
  setCockpitView(on: boolean): void {
    for (const cover of this.covers) cover.visible = !on;
    if (!this.screenGlass) return;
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
    this.tieBar.position.x = -Math.sin(telemetry.rudder) * this.tillerLength;
    this.tieBar.position.z = this.tieBarZ - Math.cos(telemetry.rudder) * this.tillerLength;
    // Turning the wheel to starboard (clockwise, seen from aft) turns the boat to starboard.
    this.wheel.rotation.z = -telemetry.rudder * WHEEL_TURNS_PER_RADIAN;
  }
}

/** Half the width of the clear panel in the hard top: from over the boom out above the helm, m. */
const ROOF_WINDOW_HALF_WIDTH = 1.3;

/** The coachroof's bevelled edge stands this far above its nominal roof height, m (see coachroofGeometry). */
const ROOF_BEVEL = 0.06;

/** Tiller height above the side deck, m. */
const TILLER_HEIGHT = 0.12;
/** About 1½ turns of the wheel from centre to full rudder (25°). */
const WHEEL_TURNS_PER_RADIAN = (1.5 * 2 * Math.PI) / (25 * (Math.PI / 180));

/** The boat's name lettered across a transparent texture sized to its band (length in metres). */
function nameTexture(name: HullName, length: number): THREE.CanvasTexture {
  const height = 128;
  const width = Math.round((height * length) / name.depth);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = `#${name.colour.toString(16).padStart(6, '0')}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = height * 0.95;
  ctx.font = `italic bold ${size}px Georgia, serif`;
  const fit = (width * 0.9) / ctx.measureText(name.text).width;
  if (fit < 1) {
    size *= fit;
    ctx.font = `italic bold ${size}px Georgia, serif`;
  }
  ctx.fillText(name.text, width / 2, height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Height of the sheer (side deck) at a fore-and-aft position x, as in hullGeometry. */
function sheerAt(hull: BoatAppearance['hull'], loa: number, x: number): number {
  const s = THREE.MathUtils.clamp((x + loa / 2) / loa, 0, 1);
  return hull.sheerHeight.stern + (hull.sheerHeight.bow - hull.sheerHeight.stern) * sheerFraction(hull, s);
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
