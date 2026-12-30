import { appendage, staysailShape, type BoatSpec, type RigGeometry } from '../physics/boatSpec';
import type { FoilSection } from '../physics/foil';
import type { SailSpec } from '../physics/sail';
import { DEG } from '../physics/units';
import type { BoatAppearance } from './appearance';

/**
 * Prout Snowgoose 37 Elite, a British cruising catamaran (1986–2002).
 *
 * Every value is tagged with where it came from:
 *   SOURCED  – published figure. No official Prout specification has been
 *              found, so these come from brokers, data sites and reviews.
 *   DRAWING  – measured off the published sail plan, scaled by LOA.
 *   OWNER    – from the owner, who knows the boat.
 *   ESTIMATE – a reasoned guess for a boat of this type.
 *   TUNING   – a modelling parameter with no direct measurement, calibrated
 *              against owners' reported speeds (see CALIBRATION_TARGETS).
 *
 * Sources:
 *   goodoldboat.com/saildata              – LOA 37 ft, I = 42 ft, J = 17.5 ft
 *   catamaransite.com, listingsport.com   – LWL 33–34 ft, beam 16 ft 3 in, displacement 5,216–5,500 kg,
 *                                           draft 0.81–0.91 m, sail area 600 ft², sail plan drawing
 *   sailingmagazine.net (2008 review)     – masthead cutter rig, long shallow keels, Elite rudders
 *                                           below the waterline behind skegs, 570 ft² working sail area
 *   katamarans.com, ybw.com and cruisersforum owner reports – performance, see CALIBRATION_TARGETS
 */

const ft = 0.3048;
const LOA = 37 * ft;

const rig: RigGeometry = {
  I: 42 * ft, // SOURCED
  J: 17.5 * ft, // SOURCED
  P: 11.5, // DRAWING
  E: 3.4, // DRAWING
  mastX: LOA / 2 - 6.9, // DRAWING: mast stepped about 6.9 m aft of the bow, near 60% of LOA
  deckHeight: 1.2, // DRAWING: sheer height above the waterline
  boomHeight: 2.7, // DRAWING: the boom sits low over the coachroof
  jibFoot: 5.6, // DRAWING: the genoa barely overlaps the mast (about 105%)
  jibTackHeight: 0.5, // ESTIMATE: furler drum on a short pendant, so the foot clears the coachroof
  jibClewHeight: 1.5, // ESTIMATE: clew sits above the coachroof roof
  // OWNER: twin backstays from the masthead to the sterns.
  backstay: { x: -LOA / 2 + 0.15, across: 3.65 / 2, height: 1.2 },
  // OWNER: inner forestay with a hank-on, self-tacking staysail sheeted to a block just forward of the mast.
  staysail: {
    tack: { x: 1.8, height: 2.12, pendant: 0.07 }, // OWNER: on the coachroof just above the windscreen
    headHeight: 10.6, // ESTIMATE: about three quarters of the way up the foretriangle
    clewHeight: 2.4, // ESTIMATE: just above the coachroof roof
    foot: 2.35, // ESTIMATE: the clew reaches back to the sheet block
    sheeting: { selfTacking: true, block: { x: LOA / 2 - 6.9 + 0.5, height: 2.08, trackHalfWidth: 0.6 } },
  },
};

const sailSection: FoilSection = {
  liftSlope: 3.6, // TUNING
  stallAngle: 16 * DEG, // TUNING: CLmax ≈ 1.0, typical of older cruising sails
  stallBlend: 15 * DEG,
  cd0: 0.08, // TUNING: includes standing rigging, cutter stays and sail-shape losses
  inducedDragFactor: 0.1, // TUNING
  flatPlateNormal: 1.3, // TUNING: downwind drag coefficient
};

// Mainsail: triangle from the gooseneck up the mast and out along the boom (centroid at one third).
const main: SailSpec = {
  name: 'Mainsail',
  area: 0.5 * rig.P * rig.E * 1.1, // DRAWING: modest roach; about 21.5 m² (230 ft²)
  centreOfEffort: { x: rig.mastX - rig.E / 3, z: rig.boomHeight + rig.P / 3 },
  footHeight: rig.boomHeight,
  // ESTIMATE: two slab reefs. The sail above a reef is a similar triangle, so area ∝ height².
  reefs: [
    { area: 0.85 ** 2, height: 0.85 },
    { area: 0.68 ** 2, height: 0.68 },
  ],
  minSheetAngle: 3 * DEG, // ESTIMATE: traveller centred
  maxSheetAngle: 70 * DEG, // ESTIMATE: boom against the shrouds
  section: sailSection,
};

