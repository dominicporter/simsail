import { GRAVITY } from '../physics/units';

/**
 * Visual swell. For now the waves only affect how the scene looks and how the
 * boat bobs; the physics treats the sea as flat. The same numbers drive the
 * ocean shader and the boat's motion so the two stay in step.
 */
export interface WaveComponent {
  amplitude: number;
  wavelength: number;
  /** Direction of travel in the scene's x–z plane, radians. */
  direction: number;
  phase: number;
}

export const WAVES: readonly WaveComponent[] = [
  { amplitude: 0.35, wavelength: 42, direction: 0.3, phase: 0 },
  { amplitude: 0.22, wavelength: 23, direction: 0.9, phase: 1.7 },
  { amplitude: 0.12, wavelength: 11, direction: -0.4, phase: 4.1 },
  { amplitude: 0.06, wavelength: 5.5, direction: 1.6, phase: 2.3 },
];

interface PreparedWave {
  amplitude: number;
  k: number;
  omega: number;
  dx: number;
  dz: number;
  phase: number;
}

/** Deep-water dispersion: ω² = g·k. */
export const PREPARED_WAVES: readonly PreparedWave[] = WAVES.map((w) => {
  const k = (2 * Math.PI) / w.wavelength;
  return {
    amplitude: w.amplitude,
    k,
    omega: Math.sqrt(GRAVITY * k),
    dx: Math.cos(w.direction),
    dz: Math.sin(w.direction),
    phase: w.phase,
  };
});

export interface WaveSample {
  height: number;
  /** Surface slope, d(height)/dx and d(height)/dz. */
  slopeX: number;
  slopeZ: number;
}

export function sampleWaves(x: number, z: number, time: number): WaveSample {
  let height = 0;
  let slopeX = 0;
  let slopeZ = 0;
  for (const w of PREPARED_WAVES) {
    const theta = w.k * (w.dx * x + w.dz * z) - w.omega * time + w.phase;
    height += w.amplitude * Math.sin(theta);
    const c = w.amplitude * w.k * Math.cos(theta);
    slopeX += c * w.dx;
    slopeZ += c * w.dz;
  }
  return { height, slopeX, slopeZ };
}
