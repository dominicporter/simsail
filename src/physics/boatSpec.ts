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
  sails: { main: SailSpec; jib: SailSpec };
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
