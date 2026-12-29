/** Metres per second in one knot. */
export const KNOT = 1852 / 3600;
/** Radians in one degree. */
export const DEG = Math.PI / 180;

export const GRAVITY = 9.81;
/** Air density at sea level, 15 °C (kg/m³). */
export const RHO_AIR = 1.225;
/** Seawater density (kg/m³). */
export const RHO_SEAWATER = 1025;
/** Kinematic viscosity of seawater at 15 °C (m²/s). */
export const NU_SEAWATER = 1.19e-6;

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Wrap an angle to (-π, π]. */
export function wrapPi(angle: number): number {
  const twoPi = 2 * Math.PI;
  const wrapped = ((((angle + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  return wrapped === -Math.PI ? Math.PI : wrapped;
}

/** Wrap an angle to [0, 2π). */
export function wrapTwoPi(angle: number): number {
  const twoPi = 2 * Math.PI;
  return ((angle % twoPi) + twoPi) % twoPi;
}
