import type { Autopilot, AutopilotMode } from '../physics/autopilot';
import type { BoatState, Controls, Telemetry } from '../physics/boat';
import { DEG, KNOT } from '../physics/units';

const deg = (rad: number) => rad / DEG;
const knots = (ms: number) => ms / KNOT;

function side(angle: number): string {
  if (Math.abs(angle) < 0.5 * DEG) return '';
  return angle > 0 ? ' S' : ' P';
}

function bearing(rad: number): string {
  return `${String(Math.round((deg(rad) + 360) % 360)).padStart(3, '0')}°`;
}

/** On-screen instruments and the wind dial. */
export class Hud {
  private readonly fields: Record<string, HTMLElement> = {};
  private readonly bars: Record<string, HTMLElement> = {};
  private readonly dialTrue: SVGElement;
  private readonly dialApparent: SVGElement;
  private readonly dialRudder: SVGElement;
  private readonly banner: HTMLElement;

  /** Whether the boat's staysail is on a furler (rolled in and out rather than hoisted). */
  staysailFurls = false;

  private notice = '';
  private noticeUntil = 0;

  /** Show a short message in the banner for a few seconds. */
  notify(message: string, seconds = 3): void {
    this.notice = message;
    this.noticeUntil = performance.now() + seconds * 1000;
  }

  constructor(root: HTMLElement) {
    root.innerHTML = `
      <div class="panel instruments">
        <div class="big"><span data-f="speed">0.0</span><small>kn</small></div>
        <div class="label" data-f="speedLabel">Boat speed</div>
        <dl>
          <dt class="minor">Position</dt><dd class="minor" data-f="position"></dd>
          <dt>Heading</dt><dd data-f="heading"></dd>
          <dt>True wind</dt><dd data-f="tw"></dd>
          <dt>TWA</dt><dd data-f="twa"></dd>
          <dt class="minor">Apparent</dt><dd class="minor" data-f="aw"></dd>
          <dt>VMG</dt><dd data-f="vmg"></dd>
          <dt class="minor">Leeway</dt><dd class="minor" data-f="leeway"></dd>
          <dt class="minor">Heel</dt><dd class="minor" data-f="heel"></dd>
          <dt>Rudder</dt><dd data-f="rudder"></dd>
          <dt class="minor">Waves</dt><dd class="minor" data-f="sea"></dd>
        </dl>
      </div>
      <div class="panel dial">
        <svg viewBox="-60 -60 120 120" aria-label="Wind dial">
          <circle r="54" class="ring"/>
          <path d="M0,-30 C9,-14 9,14 7,30 L-7,30 C-9,14 -9,-14 0,-30Z" class="hull"/>
          <g data-d="rudder"><line x1="0" y1="30" x2="0" y2="40" class="rudderline"/></g>
          <g data-d="true"><line x1="0" y1="-54" x2="0" y2="-36" class="truewind"/><path d="M0,-34 l-5,-8 h10z" class="truewind-head"/></g>
          <g data-d="apparent"><line x1="0" y1="-54" x2="0" y2="-40" class="appwind"/><path d="M0,-38 l-4,-7 h8z" class="appwind-head"/></g>
        </svg>
        <div class="legend"><span class="t">True</span> <span class="a">Apparent</span></div>
      </div>
      <div class="panel sails">
        <div class="row"><span>Main</span><div class="bar"><i data-b="mainHoist"></i></div><em data-f="mainState"></em></div>
        <div class="row"><span>Mainsheet</span><div class="bar"><i data-b="mainSheet"></i></div><em data-f="mainSheet"></em></div>
        <div class="row"><span>Genoa</span><div class="bar"><i data-b="jibHoist"></i></div><em data-f="jibState"></em></div>
        <div class="row"><span>Genoa sheet</span><div class="bar"><i data-b="jibSheet"></i></div><em data-f="jibSheet"></em></div>
        <div class="row" data-staysail><span>Staysail</span><div class="bar"><i data-b="staysailHoist"></i></div><em data-f="staysailState"></em></div>
        <div class="row" data-staysail><span>Staysail sheet</span><div class="bar"><i data-b="staysailSheet"></i></div><em data-f="staysailSheet"></em></div>
        <div class="row"><span>Anchor</span><div class="bar"><i data-b="anchor"></i></div><em data-f="anchorState"></em></div>
      </div>
      <div class="banner" data-f="banner" hidden></div>
    `;
    root.querySelectorAll<HTMLElement>('[data-f]').forEach((el) => (this.fields[el.dataset.f!] = el));
    root.querySelectorAll<HTMLElement>('[data-b]').forEach((el) => (this.bars[el.dataset.b!] = el));
    this.dialTrue = root.querySelector('[data-d="true"]')!;
    this.dialApparent = root.querySelector('[data-d="apparent"]')!;
    this.dialRudder = root.querySelector('[data-d="rudder"]')!;
    this.banner = this.fields.banner!;
  }

