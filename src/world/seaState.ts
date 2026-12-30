import { GRAVITY } from '../physics/units';

/**
 * Wind-driven sea. The wind speed and the fetch (how far it has blown over open
 * water) set the significant wave height and peak period through the standard
 * fetch-limited growth curves, capped at a fully developed sea. A JONSWAP
 * spectrum shares that energy among a fixed set of wave components, spread
 * about the downwind direction so the crests are short and cross each other.
 *
 * The waves drive the look of the sea and the boat's pitch, roll and heave; the
 * sailing physics still treats the water as flat.
 */

export interface WindSea {
  /** Significant wave height (the mean of the highest third), m. */
  height: number;
  /** Period of the most energetic waves, s. */
  peakPeriod: number;
}

/**
 * Fetch-limited deep-water growth (JONSWAP, as used in the Shore Protection
 * Manual): gHs/U² = 0.0016·√(gF/U²) and gTp/U = 0.286·(gF/U²)^⅓, no more than
 * the fully developed Pierson–Moskowitz sea (gHs/U² = 0.243, gTp/U = 8.13).
 */
export function windSea(windSpeed: number, fetch: number): WindSea {
  if (windSpeed <= 0 || fetch <= 0) return { height: 0, peakPeriod: 0 };
  const u2 = windSpeed * windSpeed;
  const reach = (GRAVITY * fetch) / u2;
  const height = (Math.min(0.0016 * Math.sqrt(reach), 0.243) * u2) / GRAVITY;
  const peakPeriod = (Math.min(0.286 * Math.cbrt(reach), 8.13) * windSpeed) / GRAVITY;
  return { height, peakPeriod };
}

/** Where the land is, and how far the charted area reaches. */
export interface Coast {
  heightAt(east: number, north: number): number;
  /** Whether the position is inside the area the coastline data covers. */
  covers(east: number, north: number): boolean;
}

/** Fetch beyond the charted area, where the open sea is assumed to run on. */
export const OPEN_SEA_FETCH = 300_000;
const FETCH_STEP = 100;

/** Open water upwind along one bearing (clockwise from north), m. */
export function fetchAlong(coast: Coast, east: number, north: number, bearing: number): number {
  const dx = Math.sin(bearing);
  const dy = Math.cos(bearing);
  for (let distance = FETCH_STEP; distance < OPEN_SEA_FETCH; distance += FETCH_STEP) {
    const e = east + dx * distance;
    const n = north + dy * distance;
    if (!coast.covers(e, n)) return OPEN_SEA_FETCH;
    if (coast.heightAt(e, n) > 0) return distance;
  }
  return OPEN_SEA_FETCH;
}

/**
 * Effective fetch: the upwind distance to land averaged over radials within 45°
 * of the wind, weighted by cos²/cos as in the Shore Protection Manual, so a
 * narrow gap between headlands doesn't count as open sea.
 */
export function effectiveFetch(coast: Coast, east: number, north: number, windFrom: number): number {
  let weighted = 0;
  let weights = 0;
  for (let offset = -42; offset <= 42; offset += 6) {
    const angle = (offset * Math.PI) / 180;
    const c = Math.cos(angle);
    weighted += fetchAlong(coast, east, north, windFrom + angle) * c * c;
    weights += c;
  }
  return weighted / weights;
}

/** JONSWAP spectral density (any scale; it is normalised to the wave height). */
function jonswap(frequency: number, peakFrequency: number): number {
  const ratio = peakFrequency / frequency;
  const sigma = frequency <= peakFrequency ? 0.07 : 0.09;
  const peakedness = Math.pow(3.3, Math.exp(-((frequency - peakFrequency) ** 2) / (2 * sigma * sigma * peakFrequency * peakFrequency)));
  return Math.pow(frequency, -5) * Math.exp(-1.25 * ratio ** 4) * peakedness;
}

const TAU = 2 * Math.PI;

/** Wave component frequencies, Hz: from 14 s swell to 1.5 m ripples, evenly spaced on a log scale. */
const LOWEST_FREQUENCY = 0.07;
const HIGHEST_FREQUENCY = 1.0;
export const WAVE_COUNT = 16;
const FREQUENCIES = Array.from(
  { length: WAVE_COUNT },
  (_, i) => LOWEST_FREQUENCY * Math.pow(HIGHEST_FREQUENCY / LOWEST_FREQUENCY, i / (WAVE_COUNT - 1)),
);
/** Each component's heading off the mean wave direction, degrees: short-crested, crossing seas. */
const SPREAD = [0, 24, -20, 34, -30, 10, -40, 16, -12, 44, -34, 22, -16, 30, -26, 6];
/** No component steeper than this (wave slope k·a), so crests stay rounded. */
const MAX_STEEPNESS = 0.22;
/** How long the sea takes to settle to a change in the wind, s (simulation time). */
const RESPONSE_TIME = 40;
/** Light airs below this leave the water glassy apart from cat's paws, m/s. */
const RIPPLE_WIND = 6;

export interface WaveSample {
  height: number;
  /** Surface slope, d(height)/dx and d(height)/dz in the scene's x (east) and z (south). */
  slopeX: number;
  slopeZ: number;
}

export class SeaState {
  /** Per component: amplitude (m), wavenumber (rad/m), phase (rad) and direction of travel in scene x–z. */
  readonly amplitude = new Float64Array(WAVE_COUNT);
  readonly wavenumber = Float64Array.from(FREQUENCIES, (f) => (2 * Math.PI * f) ** 2 / GRAVITY);
  readonly phase = Float64Array.from({ length: WAVE_COUNT }, (_, i) => (i * 2.39996) % TAU);
  readonly dirX = new Float64Array(WAVE_COUNT);
  readonly dirZ = new Float64Array(WAVE_COUNT);

