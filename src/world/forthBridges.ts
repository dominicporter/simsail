/**
 * The three Forth bridges at Queensferry, placed from their supports in
 * OpenStreetMap (© OpenStreetMap contributors, ODbL): piers, towers and
 * abutments, as east/north metres from the Firth of Forth origin (55.995°N,
 * 3.225°W). Sizes and heights are the published figures where known.
 *
 * Each bridge runs along a straight axis from its south end to its north end;
 * `along` is metres along that axis from its first point, `across` metres to
 * the east side of it.
 */
import { distanceToLine, type Structure } from './features';

export type Point = [east: number, north: number];

export interface Axis {
  /** Where along = 0. */
  origin: Point;
  /** Any second point on the axis, further north. */
  towards: Point;
}

export interface Support {
  at: Point;
  /** Footprint for the boat to hit: across the bridge and along it, m. */
  across: number;
  along: number;
}

export interface Frame {
  origin: Point;
  /** Unit vector along the bridge, east/north. */
  u: Point;
  /** Unit vector across it, to the east side. */
  v: Point;
}

export function frame(axis: Axis): Frame {
  const de = axis.towards[0] - axis.origin[0];
  const dn = axis.towards[1] - axis.origin[1];
  const length = Math.hypot(de, dn);
  const u: Point = [de / length, dn / length];
  return { origin: axis.origin, u, v: [u[1], -u[0]] };
}

/** How far along the bridge a point is, m. */
export function alongOf(f: Frame, p: Point): number {
  return (p[0] - f.origin[0]) * f.u[0] + (p[1] - f.origin[1]) * f.u[1];
}

/** The east/north point at a distance along and across the bridge. */
export function pointAt(f: Frame, along: number, across = 0): Point {
  return [
    f.origin[0] + along * f.u[0] + across * f.v[0],
    f.origin[1] + along * f.u[1] + across * f.v[1],
  ];
}

/**
 * The Forth Bridge (1890): a cantilever railway bridge of three double
 * cantilevers on granite piers, joined by suspended spans, with lattice-girder
 * approach viaducts. Rails about 48 m above high water, towers 110 m.
 */
export const FORTH_BRIDGE = {
  axis: { origin: [-10038, 103], towards: [-10340, 1227] } as Axis,
  /** Ends of the approach viaducts. */
  ends: [[-9845, -617], [-10465, 1703]] as Point[],
  /** Centres of the Queensferry, Inchgarvie and Fife cantilevers. */
  cantilevers: [
    { at: [-10038, 103] as Point, piersAlong: 46 },
    { at: [-10189, 664] as Point, piersAlong: 82 },
    { at: [-10340, 1227] as Point, piersAlong: 46 },
  ],
  /** Each cantilever stands on four round granite piers this far apart across the bridge. */
  piersAcross: 36.6,
  pierDiameter: 15,
  arm: 207,
  railHeight: 48,
  towerHeight: 110,
  /** Granite piers of the approach viaducts. */
  approachPiers: [
    [-9977, -120], [-9964, -173], [-9951, -224], [-9938, -272], [-9924, -322], [-9912, -370],
    [-9898, -420], [-9886, -466], [-9872, -517], [-9859, -566],
    [-10400, 1450], [-10414, 1504], [-10427, 1553], [-10441, 1605], [-10453, 1654],
  ] as Point[],
  colour: 0x8e2c2a,
};

/**
 * The Forth Road Bridge (1964): a suspension bridge with a 1,006 m main span,
 * 408 m side spans and 156 m steel towers, and approach viaducts beyond.
 */
export const FORTH_ROAD_BRIDGE = {
  axis: { origin: [-11148, 217], towards: [-11121, 1222] } as Axis,
  ends: [[-11172, -632], [-11103, 1888]] as Point[],
  towers: [[-11148, 217], [-11121, 1222]] as Point[],
  /** Ends of the suspended side spans, where the cables come down to deck level. */
  sideSpanEnds: [[-11158, -193], [-11108, 1627]] as Point[],
  approachPiers: [
    [-11160, -243], [-11161, -287], [-11163, -329], [-11164, -368], [-11166, -409],
    [-11167, -445], [-11168, -483], [-11169, -521], [-11170, -558], [-11171, -584],
    [-11106, 1685], [-11105, 1733], [-11105, 1769], [-11104, 1815], [-11104, 1852],
  ] as Point[],
  towerHeight: 156,
  /** Between the two main cables, m. */
  cableSpacing: 23.8,
  colour: 0x9aa3a6,
};

