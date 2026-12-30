/**
 * Print a polar table for a boat: best speed through the water at each true
 * wind angle and speed, with the sheets optimised. Use it to compare the
 * model against real-world speeds while tuning.
 *
 *   npm run polars            (the first boat in the fleet)
 *   npm run polars -- janus   (a boat by id)
 */
import { fleetBoat } from '../src/boats/fleet';
import { optimiseTrim } from '../src/physics/steadyState';
import { DEG, KNOT } from '../src/physics/units';

const spec = fleetBoat(process.argv[2]).spec;
const windSpeeds = [6, 10, 14, 20];
const angles = [40, 50, 60, 75, 90, 110, 135, 150, 165, 180];

const pad = (s: string | number, n: number) => String(s).padStart(n);

console.log(`Polar for ${spec.name} (boat speed in knots, sheets optimised)\n`);
console.log(`${pad('TWA', 5)} | ${windSpeeds.map((w) => pad(`${w} kn`, 7)).join(' ')}`);
console.log(`${'-'.repeat(6)}+${'-'.repeat(windSpeeds.length * 8)}`);

const detailTws = 14;
const details: string[] = [];

for (const twa of angles) {
  const cells: string[] = [];
  for (const tws of windSpeeds) {
    const result = optimiseTrim(spec, tws * KNOT, twa * DEG);
    cells.push(pad((result.speed / KNOT).toFixed(2), 7));
    if (tws === detailTws) {
      details.push(
        `${pad(twa, 5)} | ${pad((result.speed / KNOT).toFixed(2), 6)} ${pad((result.leeway / DEG).toFixed(1), 7)} ` +
          `${pad((result.heel / DEG).toFixed(1), 6)} ${pad(result.mainSheet.toFixed(2), 6)} ${pad(result.jibSheet.toFixed(2), 6)} ` +
          `${pad((result.balancingRudder / DEG).toFixed(1), 8)}`,
      );
    }
  }
  console.log(`${pad(twa, 5)} | ${cells.join(' ')}`);
}

console.log(`\nDetail at ${detailTws} kn true wind`);
console.log(`${pad('TWA', 5)} | ${pad('speed', 6)} ${pad('leeway', 7)} ${pad('heel', 6)} ${pad('main', 6)} ${pad('jib', 6)} ${pad('helm°', 8)}`);
for (const line of details) console.log(line);
console.log('\nhelm° = rudder angle needed to hold course (positive = to starboard).');
