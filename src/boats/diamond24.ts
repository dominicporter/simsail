import { appendage, staysailShape, type BoatSpec, type RigGeometry } from '../physics/boatSpec';
import type { FoilSection } from '../physics/foil';
import type { SailSpec } from '../physics/sail';
import { DEG } from '../physics/units';
import type { BoatAppearance } from './appearance';

/**
 * Diamond 24, a 7.6 m cruising catamaran designed by Ernie Diamond. This is
 * Janus, owner built in foam-sandwich GRP and launched in 1975, cruised to
 * Holland, Germany, Norway and the Scottish islands.
 *
 * Every value is tagged with where it came from:
 *   ADVERT   – her Boatshed listing (ref 171446, photographed 2014): LOA 7.60 m,
 *              LWL 7.00 m, beam 3.50 m, draft 0.60 m, displacement 2,032 kg,
 *              headroom 1.84 m, cutter rig, slab-reefing main with 4 reefs,
 *              hank-on headsails, wheel steering, 8 hp long-shaft outboard.
 *   PLAN     – measured off the plan view in the advert, scaled by its 0–24 ft rule.
 *   PHOTO    – measured off the advert's side photo, scaled by LOA (about 61 px/m).
 *   OWNER    – from the owner, who knows the boat.
 *   ESTIMATE – a reasoned guess for a boat of this type.
 *   TUNING   – a modelling parameter with no direct measurement; there are no
 *              owner reports to calibrate against, so these follow Tahnee's.
 */

const LOA = 7.6; // ADVERT

const rig: RigGeometry = {
  I: 7.6, // ESTIMATE: the masthead is above the top of the photo, so at least 9 m above the water
  J: 2.6, // PLAN/PHOTO: forestay tacked on the beam between the bows
  P: 6.45, // ESTIMATE: from the hounds down to the boom
  E: 3.15, // PHOTO: boom about 3.3 m long
  mastX: 0.95, // PLAN: stepped at the forward cabin bulkhead, about 2.85 m aft of the bow
  deckHeight: 1.65, // PHOTO: stepped on the cabin roof
  boomHeight: 2.6, // PHOTO
  jibFoot: 3.3, // ESTIMATE: genoa of about 125%
  jibTackHeight: -0.5, // PHOTO: the tack is down on the bow beam, below the mast step on the roof
  jibClewHeight: 0.25, // ESTIMATE: the clew clears the cabin roof
  chainplateHeight: 0.85, // PHOTO: shrouds down to the hulls' outer sheer
  chainplateAcross: 1.72, // PLAN: outside the full-width cabin
  // OWNER: genoa sheets led back to the outer of two winches each side on the cabin roof.
  jibSheeting: {
    fairlead: { x: -0.3, across: 1.55, height: 1.77 }, // ESTIMATE: near the roof edge
    winch: { x: -1.15, across: 1.45, height: 1.71 }, // on top of the roof, whose bevelled edge stands 6 cm proud
  },
  // OWNER/PHOTO: twin backstays from the masthead to the outer corners of the transoms.
  backstay: { x: -LOA / 2 + 0.05, across: 1.65, height: 0.6 },
  // ADVERT/OWNER: cutter rig, with a hank-on staysail on the inner forestay and a sheet each side back to a roof winch.
  staysail: {
    tack: { x: 2.5, height: 1.0, pendant: 0.05 }, // OWNER: down to the foredeck just aft of the trampolines
    headHeight: 7.35, // ESTIMATE: about three quarters of the way up the foretriangle
    clewHeight: 2.0, // ESTIMATE: the foot clears the windscreen
    foot: 1.4, // ESTIMATE: the clew stays forward of the mast
    sheeting: {
      selfTacking: false,
      fairlead: { x: 0.1, across: 1.3, height: 1.77 }, // ESTIMATE: on the cabin roof
      winch: { x: -1.15, across: 1.1, height: 1.71 }, // OWNER: the inner of two winches each side on the cabin roof
    },
  },
};

const sailSection: FoilSection = {
  liftSlope: 3.6, // TUNING: as Tahnee
  stallAngle: 16 * DEG, // TUNING
  stallBlend: 15 * DEG,
  cd0: 0.08, // TUNING: includes standing rigging, the cutter stay and sail-shape losses
  inducedDragFactor: 0.1, // TUNING
  flatPlateNormal: 1.3, // TUNING
};

const main: SailSpec = {
  name: 'Mainsail',
  area: 0.5 * rig.P * rig.E * 1.1, // ESTIMATE: about 11 m²
  centreOfEffort: { x: rig.mastX - rig.E / 3, z: rig.boomHeight + rig.P / 3 },
  footHeight: rig.boomHeight,
  // ADVERT: slab reefing with four reefs. The sail above a reef is a similar triangle, so area ∝ height².
  reefs: [0.86, 0.73, 0.61, 0.5].map((height) => ({ area: height ** 2, height })),
  minSheetAngle: 3 * DEG, // ESTIMATE
  maxSheetAngle: 70 * DEG, // ESTIMATE: boom against the shrouds
  section: sailSection,
};