// Genoa: masthead rig, so the head is at the top of the mast; tack on the bow beam.
const tackX = rig.mastX + rig.J;
const jib: SailSpec = {
  name: 'Genoa',
  area: 0.5 * rig.I * rig.J * 1.05, // DRAWING: about 36 m² (385 ft²); with the main, 617 ft² against 600 ft² published
  centreOfEffort: {
    x: (tackX + rig.mastX + (tackX - rig.jibFoot)) / 3,
    z: (rig.deckHeight + rig.jibTackHeight + (rig.deckHeight + rig.I) + (rig.deckHeight + rig.jibClewHeight)) / 3,
  },
  footHeight: rig.deckHeight + rig.jibTackHeight,
  reefs: [], // roller furled
  minSheetAngle: 19 * DEG, // ESTIMATE: sheet block on the hull side deck; the clew cannot come inside the shrouds
  maxSheetAngle: 80 * DEG, // ESTIMATE
  section: sailSection,
};

const staysail: SailSpec = {
  name: 'Staysail',
  ...staysailShape(rig, rig.staysail!), // ESTIMATE: about 9.5 m²
  reefs: [],
  minSheetAngle: 10 * DEG, // ESTIMATE: the self-tacking block is on the centreline
  maxSheetAngle: 50 * DEG, // ESTIMATE
  section: sailSection,
};

/**
 * What owners report, in true wind unless stated. The model should land in
 * these ranges; `snowgoose37Elite.test.ts` checks it does.
 *
 * - Best pointing about 45–50° true (about 30° apparent), at 3.5–4 kn in 10–15 kn of wind.
 * - 6–7 kn on a reach in moderate wind; 7–8 kn reaching in 20 kn ("8 if you are lucky").
 * - Very little heel and essentially neutral helm.
 * - Owners sail on genoa alone above about 15–23 kn apparent.
 *
 * Owners sail in real seas and the simulation's sea is flat, so the model is
 * allowed to be up to about a knot quicker upwind and in strong winds.
 */
export const CALIBRATION_TARGETS = [
  { tws: 12, twa: 50, minKnots: 3.0, maxKnots: 5.0 },
  { tws: 12, twa: 90, minKnots: 5.5, maxKnots: 7.5 },
  { tws: 20, twa: 90, minKnots: 6.5, maxKnots: 9.5 },
] as const;