/**
 * The Queensferry Crossing (2017): a cable-stayed bridge with three single
 * towers on the centre line and two 650 m main spans; the fans of stays from
 * neighbouring towers overlap in mid-span.
 */
export const QUEENSFERRY_CROSSING = {
  axis: { origin: [-11876, 480], towards: [-11443, 1705] } as Axis,
  ends: [[-12180, -405], [-11306, 2120]] as Point[],
  towers: [
    { at: [-11876, 480] as Point, height: 202 },
    { at: [-11661, 1090] as Point, height: 210 },
    { at: [-11443, 1705] as Point, height: 202 },
  ],
  approachPiers: [
    [-11948, 275], [-11982, 178], [-12011, 96], [-12041, 13], [-12070, -70], [-12099, -153],
    [-12130, -241], [-12157, -318], [-11367, 1918], [-11333, 2012],
  ] as Point[],
  colour: 0xc9cbc6,
};

/** A footprint the boat can't pass through: a rectangle along the bridge, or a circle when round. */
function footprint(f: Frame, at: Point, across: number, along: number, round = false): Structure {
  const s = alongOf(f, at);
  const w = (at[0] - f.origin[0]) * f.v[0] + (at[1] - f.origin[1]) * f.v[1];
  const points: [number, number][] = [];
  if (round) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * 2 * Math.PI;
      points.push(pointAt(f, s + (along / 2) * Math.cos(a), w + (across / 2) * Math.sin(a)));
    }
  } else {
    for (const [ds, dw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
      points.push(pointAt(f, s + (ds * along) / 2, w + (dw * across) / 2));
    }
  }
  return { kind: 'pier', area: true, points, height: 10, width: 0 };
}

/** Every pier and tower base standing in the water, for the boat to hit. */
export function bridgeObstacles(): Structure[] {
  const out: Structure[] = [];
  const fb = FORTH_BRIDGE;
  const ff = frame(fb.axis);
  for (const c of fb.cantilevers) {
    const s = alongOf(ff, c.at);
    for (const ds of [-1, 1]) {
      for (const dw of [-1, 1]) {
        const p = pointAt(ff, s + (ds * c.piersAlong) / 2, (dw * fb.piersAcross) / 2);
        out.push(footprint(ff, p, fb.pierDiameter, fb.pierDiameter, true));
      }
    }
  }
  for (const p of fb.approachPiers) out.push(footprint(ff, p, 14, 7));

  const fr = frame(FORTH_ROAD_BRIDGE.axis);
  for (const p of FORTH_ROAD_BRIDGE.towers) out.push(footprint(fr, p, 40, 14));
  for (const p of [...FORTH_ROAD_BRIDGE.sideSpanEnds, ...FORTH_ROAD_BRIDGE.approachPiers]) out.push(footprint(fr, p, 22, 5));

  const fq = frame(QUEENSFERRY_CROSSING.axis);
  for (const t of QUEENSFERRY_CROSSING.towers) out.push(footprint(fq, t.at, 34, 26));
  for (const p of QUEENSFERRY_CROSSING.approachPiers) out.push(footprint(fq, p, 24, 9));
  return out;
}

/** The decks as lines for the chart plotter. */
export function bridgeChartLines(): Structure[] {
  return [
    { kind: 'pier', area: false, points: FORTH_BRIDGE.ends, height: FORTH_BRIDGE.railHeight, width: 12 },
    { kind: 'pier', area: false, points: FORTH_ROAD_BRIDGE.ends, height: 50, width: 24 },
    { kind: 'pier', area: false, points: QUEENSFERRY_CROSSING.ends, height: 55, width: 40 },
  ];
}

/**
 * Whether a light hangs from one of the bridges rather than standing on a
 * tower: it is close under a deck, and high enough to be fixed to it (unlike
 * the beacon on Inchgarvie, under the Forth Bridge).
 */
export function hangsFromBridge(east: number, north: number, height: number): boolean {
  return bridgeChartLines().some(
    (deck) => height > deck.height - 20 && distanceToLine(deck.points, east, north) <= deck.width / 2 + 15,
  );
}
