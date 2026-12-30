/**
 * How a boat looks, for the 3D model only; the physics never reads it.
 * Lengths in metres. Positions along the boat (x) are measured forward of the
 * centre of gravity, heights (y) above the waterline.
 */
export interface BoatAppearance {
  hull: {
    /** Height of the sheer above the waterline at the stern and at the bow. */
    sheerHeight: { stern: number; bow: number };
    /** How the sheer rises from stern to bow: 1 is a straight line, 2 (the default) stays low aft and sweeps up forward. */
    sheerCurve?: number;
    /** Instead, a sheer that rises steeply from the transom and flattens towards the bow, as 1 − (1 − s)^sheerRise. */
    sheerRise?: number;
    /** Half the width of each hull at deck level. */
    deckHalfWidth: number;
    /** Depth of the canoe body below the waterline at its deepest. */
    maxDepth: number;
    /** Where the bottom of the hull meets the stem (x); canoe sterns mirror it aft. */
    forefootX: number;
    /** A flat transom instead of a canoe stern: its width as a fraction of the hull's, and the height of its bottom edge. */
    transom?: { widthFraction: number; bottomHeight: number };
  };
  /** Paint following the sheer: rubbing strakes and stripes. */
  sheerStripes?: readonly SheerStripe[];
  hullName?: HullName;
  keel: {
    /** Fore and aft ends of the keel (x), and the depth of its bottom edge below the waterline. */
    frontX: number;
    backX: number;
    bottomDepth: number;
    thickness: number;
  };
  /** Height of the bridgedeck and foredeck between the hulls. */
  deckHeight: number;
  bridgedeck: { frontX: number; backX: number; undersideHeight: number };
  /**
   * A thin foredeck between the bows, from the bridgedeck forward to `frontX`,
   * with trampoline panels set into it (fore and aft ends, centre across, half width).
   */
  foredeck?: {
    frontX: number;
    trampolines: readonly { frontX: number; backX: number; across: number; halfWidth: number }[];
  };
  nacelle?: { frontX: number; backX: number; bottomHeight: number; halfWidth: number };
  /** Flush hatches in the foredeck: [x forward of the CG, distance to starboard]. */
  foredeckHatches?: readonly (readonly [number, number])[];
  coachroof: {
    /** Where the raked windscreen meets the deck, and where it meets the roof. */
    frontX: number;
    windscreenTopX: number;
    /** Aft end of the roof. */
    backX: number;
    roofHeight: number;
    halfWidth: number;
    /**
     * A cabin as wide as the boat: its sides follow the hulls' outer topsides,
     * set in by this small lip. `halfWidth` is then only an upper limit.
     */
    lip?: number;
    /** Cockpit coamings: side panels sloping from the back of the roof down to the deck at this x. */
    coamingFootX?: number;
    /** Separate side windows instead of one long band: fore and aft ends and bottom and top heights. */
    sideWindows?: readonly { frontX: number; backX: number; bottom: number; top: number }[];
  };
  /**
   * Hard top over the cockpit: a second windscreen sloping up and aft from the
   * back of the coachroof to a flat roof just under the boom, running back to
   * the end of the cockpit, with cloth panels enclosing the sides and back.
   */
  cockpitEnclosure?: {
    windscreenTopX: number;
    roofHeight: number;
    halfWidth: number;
    // Aft edge of the hard top and canvas; the deck behind it is open.
    backX: number;
  };
  /**
   * Guardrails from the bow pulpit back to `aftX` (by default most of the way
   * aft along the sheer), stepping up over the coachroof roof if
   * `overCoachroof`, with optional netting below. Height defaults to 0.6 m.
   */
  guardrails?: { aftX: number; overCoachroof: boolean; height?: number; netting?: number };
  /** A wooden rail round the cockpit at this height, from `fromX` back to `backX`, `across` out from the centreline. */
  cockpitRail?: { height: number; fromX: number; backX: number; across: number };
  /** The companionway: washboards in the back of the coachroof and a sliding hatch in the roof, centred `across` to starboard. */
  companionway?: { across: number; halfWidth: number; hatchLength: number };
  /** A canvas sprayhood over the companionway at the back of the coachroof roof, centred `across` to starboard. */
  sprayhood?: { frontX: number; backX: number; across?: number; halfWidth: number; height: number };
  cockpit: { backX: number; soleHeight: number };
  /** Where the wheel is (x forward of the CG, across to starboard, height), and the helmsman's eyes. */
  helm: { x: number; across: number; wheelHeight: number; eyeX: number; eyeHeight: number };
  rudders: {
    /** Behind a skeg under the hull, or hung on the transom. */
    mount: 'skeg' | 'transom';
    /** Length of the tillers joined by the tie bar. */
    tillerLength: number;
  };
  /** An outboard motor, tilted up, on a bracket at the stern. */
  outboard?: { x: number; across: number };
  colours: {
    topsides: number;
    /** Coachroof, hard top and cockpit; defaults to the topsides. */
    superstructure?: number;
    deck: number;
    bootTop: number;
    /** Boot top band at the waterline: bottom and top heights. */
    bootTopBand: { from: number; to: number };
    /** Further bands painted at fixed heights on the hull. */
    hullBands?: readonly { from: number; to: number; colour: number }[];
    antifouling: number;
    windowBand: number;
    /** Sail cover and reef bundle. */
    canvas: number;
    /** Cloth sides and back of the cockpit enclosure. */
    enclosure?: number;
    /** Sprayhood cloth. */
    sprayhood?: number;
    /** Trampoline netting. */
    trampoline?: number;
    /** Clear plastic windows in the cloth panels. */
    clearPanel: number;
  };
}

/** A band following the sheer, along part of the hull. */
export interface SheerBand {
  /** Fore-and-aft extent as fractions of the length, 0 at the stern and 1 at the bow. */
  from: number;
  to: number;
  /** Distance of its top edge below the sheer, and its depth. */
  below: number;
  depth: number;
}

/** A stripe of paint following the sheer. */
export interface SheerStripe extends SheerBand {
  colour: number;
}

/** The boat's name painted on the outside of each hull, filling a band. */
export interface HullName extends SheerBand {
  text: string;
  colour: number;
}
