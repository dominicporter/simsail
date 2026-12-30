import type { BoatState } from '../physics/boat';
import { DEG, KNOT } from '../physics/units';
import type { Features, SeaMark, Structure } from '../world/features';
import { formatLatLon, toLatLon } from '../world/geo';
import { isLit, lightPhase, rhythm, type Rhythm } from '../world/lightRhythm';
import type { Terrain } from '../world/terrain';

const NAUTICAL_MILE = 1852;
/** Distance from the boat to the edge of the chart, nautical miles. */
export const RANGES = [0.125, 0.25, 0.5, 1, 2, 4, 8] as const;

/** Paper-chart colours: land buff, shallow water blue, deep water white. */
const LAND = [236, 220, 160];
const DEPTHS: { below: number; rgb: number[] }[] = [
  { below: 2, rgb: [126, 183, 226] },
  { below: 5, rgb: [158, 203, 236] },
  { below: 10, rgb: [196, 224, 244] },
  { below: 20, rgb: [224, 238, 249] },
  { below: Infinity, rgb: [246, 250, 253] },
];

/** Chart colour for a terrain height (negative is depth), as RGB. */
export function chartColour(height: number): number[] {
  if (height >= 0) return LAND;
  const depth = -height;
  return DEPTHS.find((d) => depth < d.below)!.rgb;
}

/**
 * Maps east/north metres to chart pixels around the boat, north-up or
 * course-up. A bearing b appears at screen angle b + rotation, clockwise from
 * straight up.
 */
export class ChartView {
  constructor(
    readonly centreEast: number,
    readonly centreNorth: number,
    /** Chart rotation: 0 for north-up, the boat's course for course-up, radians. */
    readonly rotation: number,
    readonly metresPerPixel: number,
    readonly size: number,
  ) {}

  toScreen(east: number, north: number): [number, number] {
    const dx = east - this.centreEast;
    const dy = north - this.centreNorth;
    const c = Math.cos(this.rotation);
    const s = Math.sin(this.rotation);
    const x = dx * c + dy * s;
    const y = dy * c - dx * s;
    return [this.size / 2 + x / this.metresPerPixel, this.size / 2 - y / this.metresPerPixel];
  }

  toWorld(px: number, py: number): [number, number] {
    const x = (px - this.size / 2) * this.metresPerPixel;
    const y = (this.size / 2 - py) * this.metresPerPixel;
    const c = Math.cos(this.rotation);
    const s = Math.sin(this.rotation);
    return [this.centreEast + x * c - y * s, this.centreNorth + x * s + y * c];
  }
}

const SIZE = 260;
const REDRAW_INTERVAL = 0.12;
const TRACK_SPACING = 10;
const TRACK_POINTS = 4000;
const MAGENTA = '#c0177f';

/** Course and speed over the ground: the same as through the water while there is no tide. */
export function overGround(state: BoatState): { sog: number; cog: number } {
  const east = state.u * Math.sin(state.heading) + state.v * Math.cos(state.heading);
  const north = state.u * Math.cos(state.heading) - state.v * Math.sin(state.heading);
  return { sog: Math.hypot(east, north), cog: Math.atan2(east, north) };
}

/**
 * A chart plotter: a chart centred on the boat drawn from the terrain and
 * OpenSeaMap features, with the boat, its track and course line, and the
 * usual readouts underneath.
 */