const tackX = rig.mastX + rig.J;
const jib: SailSpec = {
  name: 'Genoa',
  area: 0.5 * rig.I * rig.J * 1.25, // ESTIMATE: about 12 m²; with the main, about 23 m² working sail
  centreOfEffort: {
    x: (tackX + rig.mastX + (tackX - rig.jibFoot)) / 3,
    z: (rig.deckHeight + rig.jibTackHeight + (rig.deckHeight + rig.I) + (rig.deckHeight + rig.jibClewHeight)) / 3,
  },
  footHeight: rig.deckHeight + rig.jibTackHeight,
  // ADVERT: hanked on, not furled; the sim's furling controls stand in for changing down or dropping it.
  reefs: [],
  minSheetAngle: 18 * DEG, // ESTIMATE: sheeted to the cabin top edge
  maxSheetAngle: 80 * DEG, // ESTIMATE
  section: sailSection,
};

const staysail: SailSpec = {
  name: 'Staysail',
  ...staysailShape(rig, rig.staysail!), // ESTIMATE: about 3.7 m²
  reefs: [],
  minSheetAngle: 20 * DEG, // ESTIMATE: fairleads out on the cabin roof edge
  maxSheetAngle: 70 * DEG, // ESTIMATE
  section: sailSection,
};

/** Rough expectations without owner reports: a heavy, modestly canvassed family cruiser. */
export const DIAMOND24_EXPECTATIONS = [
  { tws: 12, twa: 50, minKnots: 2.0, maxKnots: 4.5 },
  { tws: 12, twa: 90, minKnots: 4.0, maxKnots: 6.5 },
  { tws: 20, twa: 90, minKnots: 5.0, maxKnots: 9.0 }, // the advert gives 10 kn as her top speed
] as const;

export const diamond24: BoatSpec = {
  name: 'Diamond 24',
  loa: LOA,
  beam: 3.5, // ADVERT
  draft: 0.6, // ADVERT
  displacementKg: 2032, // ADVERT
  hull: {
    count: 2,
    lwl: 7.0, // ADVERT
    waterlineBeam: 0.85, // PLAN: hulls about 0.95 m wide at the deck
    canoeDraft: 0.34, // ESTIMATE: block coefficient about 0.5 per hull at 2,032 kg
    spacing: 2.55, // PLAN: centreline to centreline
    formFactor: 1.35, // TUNING
    // TUNING: as Tahnee's, against Froude number.
    residuaryResistance: [
      [0.1, 0.0002],
      [0.2, 0.0012],
      [0.3, 0.005],
      [0.35, 0.009],
      [0.4, 0.016],
      [0.45, 0.025],
      [0.5, 0.034],
      [0.6, 0.04],
      [0.7, 0.039],
      [0.8, 0.036],
      [1.0, 0.031],
    ],
    crossFlowDrag: 0.5, // TUNING
  },
  canoeBody: appendage({
    count: 2,
    area: 7.0 * 0.34,
    aspectRatio: 0.24, // 2·0.6²/(2.38 + 0.62), the hull and keel together
    x: 0.5, // TUNING: a few degrees of weather helm upwind, as is usual on a cruising cat
    asternX: -1.2,
    depth: 0.17,
    stallAngle: 30 * DEG,
    cd0: 0,
  }),
  keel: appendage({
    count: 2,
    area: 2.4 * 0.26, // ESTIMATE: long shallow keels, 2.4 m long, down to the 0.6 m draft
    aspectRatio: 0.22, // 2·depth²/area, counting the hull as an end plate
    x: 0.35, // ESTIMATE
    asternX: -0.25,
    depth: 0.47,
    stallAngle: 25 * DEG,
    cd0: 0.008,
  }),
  // PHOTO: rudders hung on the transoms, joined by tillers and a tie bar.
  rudder: {
    ...appendage({
      count: 2,
      area: 0.2, // ESTIMATE
      aspectRatio: 1.8, // ESTIMATE
      x: -3.85,
      depth: 0.3,
      stallAngle: 15 * DEG,
      cd0: 0.01,
    }),
    maxAngle: 30 * DEG, // ESTIMATE
    flowStraightening: 0.6, // ESTIMATE: shorter keels ahead than Tahnee's
  },
  rig,
  sails: { main, jib, staysail },
  anchorBridle: { leg: 1.8, height: 1.05 }, // ESTIMATE: hook a metre or two ahead of the bows; made fast on deck at the bow sheer
  windage: {
    frontalArea: 4.0, // ESTIMATE: full-width cabin front and the two hulls
    sideArea: 9, // ESTIMATE
    cd: 0.9,
    height: 1.2,
  },
  mass: {
    rollGyradius: 1.2, // ESTIMATE: about 0.35 × beam
    yawGyradius: 2.1, // ESTIMATE: about 0.28 × LOA
    addedMassSurge: 0.05,
    addedMassSway: 0.9,
    addedInertiaYaw: 0.8,
    addedInertiaRoll: 0.2,
  },
  stability: {
    centreOfGravityHeight: 0.75, // ESTIMATE
    hullFlyAngle: 6 * DEG, // ESTIMATE
    rollDampingRatio: 0.35, // TUNING
  },
};

