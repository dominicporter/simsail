import { appendage, staysailShape, type BoatSpec, type RigGeometry } from '../physics/boatSpec';
import type { FoilSection } from '../physics/foil';
import type { SailSpec } from '../physics/sail';
import { DEG } from '../physics/units';
import type { BoatAppearance } from './appearance';

/**
 * Catalac 8M, an 8.2 m family cruising catamaran built by Tom Lack Catamarans
 * of Christchurch, Dorset, from 1975 (designer John Winterbotham). This is Twin
 * Wakes. About 600 Catalacs of all sizes were built; the 8M was the most popular.
 * Chined vee-bottomed hulls with flat topsides, a bridgedeck running nearly the
 * whole length, a long low cabin with a raised shelter over the companionway,
 * and a masthead rig; Twin Wakes also has a roller-reefing staysail.
 *
 * Every value is tagged with where it came from:
 *   SPEC     – published figures: CatamaranSite's 8M/9M performance page (LOA
 *              8.23 m, LWL 7.77 m, beam 4.17 m, hull centres 3.17 m apart, design
 *              displacement 2,845 kg), Good Old Boat's sail data (I 33 ft, J 9.5 ft,
 *              P 30.67 ft, E 13 ft) and the Yachtsnet archive (beam 13' 6",
 *              draught 2' 4", 3,000 kg, 386 sq ft main and genoa).
 *   PHOTO    – measured off the Yachtsnet archive photos and the builder's
 *              brochure photo, scaled by LOA.
 *   OWNER    – from the owner, who knows the boat.
 *   ESTIMATE – a reasoned guess for a boat of this type.
 *   TUNING   – a modelling parameter with no direct measurement; there are no
 *              owner reports to calibrate against, so these follow Tahnee's.
 *
 * Twin Wakes's own details (colours, fit-out, Mk I or Mk II rudders) are not
 * known yet; she is drawn as a typical white Mk II boat with skegs.
 */

const ft = 0.3048;
const LOA = 8.23; // SPEC

const rig: RigGeometry = {
  I: 33 * ft, // SPEC: 10.06 m
  J: 9.5 * ft, // SPEC: 2.90 m
  P: 30.67 * ft, // SPEC: 9.35 m
  E: 13 * ft, // SPEC: 3.96 m
  mastX: 0.85, // PHOTO: stepped on the cabin roof about 60% of the way from the stern
  deckHeight: 1.45, // PHOTO: the cabin roof
  boomHeight: 2.5, // PHOTO: just above the raised shelter
  jibFoot: 3.5, // ESTIMATE: genoa of about 120%, from 386 sq ft main and genoa
  jibTackHeight: -0.6, // PHOTO: tacked down on the foredeck, below the mast step on the roof
  jibClewHeight: 0.3, // ESTIMATE: the clew clears the cabin roof
  chainplateHeight: 0.75, // PHOTO: shrouds down to the outer sheer
  chainplateAcross: 2.0, // SPEC: outer edge of the hulls
  // PHOTO: backstays from the masthead to the stern quarters.
  backstay: { x: -LOA / 2 + 0.1, across: 1.95, height: 0.7 },
  // OWNER: a roller-reefing staysail on an inner forestay, tacked just forward of the cabin's front windows.
  staysail: {
    tack: { x: 2.3, height: 1.2, pendant: 0.4 }, // ESTIMATE: furler drum on a pendant so the foot clears the cabin front
    headHeight: 9.0, // ESTIMATE: about three quarters of the way up the foretriangle
    clewHeight: 2.0, // ESTIMATE: clears the cabin roof
    foot: 1.3, // ESTIMATE: the clew stays forward of the mast
    furling: true,
    // ESTIMATE: a sheet each side to a fairlead and winch on the cabin roof, as on Janus.
    sheeting: {
      selfTacking: false,
      fairlead: { x: 0.3, across: 1.3, height: 1.56 },
      winch: { x: -1.0, across: 1.2, height: 1.51 },
    },
  },
};

const sailSection: FoilSection = {
  liftSlope: 3.6, // TUNING: as Tahnee
  stallAngle: 16 * DEG, // TUNING
  stallBlend: 15 * DEG,
  cd0: 0.08, // TUNING: includes standing rigging and sail-shape losses
  inducedDragFactor: 0.1, // TUNING
  flatPlateNormal: 1.3, // TUNING
};

