/**
 * How a boat looks, for the 3D model only; the physics never reads it.
 * Lengths in metres. Positions along the boat (x) are measured forward of the
 * centre of gravity, heights (y) above the waterline.
 */
export interface BoatAppearance {
  hull: {
    /** Height of the sheer above the waterline at the stern and at the bow. */
    sheerHeight: { stern: number; bow: number };
    /** Half the width of each hull at deck level. */
    deckHalfWidth: number;
    /** Half-width of the transom as a fraction of the maximum. */
    transomWidth: number;
    /** Depth of the canoe body below the waterline at its deepest. */
    maxDepth: number;
    /** Where the bottom of the hull meets the stem and the transom (x). */
    forefootX: number;
    transomBottomX: number;
  };
  keel: {
    /** Fore and aft ends of the keel (x), and the depth of its bottom edge below the waterline. */
    frontX: number;
    backX: number;
    bottomDepth: number;
    thickness: number;
  };
  bridgedeck: { frontX: number; backX: number; undersideHeight: number };
  nacelle: { frontX: number; backX: number; bottomHeight: number; halfWidth: number };
  coachroof: {
    /** Where the raked windscreen meets the deck, and where it meets the roof. */
    frontX: number;
    windscreenTopX: number;
    /** Aft end of the coachroof roof, where the cockpit windscreen rises from it. */
    backX: number;
    roofHeight: number;
    halfWidth: number;
  };
  /**
   * Hard top over the cockpit: a second windscreen sloping up and aft from the
   * back of the coachroof to a flat roof just under the boom, running back to
   * the end of the cockpit, with cloth panels enclosing the sides and back.
   */
  cockpitEnclosure: {
    windscreenTopX: number;
    roofHeight: number;
    halfWidth: number;
    // Aft edge of the hard top and canvas; the deck behind it is open.
    backX: number;
  };
  cockpit: { backX: number; soleHeight: number };
  colours: {
    topsides: number;
    deck: number;
    bootTop: number;
    antifouling: number;
    windowBand: number;
    canvas: number;
    /** Clear plastic windows in the cloth panels. */
    clearPanel: number;
  };
}