export const snowgoose37Elite: BoatSpec = {
  name: 'Prout Snowgoose 37 Elite',
  loa: LOA, // SOURCED
  beam: 4.95, // SOURCED
  draft: 0.86, // SOURCED: 0.81–0.91 m
  displacementKg: 5500, // SOURCED: 5,500 kg from two sites, 5,216 kg from another; cruising load favours the higher figure
  hull: {
    count: 2,
    lwl: 10.3, // SOURCED: 33 ft 11 in
    waterlineBeam: 1.0, // ESTIMATE
    canoeDraft: 0.5, // ESTIMATE: block coefficient about 0.52 per hull
    spacing: 3.65, // ESTIMATE: overall beam less one hull's deck width (about 1.3 m)
    formFactor: 1.35, // TUNING: includes interference between the hulls and the nacelle
    // TUNING: catamaran hulls of length/beam ≈ 8–10, set high above Fn 0.4 because the
    // fairly full Prout hulls hit a wall around 8–9 kn (owners rarely see more without surfing).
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
  // Each hull as a very low aspect ratio foil (AR ≈ 2·draft/length). Slender-body
  // theory puts its centre of pressure well forward.
  canoeBody: appendage({
    count: 2,
    area: 10.3 * 0.5,
    // Slender-body lift grows with depth squared, so the hull and keel together
    // (0.85 m deep) grip far better than two separate shallow foils would.
    // 2·0.85²/(5.15 + 1.75) ≈ 0.21.
    aspectRatio: 0.21,
    x: -0.5, // TUNING: owners report essentially neutral helm; the CG is probably aft of mid-length
    asternX: -1.7, // going astern the pressure moves towards the stern, which then leads
    depth: 0.25,
    stallAngle: 30 * DEG,
    cd0: 0, // friction is already in the hull resistance
  }),
  // Long, shallow keels running most of the length of each hull (photo of the Elite hauled out).
  keel: appendage({
    count: 2,
    area: 5.0 * 0.35, // ESTIMATE: about 5 m long, 0.35 m deep; overall draft 0.81–0.91 m is SOURCED
    aspectRatio: 0.14, // 2·depth²/area, counting the hull as an end plate
    x: 0.8, // ESTIMATE
    asternX: -0.1, // ESTIMATE: mirrored about the keel's mid-length (frontX 3.0, backX -2.3)
    depth: 0.68,
    stallAngle: 25 * DEG,
    cd0: 0.008, // skin friction on both faces
  }),
  // Elite: small rudders below the waterline behind skegs (Sailing Magazine).
  rudder: {
    ...appendage({
      count: 2,
      area: 0.25, // ESTIMATE
      aspectRatio: 1.6, // ESTIMATE: skeg-hung, close to the hull
      x: -4.9, // ESTIMATE
      depth: 0.7,
      stallAngle: 15 * DEG,
      cd0: 0.01,
    }),
    maxAngle: 25 * DEG, // SOURCED: owners report 20–25° on standard boats
    flowStraightening: 0.5, // ESTIMATE: typical of ship manoeuvring models (0.4–0.6); long keel and skeg ahead
  },
  rig,
  sails: { main, jib, staysail },
  anchorBridle: { leg: 2.6, height: 1.3 }, // ESTIMATE: hook a metre or two ahead of the bows; made fast on deck at the bow sheer
  windage: {
    frontalArea: 7, // ESTIMATE: tall bridgedeck front and coachroof; owners note lots of windage. Rig drag is in the sails' cd0
    sideArea: 18, // ESTIMATE
    cd: 0.9,
    height: 2.3,
  },
  mass: {
    rollGyradius: 1.9, // ESTIMATE
    yawGyradius: 3.2, // ESTIMATE: about 0.28 × LOA
    addedMassSurge: 0.05,
    addedMassSway: 0.9, // long keels move a lot of water sideways
    addedInertiaYaw: 0.8,
    addedInertiaRoll: 0.2,
  },
  stability: {
    centreOfGravityHeight: 1.0, // ESTIMATE
    hullFlyAngle: 5 * DEG, // ESTIMATE
    rollDampingRatio: 0.35, // TUNING
  },
};

/**
 * Appearance, from the sail plan drawing and photos (bow-on, profile, aerial and
 * hauled out): slim round-bilge hulls with raked stems and pointed canoe sterns, a
 * solid foredeck, a V-shaped nacelle under the bridgedeck, and a low wedge-shaped
 * coachroof with a dark window band that ends just behind the mast. From there a
 * second windscreen rises to a flat hard top just under the boom, covering the
 * cockpit back to its aft end, with removable cloth sides enclosing it (described
 * by the user, who knows the boat).
 */
export const snowgoose37EliteAppearance: BoatAppearance = {
  hull: {
    sheerHeight: { stern: 1.15, bow: 1.35 },
    deckHalfWidth: 0.65,
    maxDepth: 0.5,
    forefootX: 4.5, // the canoe sterns mirror the bows (sail plan drawing)
  },
  keel: { frontX: 3.0, backX: -2.3, bottomDepth: 0.85, thickness: 0.16 },
  deckHeight: 1.2,
  bridgedeck: { frontX: 4.3, backX: -1.65, undersideHeight: 0.65 },
  nacelle: { frontX: 2.8, backX: -3.2, bottomHeight: 0.3, halfWidth: 0.65 },
  foredeckHatches: [
    [3.4, -0.55],
    [3.4, 0.55],
    [2.9, 0],
  ],
  coachroof: { frontX: 2.7, windscreenTopX: 1.9, backX: -1.65, roofHeight: 2.05, halfWidth: 1.6 },
  cockpitEnclosure: { windscreenTopX: -2.3, roofHeight: 2.5, halfWidth: 1.65, backX: -4.15 },
  cockpit: { backX: -5.0, soleHeight: 0.85 },
  // Wheel on the starboard side just aft of the coachroof; standing behind it, eyes just under the hard top.
  helm: { x: -2.25, across: 1.025, wheelHeight: 1.65, eyeX: -3.1, eyeHeight: 2.3 },
  rudders: { mount: 'skeg', tillerLength: 0.55 },
  colours: {
    topsides: 0xf2f0ea,
    deck: 0xe6e0d0,
    bootTop: 0x14213d,
    bootTopBand: { from: 0.08, to: 0.2 },
    hullBands: [{ from: 0.86, to: 0.9, colour: 0x14213d }],
    antifouling: 0x1f2d4d,
    windowBand: 0x18222e,
    canvas: 0x1d3557,
    enclosure: 0x2f8a4c, // Christmas tree green (the user's boat); lighter than the cloth so it reads as green under the scene's exposure
    clearPanel: 0x9fb3bf,
  },
};