  update(
    state: BoatState,
    controls: Controls,
    t: Telemetry,
    paused: boolean,
    pilot: Autopilot,
    pilotMode: Exclude<AutopilotMode, 'off'>,
    place: { position: string; aground: boolean; sea: string },
    anchor: { rode: number; holding: number; dragging: boolean } | null = null,
  ): void {
    this.updatePilot(pilot, pilotMode);
    const f = this.fields;
    f.position!.textContent = place.position || '–';
    f.sea!.textContent = place.sea;
    f.speed!.textContent = knots(t.boatSpeed).toFixed(1);
    f.speedLabel!.textContent = state.u < -0.05 ? 'Boat speed (going astern)' : 'Boat speed';
    f.heading!.textContent = bearing(state.heading);
    f.tw!.textContent = `${knots(t.tws).toFixed(1)} kn from ${bearing(t.twd)}`;
    f.twa!.textContent = `${Math.abs(deg(t.twa)).toFixed(0)}°${side(t.twa)}`;
    f.aw!.textContent = `${knots(t.aws).toFixed(1)} kn at ${Math.abs(deg(t.awa)).toFixed(0)}°${side(t.awa)}`;
    // Like real instruments: speed made good towards the wind when heading upwind, away from it downwind.
    f.vmg!.textContent = `${Math.abs(knots(t.vmg)).toFixed(1)} kn ${t.vmg >= 0 ? 'upwind' : 'downwind'}`;
    // Measured from the direction of travel, so sternway reads as a small drift, not ~180°.
    const drift = Math.abs(t.leeway) > Math.PI / 2 ? Math.PI - Math.abs(t.leeway) : Math.abs(t.leeway);
    f.leeway!.textContent = `${deg(drift).toFixed(1)}°`;
    f.heel!.textContent = `${Math.abs(deg(t.heel)).toFixed(1)}°${side(t.heel)}${t.hullsImmersed < 1.99 ? ' (flying a hull!)' : ''}`;
    f.rudder!.textContent = `${Math.abs(deg(t.rudder)).toFixed(0)}°${side(t.rudder)}`;

    const mainState = () => {
      if (state.mainHoist < 0.01 && controls.mainHoist === 0) return 'down';
      if (state.mainHoist < controls.mainHoist) return 'hoisting';
      if (state.mainHoist > controls.mainHoist) return 'lowering';
      if (state.mainReef !== controls.mainReef) return state.mainReef < controls.mainReef ? 'reefing' : 'shaking out';
      if (t.main.luffing) return 'luffing';
      return controls.mainReef > 0 ? `reef ${controls.mainReef}` : 'full';
    };
    const jibState = () => {
      if (state.jibHoist < 0.01 && controls.jibHoist === 0) return 'furled';
      if (Math.abs(state.jibHoist - controls.jibHoist) > 0.01) return state.jibHoist < controls.jibHoist ? 'unrolling' : 'rolling in';
      if (controls.jibBacked) return Math.sign(t.awa) === state.jibSide ? 'backed' : 'held (B)';
      if (t.jib.luffing) return 'luffing';
      if (t.jibBlanketed > 0.2) return 'blanketed';
      return state.jibHoist > 0.99 ? 'full' : `${Math.round(state.jibHoist * 100)}% out`;
    };
    const staysailTarget = controls.staysailHoist ?? 0;
    const staysailState = () => {
      const furls = this.staysailFurls;
      if (state.staysailHoist < 0.01 && staysailTarget === 0) return furls ? 'furled' : 'down';
      if (state.staysailHoist < staysailTarget) return furls ? 'unrolling' : 'hoisting';
      if (state.staysailHoist > staysailTarget) return furls ? 'rolling in' : 'lowering';
      if (t.staysail.luffing) return 'luffing';
      return furls ? 'full' : 'up';
    };
    f.staysailState!.textContent = staysailState();
    f.staysailSheet!.textContent = state.staysailHoist > 0.01 ? `${Math.abs(deg(t.staysail.sheetAngle)).toFixed(0)}° out` : '–';
    this.bars.staysailHoist!.style.width = `${state.staysailHoist * 100}%`;
    this.bars.staysailSheet!.style.width = `${(controls.staysailSheet ?? 0.5) * 100}%`;
    f.mainState!.textContent = mainState();
    f.jibState!.textContent = jibState();
    f.mainSheet!.textContent = `${Math.abs(deg(t.main.sheetAngle)).toFixed(0)}° out`;
    f.jibSheet!.textContent = `${Math.abs(deg(t.jib.sheetAngle)).toFixed(0)}° out`;
    this.bars.mainHoist!.style.width = `${state.mainHoist * 100}%`;
    this.bars.jibHoist!.style.width = `${state.jibHoist * 100}%`;
    // Sheet bars show how far each sheet is eased.
    this.bars.mainSheet!.style.width = `${controls.mainSheet * 100}%`;
    this.bars.jibSheet!.style.width = `${controls.jibSheet * 100}%`;

    this.dialTrue.setAttribute('transform', `rotate(${deg(t.twa)})`);
    this.dialApparent.setAttribute('transform', `rotate(${deg(t.awa)})`);
    this.dialRudder.setAttribute('transform', `rotate(${-deg(t.rudder)} 0 30)`);

    const tension = t.anchor?.tension ?? 0;
    f.anchorState!.textContent = !anchor ? 'up' : anchor.dragging ? 'dragging!' : `${anchor.rode.toFixed(0)} m out`;
    f.anchorState!.classList.toggle('warn', anchor?.dragging === true);
    this.bars.anchor!.style.width = anchor ? `${Math.min(100, (tension / anchor.holding) * 100)}%` : '0%';

    const notice = performance.now() < this.noticeUntil ? this.notice : '';
    const message = t.capsized
      ? 'Capsized. Press R to reset.'
      : place.aground
        ? 'Aground or against a harbour wall. Sail or back off, or press R to reset.'
        : notice
          ? notice
          : paused
            ? 'Paused'
            : '';
    this.banner.hidden = message === '';
    this.banner.textContent = message;
  }

  private updatePilot(pilot: Autopilot, mode: Exclude<AutopilotMode, 'off'>): void {
    const toggle = document.getElementById('pilot-toggle');
    const modeButton = document.getElementById('pilot-mode');
    const target = document.getElementById('pilot-target');
    if (!toggle || !modeButton || !target) return;
    const engaged = pilot.mode !== 'off';
    toggle.textContent = engaged ? 'Standby' : 'Engage';
    toggle.classList.toggle('on', engaged);
    modeButton.textContent = mode === 'compass' ? 'Compass' : 'Wind angle';
    if (!engaged) target.textContent = 'Standby';
    else if (pilot.mode === 'compass') target.textContent = `Heading ${bearing(pilot.target)}`;
    else target.textContent = `Wind ${Math.abs(deg(pilot.target)).toFixed(0)}°${side(pilot.target)} apparent`;
  }
}
