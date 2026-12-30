import { inducedDragFactor, liftSlopeFromAspectRatio, type FoilSection } from './foil';
import type { HullSpec } from './hull';
import type { SailSpec } from './sail';
import { DEG } from './units';

/**
 * Body axes used throughout: x forward, y to starboard, z down for depths and
 * up for heights (each field says which). The origin is the centre of gravity.
 */

export interface AppendageSpec {
  /** Number of identical appendages, e.g. one keel per hull. */
  count: number;
  /** Lateral area of each, m². */
  area: number;
  /** Effective aspect ratio, including the end-plate effect of the hull. */
  aspectRatio: number;
  /**
   * Centre of pressure: metres forward of the CG, and depth below the waterline.
   * `asternX` is where it sits with the water flowing from astern; it moves
   * between the two with the flow direction. Defaults to `x`.
   */
  centreOfPressure: { x: number; depth: number; asternX?: number };
  section: FoilSection;
}

export interface RudderSpec extends AppendageSpec {
  /** Maximum rudder angle either side, radians. */
  maxAngle: number;
  /**
   * Fraction of the hull's sideways flow that reaches the rudder (1 = all of it).
   * The keel and skeg ahead straighten the water, so in a turn the rudder sees
   * much less cross-flow than the stern's own sideways speed suggests.
   */
  flowStraightening?: number;
}

/** Rig dimensions, used for drawing the boat and deriving sail positions. */
export interface RigGeometry {
  /** Foretriangle height, from the deck to the forestay hounds, m. */
  I: number;
  /** Foretriangle base, from the front of the mast to the forestay tack, m. */
  J: number;
  /** Mainsail luff, m. */
  P: number;
  /** Mainsail foot, m. */
  E: number;
  /** Mast position, metres forward of the CG. */
  mastX: number;
  /** Deck height at the mast step, metres above the waterline. */
  deckHeight: number;
  /** Gooseneck height, metres above the waterline. */
  boomHeight: number;
  /** Headsail foot length, m. */
  jibFoot: number;
  /** Headsail tack height above the deck (furler drum and pendant), m. */
  jibTackHeight: number;
  /** Headsail clew height above the deck, m. */
  jibClewHeight: number;
  /** Height of the shroud chainplates above the waterline, m; defaults to just below the deck at the mast. */
  chainplateHeight?: number;
  /** How far out from the centreline the chainplates are, m; defaults to the hull centrelines. */
  chainplateAcross?: number;
  /** Backstays from the masthead down to a chainplate each side at the stern: x, across from the centreline, height. */
  backstay?: { x: number; across: number; height: number };
  /** Inner forestay with a hank-on staysail. Heights are above the waterline. */
  staysail?: StaysailGeometry;
  /** Genoa sheets, if drawn: a sheet each side through a fairlead and back to a winch. */
  jibSheeting?: LedSheets;
}

/** A sheet each side through a fairlead and back to a winch: x forward of the CG, across from the centreline, height above the waterline. */
export interface LedSheets {
  fairlead: { x: number; across: number; height: number };
  winch: { x: number; across: number; height: number };
}

export interface StaysailGeometry {
  /** Where the inner forestay meets the deck (x forward of the CG), the height of the tack, and the pendant below it down to the deck. */
  tack: { x: number; height: number; pendant: number };
  /** Where the inner forestay meets the mast. */
  headHeight: number;
  clewHeight: number;
  /** Foot length, m. */
  foot: number;
  /** On a roller furler: it rolls in and out round the stay instead of being hoisted and lowered. */
  furling?: boolean;
  /**
   * Self-tacking: one sheet to a block sliding on a short track across the
   * centreline, so it tacks itself and cannot be backed. Otherwise a sheet each
   * side through a fairlead and back to a winch in the cockpit.
   */
  sheeting:
    | { selfTacking: true; block: { x: number; height: number; trackHalfWidth: number } }
    | ({ selfTacking: false } & LedSheets);
}

/** A staysail's area and centre of effort, from its triangle (tack, head at the mast, clew) and a roach allowance. */
export function staysailShape(rig: RigGeometry, staysail: StaysailGeometry, roach = 1): {
  area: number;
  centreOfEffort: { x: number; z: number };
  footHeight: number;
} {
  const { tack, headHeight, clewHeight, foot } = staysail;
  const head = { x: rig.mastX, z: headHeight };
  const clew = { x: tack.x - foot, z: clewHeight };
  const area = 0.5 * Math.abs((head.x - tack.x) * (clew.z - tack.height) - (head.z - tack.height) * (clew.x - tack.x));
  return {
    area: area * roach,
    centreOfEffort: { x: (tack.x + head.x + clew.x) / 3, z: (tack.height + head.z + clew.z) / 3 },
    footHeight: (tack.height + clewHeight) / 2,
  };
}

export interface BoatSpec {
  name: string;
  /** Length overall, m. */
  loa: number;
  /** Overall beam, m. */
  beam: number;
  /** Deepest point below the waterline, m. */
  draft: number;
  displacementKg: number;
  hull: HullSpec;
  /** The hulls themselves acting as very low aspect ratio foils at a leeway angle. */
  canoeBody: AppendageSpec;
  keel: AppendageSpec;
  rudder: RudderSpec;
  rig: RigGeometry;
  sails: { main: SailSpec; jib: SailSpec; staysail?: SailSpec };
  /**
   * A catamaran's anchor bridle: a leg from each bow to a hook on the chain
   * ahead of the boat, so the chain pulls between the hulls rather than on
   * the bridgedeck, and holds her head to wind better.
   */
  anchorBridle?: {
    /** Length of each leg, bow to hook, m. */
    leg: number;
    /** Height of the deck where each leg is made fast at the bow, m above the waterline. */
    height: number;
  };
  windage: {
    /** Area facing the wind from ahead and from abeam, m². */
    frontalArea: number;
    sideArea: number;
    cd: number;
    /** Height of the centre of windage above the waterline, m. */
    height: number;
  };
  mass: {
    rollGyradius: number;
    yawGyradius: number;
    /** Added mass from the water moved with the boat, as fractions of the boat's mass/inertia. */
    addedMassSurge: number;
    addedMassSway: number;
    addedInertiaYaw: number;
    addedInertiaRoll: number;
  };
  stability: {
    /** Height of the CG above the waterline, m. */
    centreOfGravityHeight: number;
    /** Heel angle at which the windward hull leaves the water, radians. */
    hullFlyAngle: number;
    /** Fraction of critical damping in roll. */
    rollDampingRatio: number;
  };
}

export function appendage(params: {
  count: number;
  area: number;
  aspectRatio: number;
  x: number;
  asternX?: number;
  depth: number;
  stallAngle: number;
  cd0: number;
}): AppendageSpec {
  return {
    count: params.count,
    area: params.area,
    aspectRatio: params.aspectRatio,
    centreOfPressure: { x: params.x, depth: params.depth, asternX: params.asternX },
    section: {
      liftSlope: liftSlopeFromAspectRatio(params.aspectRatio),
      stallAngle: params.stallAngle,
      stallBlend: 10 * DEG,
      cd0: params.cd0,
      inducedDragFactor: inducedDragFactor(params.aspectRatio),
      flatPlateNormal: 1.2,
    },
  };
}
