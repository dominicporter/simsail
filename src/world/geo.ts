/**
 * Conversion between latitude/longitude and the simulator's flat east/north
 * metres around an origin. An equirectangular projection centred on the origin
 * is accurate to a few metres over a sailing area of tens of kilometres.
 */

const EARTH_RADIUS = 6371008.8;
const RAD = Math.PI / 180;

export interface LatLon {
  lat: number;
  lon: number;
}

export interface EastNorth {
  east: number;
  north: number;
}

export function toLocal(origin: LatLon, point: LatLon): EastNorth {
  return {
    east: (point.lon - origin.lon) * RAD * EARTH_RADIUS * Math.cos(origin.lat * RAD),
    north: (point.lat - origin.lat) * RAD * EARTH_RADIUS,
  };
}

export function toLatLon(origin: LatLon, point: EastNorth): LatLon {
  return {
    lat: origin.lat + point.north / (RAD * EARTH_RADIUS),
    lon: origin.lon + point.east / (RAD * EARTH_RADIUS * Math.cos(origin.lat * RAD)),
  };
}

/** e.g. 55°59.70′N 003°13.50′W, as on a chart plotter. */
export function formatLatLon({ lat, lon }: LatLon): string {
  const part = (value: number, width: number, pos: string, neg: string) => {
    const abs = Math.abs(value);
    const degrees = Math.floor(abs);
    const minutes = (abs - degrees) * 60;
    return `${String(degrees).padStart(width, '0')}°${minutes.toFixed(2).padStart(5, '0')}′${value >= 0 ? pos : neg}`;
  };
  return `${part(lat, 2, 'N', 'S')} ${part(lon, 3, 'E', 'W')}`;
}