const main: SailSpec = {
  name: 'Mainsail',
  area: 0.5 * rig.P * rig.E * 1.05, // SPEC: about 19.4 m² (Good Old Boat 206 sq ft)
  centreOfEffort: { x: rig.mastX - rig.E / 3, z: rig.boomHeight + rig.P / 3 },
  footHeight: rig.boomHeight,
  // ESTIMATE: two slab reefs. The sail above a reef is a similar triangle, so area ∝ height².
  reefs: [0.84, 0.68].map((height) => ({ area: height ** 2, height })),
  minSheetAngle: 3 * DEG, // ESTIMATE
  maxSheetAngle: 70 * DEG, // ESTIMATE: boom against the shrouds
  section: sailSection,
};

const tackX = rig.mastX + rig.J;
const jib: SailSpec = {
  name: 'Genoa',
  area: 0.5 * rig.I * rig.J * 1.15, // SPEC: about 16.8 m², which with the main makes the 386 sq ft (35.9 m²) quoted
  centreOfEffort: {
    x: (tackX + rig.mastX + (tackX - rig.jibFoot)) / 3,
    z: (rig.deckHeight + rig.jibTackHeight + (rig.deckHeight + rig.I) + (rig.deckHeight + rig.jibClewHeight)) / 3,
  },
  footHeight: rig.deckHeight + rig.jibTackHeight,
  reefs: [], // roller furled
  minSheetAngle: 18 * DEG, // ESTIMATE: sheeted to the side decks outside the cabin
  maxSheetAngle: 80 * DEG, // ESTIMATE
  section: sailSection,
};

const staysail: SailSpec = {
  name: 'Staysail',
  ...staysailShape(rig, rig.staysail!), // ESTIMATE: about 4.5 m²
  reefs: [], // roller reefing
  minSheetAngle: 20 * DEG, // ESTIMATE: fairleads out on the cabin roof
  maxSheetAngle: 70 * DEG, // ESTIMATE
  section: sailSection,
};

/**
 * Rough expectations without owner reports. Yachtsnet: "no pretensions to high
 * performance, though offwind they can be a bit faster than comparable sized
 * monohulls", and not designed to fly a hull.
 */
export const CATALAC8M_EXPECTATIONS = [
  { tws: 12, twa: 50, minKnots: 2.5, maxKnots: 5.0 },
  { tws: 12, twa: 90, minKnots: 4.5, maxKnots: 7.0 },
  // The simulated sea is flat, so like Tahnee she may be up to a knot quicker in strong wind than in real seas.
  { tws: 20, twa: 90, minKnots: 5.5, maxKnots: 9.5 },
] as const;

