import type { Light } from './features';

/** When a light is on during one repeat of its pattern. */
export interface Rhythm {
  period: number;
  /** [start, end) seconds within the period. */
  on: [number, number][];
}

const FLASH = 0.5;
const LONG_FLASH = 2;
/** Dark time between flashes of a group. */
const FLASH_GAP = 1;
const QUICK = 1;
const VERY_QUICK = 0.5;
const ECLIPSE = 1;

function flashes(count: number, length: number, spacing: number, start = 0): [number, number][] {
  return Array.from({ length: count }, (_, k): [number, number] => [start + k * spacing, start + k * spacing + length]);
}

/**
 * The light's pattern from its chart character, e.g. Fl(2) 10s is two
 * half-second flashes then darkness, repeating every 10 s. Flash lengths
 * aren't in the data, so typical values are used.
 */
export function rhythm(light: Light): Rhythm {
  const character = light.character.replace(/\s/g, '');
  const group = light.group && light.group > 0 ? light.group : 1;
  let on: [number, number][];
  let period = light.period;

  if (character === 'F' || character === '') {
    return { period: 1, on: [[0, 1]] };
  } else if (character === 'Iso') {
    period ??= 4;
    on = [[0, period / 2]];
  } else if (character === 'Oc') {
    // On except for `group` short eclipses at the start.
    period ??= 4;
    on = [];
    for (let k = 0; k < group; k++) on.push([k * 2 * ECLIPSE + ECLIPSE, (k + 1) * 2 * ECLIPSE]);
    on[on.length - 1]![1] = period;
  } else if (/^V?Q\+LFl$/.test(character)) {
    const cycle = character.startsWith('VQ') ? VERY_QUICK : QUICK;
    on = flashes(group, cycle * 0.4, cycle);
    on.push([group * cycle + 0.5, group * cycle + 0.5 + LONG_FLASH]);
  } else if (/^V?Q$/.test(character)) {
    const cycle = character === 'VQ' ? VERY_QUICK : QUICK;
    if (!light.group) return { period: cycle, on: [[0, cycle * 0.4]] };
    on = flashes(group, cycle * 0.4, cycle);
  } else {
    // Fl, LFl, and anything unrecognised (e.g. Morse) as flashes.
    const length = character === 'LFl' ? LONG_FLASH : FLASH;
    on = flashes(group, length, length + FLASH_GAP);
  }

  const end = on[on.length - 1]![1];
  return { period: Math.max(period ?? end + 3, end + 0.5), on };
}

/** A fixed 0–100 s offset per light from its position, so lights don't all flash in step. */
export function lightPhase(east: number, north: number): number {
  const s = Math.sin(east * 12.9898 + north * 78.233) * 43758.5453;
  return (s - Math.floor(s)) * 100;
}

export function isLit(r: Rhythm, time: number): boolean {
  const t = ((time % r.period) + r.period) % r.period;
  return r.on.some(([start, end]) => t >= start && t < end);
}