export class ChartPlotter {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly raster: HTMLCanvasElement;
  private readonly rasterCtx: CanvasRenderingContext2D;
  private readonly image: ImageData;
  private readonly fields: Record<string, HTMLElement> = {};
  private readonly panel: HTMLElement;
  private terrain: Terrain | null = null;
  private structures: Structure[] = [];
  private marks: { mark: SeaMark; rhythm?: Rhythm }[] = [];
  private track: [number, number][] = [];
  private rangeIndex = 3;
  private headUp = false;
  private sinceRedraw = Infinity;

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="panel chart">
        <div class="chart-head">
          <span data-c="mode"></span>
          <span data-c="range"></span>
          <span class="chart-buttons">
            <button type="button" data-c="out" title="Zoom out (−)">−</button>
            <button type="button" data-c="in" title="Zoom in (+)">+</button>
            <button type="button" data-c="orient" title="North-up / course-up (O)">⟳</button>
          </span>
        </div>
        <canvas></canvas>
        <dl class="chart-data">
          <dt>SOG</dt><dd data-c="sog"></dd>
          <dt>COG</dt><dd data-c="cog"></dd>
          <dt>Depth</dt><dd data-c="depth"></dd>
        </dl>
        <div class="chart-position" data-c="position"></div>
      </div>`;
    this.panel = root.querySelector('.chart')!;
    root.querySelectorAll<HTMLElement>('[data-c]').forEach((el) => (this.fields[el.dataset.c!] = el));
    this.fields.out!.addEventListener('click', () => this.zoom(1));
    this.fields.in!.addEventListener('click', () => this.zoom(-1));
    this.fields.orient!.addEventListener('click', () => this.toggleOrientation());

    this.canvas = root.querySelector('canvas')!;
    const dpr = Math.min(window.devicePixelRatio, 2);
    this.canvas.width = this.canvas.height = SIZE * dpr;
    this.canvas.style.width = this.canvas.style.height = `${SIZE}px`;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    this.raster = document.createElement('canvas');
    this.raster.width = this.raster.height = SIZE;
    this.rasterCtx = this.raster.getContext('2d')!;
    this.image = this.rasterCtx.createImageData(SIZE, SIZE);
  }

  setTerrain(terrain: Terrain): void {
    this.terrain = terrain;
    this.sinceRedraw = Infinity;
  }

  setFeatures(features: Features): void {
    this.structures = features.structures;
    this.marks = features.marks.map((mark) => ({ mark, rhythm: mark.light ? rhythm(mark.light) : undefined }));
    this.sinceRedraw = Infinity;
  }

  /** +1 zooms out (longer range), −1 zooms in. */
  zoom(step: number): void {
    this.rangeIndex = Math.max(0, Math.min(RANGES.length - 1, this.rangeIndex + step));
    this.sinceRedraw = Infinity;
  }

  toggleOrientation(): void {
    this.headUp = !this.headUp;
    this.sinceRedraw = Infinity;
  }

  toggleVisible(): void {
    this.panel.hidden = !this.panel.hidden;
  }

  /** Saved waypoints, drawn as named stars. */
  waypoints: readonly { name: string; east: number; north: number }[] = [];

  /** Where the anchor lies, to mark on the chart, or null when it is up. */
  anchor: { east: number; north: number } | null = null;

  clearTrack(): void {
    this.track = [];
  }

  update(state: BoatState, dt: number): void {
    const last = this.track[this.track.length - 1];
    if (!last || Math.hypot(state.east - last[0], state.north - last[1]) > TRACK_SPACING) {
      this.track.push([state.east, state.north]);
      if (this.track.length > TRACK_POINTS) this.track.shift();
    }
    this.sinceRedraw += dt;
    if (this.panel.hidden || this.sinceRedraw < REDRAW_INTERVAL) return;
    this.sinceRedraw = 0;

    const { sog, cog } = overGround(state);
    const range = RANGES[this.rangeIndex]!;
    // Course-up uses heading rather than COG so the chart doesn't swing about when stopped.
    const view = new ChartView(state.east, state.north, this.headUp ? -state.heading : 0, (range * NAUTICAL_MILE) / (SIZE / 2), SIZE);
    this.drawRaster(view);
    const ctx = this.ctx;
    ctx.drawImage(this.raster, 0, 0);
    this.drawStructures(view);
    this.drawRangeRing(view, range);
    this.drawTrack(view);
    this.drawMarks(view, state.time, range);
    this.drawWaypoints(view);
    this.drawAnchor(view);
    this.drawBoat(view, state, sog, cog);
    this.drawCompassRose(view, state.heading, sog > 0.1 ? cog : undefined);

    const f = this.fields;
    f.mode!.textContent = this.headUp ? 'Course up' : 'North up';
    f.range!.textContent = `${range < 1 ? range.toString().replace(/^0/, '') : range} nm`;
    f.sog!.textContent = `${(sog / KNOT).toFixed(1)} kn`;
    f.cog!.textContent = sog > 0.1 ? `${String(Math.round(((cog / DEG) % 360 + 360) % 360)).padStart(3, '0')}°` : '–';
    const depth = this.terrain ? -this.terrain.heightAt(state.east, state.north) : undefined;
    f.depth!.textContent = depth === undefined ? '–' : `${depth.toFixed(1)} m`;
    f.depth!.classList.toggle('shallow', depth !== undefined && depth < 3);
    f.position!.textContent = this.terrain ? formatLatLon(toLatLon(this.terrain.meta.origin, state)) : '–';
  }

  private drawRaster(view: ChartView): void {
    const data = this.image.data;
    for (let py = 0; py < SIZE; py++) {
      for (let px = 0; px < SIZE; px++) {
        const [e, n] = view.toWorld(px + 0.5, py + 0.5);
        const rgb = chartColour(this.terrain ? this.terrain.heightAt(e, n) : -100);
        const o = (py * SIZE + px) * 4;
        data[o] = rgb[0]!;
        data[o + 1] = rgb[1]!;
        data[o + 2] = rgb[2]!;
        data[o + 3] = 255;
      }
    }
    this.rasterCtx.putImageData(this.image, 0, 0);
  }

  private drawStructures(view: ChartView): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#7d766a';
    ctx.strokeStyle = '#7d766a';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of this.structures) {
      ctx.beginPath();
      s.points.forEach(([e, n], k) => {
        const [x, y] = view.toScreen(e, n);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      if (s.area) {
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.lineWidth = Math.max(1, s.width / view.metresPerPixel);
        ctx.stroke();
      }
    }
  }

  private drawRangeRing(view: ChartView, range: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = 'rgba(40, 60, 80, 0.35)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, (range * NAUTICAL_MILE) / 2 / view.metresPerPixel, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private drawTrack(view: ChartView): void {
    if (this.track.length < 2) return;
    const ctx = this.ctx;
    ctx.strokeStyle = '#d2541c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    this.track.forEach(([e, n], k) => {
      const [x, y] = view.toScreen(e, n);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }

  private drawMarks(view: ChartView, time: number, range: number): void {
    const ctx = this.ctx;
    const labels = range <= 1;
    ctx.font = '9px system-ui, sans-serif';
    for (const { mark, rhythm: r } of this.marks) {
      const [x, y] = view.toScreen(mark.east, mark.north);
      if (x < -10 || y < -10 || x > SIZE + 10 || y > SIZE + 10) continue;
      if (r) {
        // Light flare, solid while the light is on.
        const lit = isLit(r, time + lightPhase(mark.east, mark.north));
        ctx.fillStyle = lit ? MAGENTA : 'rgba(192, 23, 127, 0.35)';
        ctx.beginPath();
        ctx.ellipse(x + 4, y - 5, 2.5, 6, Math.PI / 5, 0, 2 * Math.PI);
        ctx.fill();
      }
      drawMarkSymbol(ctx, mark, x, y);
      if (labels && mark.name) {
        ctx.fillStyle = '#26323b';
        ctx.fillText(mark.name, x + 6, y + 9);
      }
    }
  }

  private drawWaypoints(view: ChartView): void {
    const ctx = this.ctx;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (const w of this.waypoints) {
      const [x, y] = view.toScreen(w.east, w.north);
      if (x < -20 || y < -20 || x > SIZE + 20 || y > SIZE + 20) continue;
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const r = k % 2 === 0 ? 7 : 3;
        const a = (k * Math.PI) / 5 - Math.PI / 2;
        if (k === 0) ctx.moveTo(x + r * Math.cos(a), y + r * Math.sin(a));
        else ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
      }
      ctx.closePath();
      ctx.fillStyle = '#d6309a';
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.fillText(w.name, x + 9, y);
    }
  }

  private drawAnchor(view: ChartView): void {
    if (!this.anchor) return;
    const [x, y] = view.toScreen(this.anchor.east, this.anchor.north);
    const ctx = this.ctx;
    ctx.fillStyle = '#111';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⚓', x, y);
  }

  private drawBoat(view: ChartView, state: BoatState, sog: number, cog: number): void {
    const ctx = this.ctx;
    const [x, y] = view.toScreen(state.east, state.north);
    // Course line: where the boat will be in 6 minutes.
    const ahead = sog * 360;
    const [cx, cy] = view.toScreen(state.east + ahead * Math.sin(cog), state.north + ahead * Math.cos(cog));
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(cx, cy);
    ctx.stroke();

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(state.heading + view.rotation);
    ctx.fillStyle = '#e03a2f';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }

  /**
   * Compass rose round the edge of the chart: degree ticks, cardinal points
   * and bearings every 30°, with markers for heading (red) and COG (black).
   * It turns with the chart in course-up, so north is always where N is.
   */
  private drawCompassRose(view: ChartView, heading: number, cog: number | undefined): void {
    const ctx = this.ctx;
    const centre = SIZE / 2;
    const outer = centre - 2;
    // Screen angle of a bearing, clockwise from straight up.
    const screenAngle = (bearing: number) => bearing + view.rotation;
    const at = (bearing: number, radius: number): [number, number] => {
      const a = screenAngle(bearing);
      return [centre + radius * Math.sin(a), centre - radius * Math.cos(a)];
    };

    ctx.fillStyle = 'rgba(20, 34, 46, 0.55)';
    ctx.beginPath();
    ctx.arc(centre, centre, outer, 0, 2 * Math.PI);
    ctx.arc(centre, centre, outer - 16, 0, 2 * Math.PI, true);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let deg = 0; deg < 360; deg += 5) {
      const b = deg * DEG;
      const length = deg % 30 === 0 ? 5 : deg % 10 === 0 ? 3.5 : 2;
      const [x0, y0] = at(b, outer);
      const [x1, y1] = at(b, outer - length);
      ctx.lineWidth = deg % 30 === 0 ? 1.2 : 0.8;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      if (deg % 30 === 0) {
        const cardinal = ({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' } as Record<number, string>)[deg];
        ctx.font = cardinal ? 'bold 10px system-ui, sans-serif' : '7.5px system-ui, sans-serif';
        ctx.fillStyle = deg === 0 ? '#ff6b5a' : '#fff';
        const [lx, ly] = at(b, outer - 10.5);
        ctx.fillText(cardinal ?? String(deg).padStart(3, '0'), lx, ly);
      }
    }
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';

    const marker = (bearing: number, colour: string) => {
      const [tx, ty] = at(bearing, outer - 16);
      const a = screenAngle(bearing);
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(a);
      ctx.fillStyle = colour;
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 1);
      ctx.lineTo(-4, 8);
      ctx.lineTo(4, 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    };
    if (cog !== undefined) marker(cog, '#111');
    marker(heading, '#e03a2f');
  }
}

const SYMBOL_COLOUR: Record<string, string> = {
  red: '#d22b1f',
  green: '#1c8c3a',
  yellow: '#f2c414',
  black: '#1a1a1a',
  white: '#ffffff',
  orange: '#f07b1a',
};

/** Simplified chart symbols: cans as squares, cones as triangles, pillars as tall shapes, beacons as posts. */
function drawMarkSymbol(ctx: CanvasRenderingContext2D, mark: SeaMark, x: number, y: number): void {
  const colours = mark.colours.length ? mark.colours : defaultColours(mark);
  const fill = (k: number) => SYMBOL_COLOUR[colours[k % colours.length]!] ?? '#888';
  ctx.strokeStyle = '#222';
  ctx.lineWidth = 0.8;
  if (mark.type.startsWith('light_')) {
    ctx.fillStyle = MAGENTA;
    ctx.beginPath();
    ctx.arc(x, y, 1.8, 0, 2 * Math.PI);
    ctx.fill();
    return;
  }
  if (mark.type.startsWith('beacon_')) {
    ctx.fillStyle = fill(0);
    ctx.fillRect(x - 1.5, y - 8, 3, 8);
    ctx.strokeRect(x - 1.5, y - 8, 3, 8);
    return;
  }
  if (mark.type === 'mooring') {
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x, y, 2, 0, 2 * Math.PI);
    ctx.fill();
    ctx.stroke();
    return;
  }
  const shape = mark.shape ?? (mark.category === 'starboard' ? 'conical' : mark.category === 'port' ? 'can' : 'pillar');
  ctx.beginPath();
  if (shape === 'conical') {
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x + 4, y);
    ctx.lineTo(x - 4, y);
  } else if (shape === 'can') {
    ctx.rect(x - 3.5, y - 6, 7, 6);
  } else if (shape === 'spherical') {
    ctx.arc(x, y - 3.5, 3.5, 0, 2 * Math.PI);
  } else {
    ctx.moveTo(x - 4, y);
    ctx.lineTo(x - 2, y - 9);
    ctx.lineTo(x + 2, y - 9);
    ctx.lineTo(x + 4, y);
  }
  ctx.closePath();
  if (colours.length > 1) {
    // Bands top to bottom, clipped to the symbol.
    ctx.save();
    ctx.clip();
    const top = y - 9;
    const band = 9 / colours.length;
    colours.forEach((_, k) => {
      ctx.fillStyle = fill(k);
      ctx.fillRect(x - 5, top + k * band, 10, band + 0.5);
    });
    ctx.restore();
  } else {
    ctx.fillStyle = fill(0);
    ctx.fill();
  }
  ctx.stroke();
  // Position circle at the base, as on a chart.
  ctx.beginPath();
  ctx.arc(x, y, 1.2, 0, 2 * Math.PI);
  ctx.stroke();
}

function defaultColours(mark: SeaMark): string[] {
  if (mark.category === 'port') return ['red'];
  if (mark.category === 'starboard') return ['green'];
  if (mark.type.includes('cardinal')) return ['yellow', 'black'];
  if (mark.type.includes('special')) return ['yellow'];
  return ['white'];
}