export const catalac8m: BoatSpec = {
  name: 'Catalac 8M',
  loa: LOA,
  beam: 4.12, // SPEC: 13' 6" (Yachtsnet); CatamaranSite gives 4.17 m
  draft: 0.71, // SPEC: 2' 4"
  displacementKg: 3000, // SPEC: Yachtsnet's 3,000 kg, a little over the 2,845 kg design figure, for cruising stores
  hull: {
    count: 2,
    lwl: 7.77, // SPEC
    waterlineBeam: 0.9, // SPEC/ESTIMATE: hulls 0.99 m wide, a little less at the waterline of a vee bottom
    canoeDraft: 0.42, // ESTIMATE: block coefficient about 0.5 per hull at 3,000 kg
    spacing: 3.17, // SPEC: centreline to centreline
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
  // The chined vee hulls give most of the lateral resistance.
  canoeBody: appendage({
    count: 2,
    area: 7.77 * 0.42,
    aspectRatio: 0.2, // ESTIMATE: long and shallow
    x: 0.4, // TUNING: a few degrees of weather helm upwind
    asternX: -1.2,
    depth: 0.21,
    stallAngle: 30 * DEG,
    cd0: 0,
  }),
  // PHOTO: Mk II skegs running aft to support the rudder heels.
  keel: appendage({
    count: 2,
    area: 2.6 * 0.22, // ESTIMATE: 2.6 m long, down to the 0.71 m draught
    aspectRatio: 0.2,
    x: -2.4, // PHOTO
    asternX: -2.9,
    depth: 0.55,
    stallAngle: 25 * DEG,
    cd0: 0.008,
  }),
  // PHOTO: rudders hung on the transoms, steered by a wheel.
  rudder: {
    ...appendage({
      count: 2,
      area: 0.24, // ESTIMATE
      aspectRatio: 1.6, // ESTIMATE
      x: -4.05,
      depth: 0.35,
      stallAngle: 15 * DEG,
      cd0: 0.01,
    }),
    maxAngle: 30 * DEG, // ESTIMATE
    flowStraightening: 0.5, // ESTIMATE: the skegs ahead straighten the flow
  },
  rig,
  sails: { main, jib, staysail },
  anchorBridle: { leg: 2.2, height: 0.8 }, // ESTIMATE: hook a metre or two ahead of the bows; made fast on deck at the bow sheer
  windage: {
    frontalArea: 5.5, // ESTIMATE: tall cabin front, raised shelter and the bridgedeck front
    sideArea: 11, // ESTIMATE
    cd: 0.9,
    height: 1.2,
  },
  mass: {
    rollGyradius: 1.4, // ESTIMATE: about 0.35 × beam
    yawGyradius: 2.3, // ESTIMATE: about 0.28 × LOA
    addedMassSurge: 0.05,
    addedMassSway: 0.9,
    addedInertiaYaw: 0.8,
    addedInertiaRoll: 0.2,
  },
  stability: {
    centreOfGravityHeight: 0.8, // ESTIMATE
    hullFlyAngle: 5 * DEG, // ESTIMATE
    rollDampingRatio: 0.35, // TUNING
  },
};

/**
 * Appearance, from the Yachtsnet archive photos and the brochure: white hulls with
 * flat topsides, chined vee bottoms and green antifouling, a raked straight stem
 * and transom sterns. A solid deck runs between the hulls from just short of the
 * bows, with one wide pulpit across the front. A long low cabin with a raked
 * front and dark windows, the mast stepped on its roof, and a raised shelter with
 * clear panels over the companionway at its aft end. Wheel to port on the cabin's
 * aft bulkhead, companionway door to starboard, then a big open aft cockpit.
 */
export const catalac8mAppearance: BoatAppearance = {
  hull: {
    sheerHeight: { stern: 0.66, bow: 0.82 }, // PHOTO
    sheerCurve: 1.3, // PHOTO: nearly straight, lifting a little forward
    deckHalfWidth: 0.48, // SPEC: overall beam less the hull centre spacing
    maxDepth: 0.45, // ESTIMATE: vee bottom
    forefootX: 3.3, // PHOTO: raked straight stem
    transom: { widthFraction: 0.9, bottomHeight: 0.1 }, // PHOTO
  },
  // PHOTO: a thin grey rubbing strake at the sheer.
  sheerStripes: [{ from: 0, to: 1, below: 0, depth: 0.05, colour: 0x9aa0a6 }],
  keel: { frontX: -1.3, backX: -3.95, bottomDepth: 0.71, thickness: 0.1 }, // PHOTO: Mk II skeg
  deckHeight: 0.8, // PHOTO
  bridgedeck: { frontX: 3.75, backX: -1.5, undersideHeight: 0.45 }, // PHOTO: nearly the full length
  nacelle: { frontX: 2.4, backX: -1.2, bottomHeight: 0.32, halfWidth: 0.35 }, // PHOTO: shallow central vee
  foredeckHatches: [[3.1, 0]], // ESTIMATE
  coachroof: {
    frontX: 2.1, // PHOTO
    windscreenTopX: 1.65, // PHOTO
    backX: -1.5, // PHOTO
    roofHeight: 1.45, // PHOTO
    halfWidth: 1.7, // PHOTO: narrow side decks outside it
    sideWindows: [
      { frontX: 1.55, backX: 0.92, bottom: 0.9, top: 1.24 }, // PHOTO
      { frontX: 0.78, backX: -0.17, bottom: 0.9, top: 1.24 },
      { frontX: -0.36, backX: -0.9, bottom: 0.9, top: 1.24 },
      { frontX: -1.08, backX: -1.38, bottom: 0.9, top: 1.24 },
    ],
  },
  companionway: { across: 0.55, halfWidth: 0.3, hatchLength: 0.6 }, // PHOTO: door to starboard
  // PHOTO: the fixed raised shelter over the companionway, white with clear panels, overhanging the helm.
  sprayhood: { frontX: -0.6, backX: -1.8, across: -0.1, halfWidth: 0.8, height: 0.55 },
  cockpit: { backX: -4.0, soleHeight: 0.5 }, // PHOTO
  // PHOTO: wheel on a console to port against the cabin's aft bulkhead; standing behind it.
  helm: { x: -1.65, across: -0.6, wheelHeight: 1.05, eyeX: -2.4, eyeHeight: 2.1 },
  rudders: { mount: 'transom', tillerLength: 0.5 },
  colours: {
    topsides: 0xf2f2ee, // PHOTO: white; Twin Wakes's own colours ESTIMATE
    superstructure: 0xf2f2ee,
    deck: 0xe6e4dc,
    bootTop: 0x2a3a55, // ESTIMATE
    bootTopBand: { from: 0.0, to: 0.04 },
    antifouling: 0x2f5b4c, // PHOTO: green
    windowBand: 0x1c2630,
    canvas: 0x2f5fa8, // PHOTO: blue sail cover
    sprayhood: 0xf2f2ee, // the shelter is GRP, white
    clearPanel: 0x9fb3bf,
  },
};