  /** The sea as it is now, easing towards the target set by the wind. */
  height = 0;
  peakPeriod = 0;
  /** Mean direction the waves travel towards, clockwise from north, radians. */
  heading = 0;
  /** Whitecap coverage (0–1, scaled for visibility) and ripple strength (0–1), from the wind. */
  whitecaps = 0;
  ripples = 0.2;
  /** How far the water moves towards each crest, kept small enough that crests never fold over (0–1). */
  chop = 0;
  windSpeed = 0;
  fetch = 0;

  private target: WindSea = { height: 0, peakPeriod: 0 };
  private targetHeading = 0;
  private lastTime: number | null = null;

  constructor() {
    this.updateComponents(0, 0);
  }

  /** Wind speed (m/s), the direction it blows from (radians) and the fetch upwind (m). */
  setWind(windSpeed: number, windFrom: number, fetch: number): void {
    this.windSpeed = windSpeed;
    this.fetch = fetch;
    this.target = windSea(windSpeed, fetch);
    this.targetHeading = windFrom + Math.PI;
    // Whitecaps start around Force 3 and cover more of the sea as it rises.
    this.whitecaps = Math.min(Math.max((windSpeed - 4) / 14, 0), 1);
    this.ripples = 0.15 + 0.85 * Math.min(windSpeed / RIPPLE_WIND, 1);
  }

  /** Jump straight to the sea the current wind would build. */
  settle(): void {
    this.height = this.target.height;
    this.peakPeriod = this.target.peakPeriod;
    this.heading = this.targetHeading;
  }

  /**
   * Move the sea on to simulation time `time`. The waves keep their phase at
   * (anchorX, anchorZ), normally the boat, as the wave direction swings round.
   */
  advance(time: number, anchorX: number, anchorZ: number): void {
    const dt = this.lastTime === null || time < this.lastTime ? 0 : time - this.lastTime;
    this.lastTime = time;
    const ease = 1 - Math.exp(-dt / RESPONSE_TIME);
    this.height += (this.target.height - this.height) * ease;
    this.peakPeriod += (this.target.peakPeriod - this.peakPeriod) * ease;
    const turn = Math.atan2(Math.sin(this.targetHeading - this.heading), Math.cos(this.targetHeading - this.heading));
    this.heading += turn * ease;

    for (let i = 0; i < WAVE_COUNT; i++) {
      const k = this.wavenumber[i]!;
      this.phase[i] = this.phase[i]! + Math.sqrt(GRAVITY * k) * dt;
    }
    this.updateComponents(anchorX, anchorZ);
  }

  private updateComponents(anchorX: number, anchorZ: number): void {
    const peakFrequency = this.peakPeriod > 0 ? 1 / this.peakPeriod : 0;
    // Energy in each band, integrated across it, then scaled so the variance is (Hs/4)².
    const energy = FREQUENCIES.map((f, i) => {
      if (peakFrequency === 0) return 0;
      const lower = i === 0 ? f / 1.1 : Math.sqrt(f * FREQUENCIES[i - 1]!);
      const upper = i === WAVE_COUNT - 1 ? f * 1.1 : Math.sqrt(f * FREQUENCIES[i + 1]!);
      let sum = 0;
      for (let s = 0; s < 8; s++) sum += jonswap(lower + ((s + 0.5) * (upper - lower)) / 8, peakFrequency);
      return (sum * (upper - lower)) / 8;
    });
    const total = energy.reduce((a, b) => a + b, 0);
    const variance = (this.height / 4) ** 2;
    let steepness = 0;

    for (let i = 0; i < WAVE_COUNT; i++) {
      const k = this.wavenumber[i]!;
      const amplitude = total > 0 ? Math.sqrt((2 * variance * energy[i]!) / total) : 0;
      this.amplitude[i] = Math.min(amplitude, MAX_STEEPNESS / k);
      steepness += k * this.amplitude[i]!;

      // Bearing to scene axes: x east, z south.
      const bearing = this.heading + (SPREAD[i]! * Math.PI) / 180;
      const dirX = Math.sin(bearing);
      const dirZ = -Math.cos(bearing);
      // Keep the wave's phase where the boat is, so it doesn't jump as the direction turns.
      const kept = this.phase[i]! + k * ((dirX - this.dirX[i]!) * anchorX + (dirZ - this.dirZ[i]!) * anchorZ);
      this.phase[i] = ((kept % TAU) + TAU) % TAU;
      this.dirX[i] = dirX;
      this.dirZ[i] = dirZ;
    }
    this.chop = steepness > 0 ? Math.min(1, 0.8 / steepness) : 0;
  }

  sample(x: number, z: number): WaveSample {
    let height = 0;
    let slopeX = 0;
    let slopeZ = 0;
    for (let i = 0; i < WAVE_COUNT; i++) {
      const a = this.amplitude[i]!;
      if (a === 0) continue;
      const k = this.wavenumber[i]!;
      const theta = k * (this.dirX[i]! * x + this.dirZ[i]! * z) - this.phase[i]!;
      height += a * Math.sin(theta);
      const c = a * k * Math.cos(theta);
      slopeX += c * this.dirX[i]!;
      slopeZ += c * this.dirZ[i]!;
    }
    return { height, slopeX, slopeZ };
  }
}