/**
 * Appearance, from the advert's side photo and plan view: blue hulls with
 * vertical topsides, a varnished rubbing strake and a red stripe below it (with
 * a separate red flash at each bow, and her name in the gap), nearly upright
 * stems and transom sterns, and a sheer that sweeps down aft. A foredeck between
 * the bows with two trampoline panels set into it, then a full-width cabin with a
 * raked windscreen and cockpit coamings sloping down to a small aft cockpit. On
 * the cabin's aft bulkhead the wheel is to port and the companionway, under the
 * sprayhood, to starboard. The outboard is on the centreline at the stern.
 */
export const diamond24Appearance: BoatAppearance = {
  hull: {
    sheerHeight: { stern: 0.59, bow: 1.09 }, // PHOTO: strake measured above the boot top
    sheerRise: 3.5, // PHOTO: rises steeply from the transom and is nearly flat over the forward half
    deckHalfWidth: 0.475, // PLAN
    maxDepth: 0.34,
    forefootX: 3.55, // PHOTO: nearly upright stem
    transom: { widthFraction: 0.85, bottomHeight: 0 }, // PLAN
  },
  sheerStripes: [
    { from: 0, to: 1, below: 0, depth: 0.08, colour: 0xb58a58 }, // varnished rubbing strake
    { from: 0.05, to: 0.82, below: 0.13, depth: 0.11, colour: 0xc8283c },
    { from: 0.925, to: 0.985, below: 0.13, depth: 0.15, colour: 0xc8283c },
  ],
  // OWNER: her name goes in the gap in the stripe (being repainted in the photo). Lettering ESTIMATE.
  hullName: { text: 'Janus', from: 0.83, to: 0.917, below: 0.1, depth: 0.17, colour: 0xc8283c },
  keel: { frontX: 1.6, backX: -0.9, bottomDepth: 0.6, thickness: 0.12 },
  deckHeight: 0.95, // PHOTO
  bridgedeck: { frontX: 2.4, backX: -1.5, undersideHeight: 0.45 }, // PLAN; underside ESTIMATE
  // OWNER: two small square trampolines with deck round them. Sizes ESTIMATE.
  foredeck: {
    frontX: 3.6,
    trampolines: [
      { frontX: 3.35, backX: 2.8, across: -0.43, halfWidth: 0.275 },
      { frontX: 3.35, backX: 2.8, across: 0.43, halfWidth: 0.275 },
    ],
  },
  coachroof: {
    frontX: 1.8, // PHOTO
    windscreenTopX: 1.15, // PHOTO
    backX: -1.5, // PLAN: the helm dashboard
    roofHeight: 1.65, // PHOTO
    halfWidth: 1.75, // OWNER: the roof goes right out to the sides
    lip: 0.05, // OWNER: with only a small lip outside it
    coamingFootX: -2.95, // PHOTO
    sideWindows: [
      { frontX: 1.45, backX: 0.55, bottom: 1.12, top: 1.5 }, // PHOTO: wrapping round from the windscreen
      { frontX: 0.1, backX: -0.45, bottom: 1.0, top: 1.23 },
      { frontX: -0.86, backX: -1.35, bottom: 1.0, top: 1.23 },
    ],
  },
  companionway: { across: 0.45, halfWidth: 0.28, hatchLength: 0.75 }, // OWNER: to starboard of centre
  sprayhood: { frontX: -0.35, backX: -1.4, across: 0, halfWidth: 0.85, height: 0.4 }, // PHOTO; OWNER: across from the companionway to over the wheel
  cockpit: { backX: -3.6, soleHeight: 0.5 }, // PLAN; sole height ESTIMATE
  // OWNER: guardrails with netting from the bow, over the roof, ending where the cockpit starts.
  guardrails: { aftX: -1.5, overCoachroof: true, height: 0.3, netting: 0xe8e6de }, // OWNER: low rails
  // PHOTO/OWNER: a wooden rail round the cockpit.
  cockpitRail: { height: 1.12, fromX: -2.3, backX: -3.7, across: 1.68 },
  // PLAN: wheel on the aft cabin bulkhead, OWNER: to port of centre; standing in the cockpit behind it, looking over the roof.
  helm: { x: -1.6, across: -0.45, wheelHeight: 1.15, eyeX: -2.4, eyeHeight: 2.25 },
  rudders: { mount: 'transom', tillerLength: 0.8 },
  outboard: { x: -3.75, across: 0 }, // PLAN
  colours: {
    topsides: 0x2a52c0, // PHOTO: royal blue
    superstructure: 0xf1efe8,
    deck: 0xe9e5da,
    bootTop: 0xf4f4ef, // PHOTO: thin white boot top
    bootTopBand: { from: -0.01, to: 0.06 },
    antifouling: 0x1c2440, // ESTIMATE
    windowBand: 0x1c2630,
    canvas: 0xe7e1cf, // PHOTO: cream sail cover
    sprayhood: 0x2f5fc4, // PHOTO
    trampoline: 0x34423a,
    clearPanel: 0x9fb3bf,
  },
};
