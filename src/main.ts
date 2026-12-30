import {
  dragAnchor,
  holdingPower,
  hookPosition,
  MAX_ANCHOR_DEPTH,
  MAX_ANCHORING_SPEED,
  MAX_RODE,
  MIN_RODE,
  scopeFor,
  type Anchor,
} from './physics/anchor';
import * as THREE from 'three';
import { FLEET, fleetBoat } from './boats/fleet';
import { adjustTarget, createAutopilot, engage, steer, type AutopilotMode } from './physics/autopilot';
import { initialState, stepBoat, type BoatState, type Controls, type Telemetry } from './physics/boat';
import { DEG, KNOT, clamp } from './physics/units';
import { ConstantWind } from './physics/wind';
import { BoatModel } from './render/boatModel';
import { SceneView } from './render/scene';
import { Trail } from './render/trail';
import { WakeField, catamaranSlick, catamaranWakeEmitters } from './render/wake';
import { AnchorRode } from './render/anchorRode';
import { Waypoints, type Waypoint } from './ui/waypoints';
import { Buildings } from './render/buildings';
import { ForthBridges } from './render/forthBridges';
import { buildHarbourStructures } from './render/harbour';
import { buildLand } from './render/land';
import { NavigationLights } from './render/navigationLights';
import { SeaMarks } from './render/seaMarks';
import { loadBuildings } from './world/buildings';
import { loadFeatures, Obstacles } from './world/features';
import { bridgeChartLines, bridgeObstacles, hangsFromBridge } from './world/forthBridges';
import { formatLatLon, toLatLon } from './world/geo';
import { applyGrounding, type Seabed } from './world/grounding';
import { loadTerrain, type Terrain } from './world/terrain';
import { effectiveFetch, OPEN_SEA_FETCH, SeaState } from './world/seaState';
import { ChartPlotter } from './ui/chartPlotter';
import { isTouchLayout, setUpTouchControls } from './ui/touchControls';
import { Hud } from './ui/hud';
import { Keyboard } from './ui/input';
import './style.css';

// The boat comes from ?boat=id, else the last one chosen.
const BOAT_STORAGE_KEY = 'simsail.boat';
const chosen = fleetBoat(new URLSearchParams(window.location.search).get('boat') ?? localStorage.getItem(BOAT_STORAGE_KEY));
localStorage.setItem(BOAT_STORAGE_KEY, chosen.id);

// Staysail controls and readouts only for boats that have one.
document.body.classList.toggle('no-staysail', !chosen.spec.sails.staysail);

// The keyboard help folds away to its heading; the choice is remembered.
const HELP_COLLAPSED_KEY = 'simsail.helpCollapsed';
const helpPanel = document.querySelector<HTMLElement>('.panel.help')!;
const helpToggle = document.getElementById('help-toggle')!;
const helpList = document.getElementById('help-list')!;
function setHelpCollapsed(collapsed: boolean): void {
  helpPanel.classList.toggle('collapsed', collapsed);
  helpList.hidden = collapsed;
  helpToggle.setAttribute('aria-expanded', String(!collapsed));
  localStorage.setItem(HELP_COLLAPSED_KEY, collapsed ? '1' : '0');
}
setHelpCollapsed(localStorage.getItem(HELP_COLLAPSED_KEY) === '1');
helpToggle.addEventListener('click', () => setHelpCollapsed(!helpPanel.classList.contains('collapsed')));
// Stack the right-hand column: settings, then the autopilot just below, then
// the help in whatever room is left, scrolling if it has to.
const settingsPanel = document.querySelector<HTMLElement>('.panel.settings')!;
const autopilotPanel = document.querySelector<HTMLElement>('.panel.autopilot')!;
function stackPanels(): void {
  document.documentElement.style.setProperty('--settings-bottom', `${settingsPanel.getBoundingClientRect().bottom}px`);
  const room = window.innerHeight - autopilotPanel.getBoundingClientRect().bottom - 16 - 12;
  helpPanel.style.maxHeight = `${Math.max(120, room)}px`;
}
const panelWatcher = new ResizeObserver(stackPanels);
panelWatcher.observe(settingsPanel);
panelWatcher.observe(autopilotPanel);
window.addEventListener('resize', stackPanels);
document.title = `simsail: ${chosen.name}`;
const spec = chosen.spec;
const PHYSICS_DT = 1 / 120;
const HELM_RATE = 25 * DEG; // per second
const SHEET_RATE = 0.25; // fraction of full travel per second
const FURL_RATE = 0.2; // fraction of the genoa per second while the key is held

const wind = new ConstantWind(12 * KNOT, 0);

/** Optional start point, e.g. ?start=5670,-560,270 for metres east, north of the origin and heading. */
const requestedStart = new URLSearchParams(window.location.search).get('start')?.split(',').map(Number);

function startState(): BoatState {
  // Beam reach on starboard tack (wind from the right), already moving.
  const [east = 0, north = 0, heading = 270] = requestedStart?.every(Number.isFinite) ? requestedStart : [];
  return initialState({ east, north, heading: heading * DEG, u: 4 * KNOT });
}

function startControls(): Controls {
  return { rudder: 0, mainSheet: 0.6, jibSheet: 0.5, mainHoist: 1, jibHoist: 1, mainReef: 0, staysailHoist: 0, staysailSheet: 0.5 };
}

let state = startState();
let controls = startControls();
let telemetry: Telemetry = stepBoat(spec, state, controls, wind, 0).telemetry;
let paused = false;
let timeScale = 1;
const pilot = createAutopilot();
/** Mode the pilot uses when next engaged. */
let pilotMode: Exclude<AutopilotMode, 'off'> = 'compass';

const view = new SceneView(document.getElementById('scene')!);
const boat = new BoatModel(spec, chosen.look);
view.scene.add(boat.root);
const trail = new Trail();
trail.line.visible = false;
view.scene.add(trail.line);
const wake = new WakeField(catamaranWakeEmitters(spec.hull.spacing, spec.loa / 2 - 0.9, -spec.loa / 2 + 0.6));
view.setWake(wake.texture, wake.centre, wake.size);
const slick = catamaranSlick(spec.hull.spacing, -spec.loa / 2 + 0.6);
view.setSlick(slick.texture, slick.centre, slick.size);

// The coast, harbours and sea marks are prebuilt by scripts/buildCoast.ts;
// until they load the boat sails in open sea.
let terrain: Terrain | null = null;
let obstacles: Obstacles | null = null;
// The Forth bridges' piers and tower bases, drawn once the land has loaded.
const bridgePiers = bridgeObstacles();
const bridgeSupports = new Obstacles(bridgePiers);
let seaMarks: SeaMarks | null = null;
let bridges: ForthBridges | null = null;
let buildings: Buildings | null = null;
let aground = false;
const seabed: Seabed = {
  heightAt: (east, north) =>
    Math.max(
      terrain?.heightAt(east, north) ?? -Infinity,
      obstacles?.heightAt(east, north) ?? -Infinity,
      bridgeSupports.heightAt(east, north),
    ),
};
const chart = new ChartPlotter(document.getElementById('chart')!);
// On a phone the chart starts hidden to leave room for the view; the Chart button shows it.
if (isTouchLayout()) chart.toggleVisible();
// On the body, so the lights move with the hull and rig as she heels and pitches.
const navigationLights = new NavigationLights(boat.body, spec);
let night = false;
const nightButton = document.getElementById('night') as HTMLButtonElement;
function setNight(value: boolean): void {
  night = value;
  view.setNight(night);
  seaMarks?.setNight(night);
  bridges?.setNight(night);
  navigationLights.setOn(night);
  nightButton.textContent = night ? 'Day' : 'Night';
  document.body.classList.toggle('night', night);
}
nightButton.addEventListener('click', () => setNight(!night));

let cockpitView = false;
const viewButton = document.getElementById('view-toggle') as HTMLButtonElement;
function setCockpitView(value: boolean): void {
  cockpitView = value;
  boat.setCockpitView(cockpitView);
  view.setCockpitView(cockpitView ? boat.eye : null);
  viewButton.textContent = cockpitView ? 'Orbit' : 'Helm';
}
// The sea builds with the wind over the open water upwind of the boat.
const sea = new SeaState();
const seaFrom = { east: NaN, north: NaN, windFrom: NaN, windSpeed: NaN };
/** Measure the fetch again once the boat has moved or the wind has changed. */
function updateSea(settle = false): void {
  const moved = Math.hypot(state.east - seaFrom.east, state.north - seaFrom.north);
  const windChanged = wind.fromDirection !== seaFrom.windFrom || wind.speed !== seaFrom.windSpeed;
  if (!settle && !windChanged && moved < 250) return;
  // Until the coastline loads, assume a typical firth-sized fetch.
  const fetch = terrain ? effectiveFetch(terrain, state.east, state.north, wind.fromDirection) : 20_000;
  Object.assign(seaFrom, { east: state.east, north: state.north, windFrom: wind.fromDirection, windSpeed: wind.speed });
  sea.setWind(wind.speed, wind.fromDirection, fetch);
  if (settle) sea.settle();
}
function describeSea(): string {
  if (sea.height < 0.05) return 'calm';
  const fetch = sea.fetch >= OPEN_SEA_FETCH ? 'open sea' : `fetch ${(sea.fetch / 1000).toFixed(sea.fetch < 10_000 ? 1 : 0)} km`;
  return `${sea.height.toFixed(1)} m, ${sea.peakPeriod.toFixed(1)} s, ${fetch}`;
}

const coastUrl = new URL('coast/forth', document.baseURI).href;
loadTerrain(coastUrl)
  .then((loaded) => {
    terrain = loaded;
    updateSea(true);
    chart.setTerrain(loaded);
    view.scene.add(buildLand(loaded));
    bridges = new ForthBridges((east, north) => loaded.heightAt(east, north));
    bridges.setNight(night);
    view.scene.add(bridges.root);
    loadBuildings(`${coastUrl}-buildings.bin`)
      .then((loadedBuildings) => {
        buildings = new Buildings(loadedBuildings, (east, north) => loaded.heightAt(east, north));
        view.scene.add(buildings.root);
      })
      .catch((error: unknown) => console.error(error));
    const credit = `${loaded.meta.attribution} Not for navigation.`;
    document.getElementById('attribution')!.textContent = credit;
    document.getElementById('attribution-full')!.textContent = credit;
  })
  .catch((error: unknown) => console.error(error));
loadFeatures(`${coastUrl}-features.json`)
  .then((features) => {
    obstacles = new Obstacles(features.structures);
    chart.setFeatures({ ...features, structures: [...features.structures, ...bridgeChartLines(), ...bridgePiers] });
    view.scene.add(buildHarbourStructures(features.structures));
    seaMarks = new SeaMarks(features.marks, hangsFromBridge);
    seaMarks.setNight(night);
    view.scene.add(seaMarks.root);
  })
  .catch((error: unknown) => console.error(error));
const hud = new Hud(document.getElementById('hud')!);
hud.staysailFurls = spec.rig.staysail?.furling === true;
if (hud.staysailFurls) document.querySelector('[data-key="KeyY"]')!.textContent = 'Staysail in / out';
if (hud.staysailFurls) document.getElementById('help-staysail-hoist')!.textContent = 'Roll out or in';
const keys = new Keyboard();
setUpTouchControls(keys);

// Wind and simulation settings.
const windSpeedInput = document.getElementById('wind-speed') as HTMLInputElement;
const windDirInput = document.getElementById('wind-dir') as HTMLInputElement;
const windSpeedLabel = document.getElementById('wind-speed-value')!;
const windDirLabel = document.getElementById('wind-dir-value')!;
const timeScaleInput = document.getElementById('time-scale') as HTMLSelectElement;

function syncWind(): void {
  wind.speed = Number(windSpeedInput.value) * KNOT;
  wind.fromDirection = Number(windDirInput.value) * DEG;
  windSpeedLabel.textContent = `${windSpeedInput.value} kn`;
  windDirLabel.textContent = `${windDirInput.value.padStart(3, '0')}°`;
}
windSpeedInput.addEventListener('input', syncWind);
windDirInput.addEventListener('input', syncWind);
timeScaleInput.addEventListener('change', () => (timeScale = Number(timeScaleInput.value)));
document.getElementById('reset')!.addEventListener('click', reset);
// ?wind=knots,direction starts in that wind, with the sea already built.
const requestedWind = new URLSearchParams(window.location.search).get('wind')?.split(',').map(Number);
if (requestedWind && requestedWind.every(Number.isFinite)) {
  windSpeedInput.value = String(requestedWind[0]);
  if (requestedWind[1] !== undefined) windDirInput.value = String(requestedWind[1]);
}
syncWind();
updateSea(true);

// Changing boat restarts the page with the new one, where this one is, in the same wind.
const boatSelect = document.getElementById('boat') as HTMLSelectElement;
for (const entry of FLEET) {
  const option = new Option(entry.name, entry.id, false, entry.id === chosen.id);
  option.title = entry.design;
  boatSelect.add(option);
}
boatSelect.title = `${chosen.name}: ${chosen.design}. Choosing another boat restarts where you are.`;
boatSelect.addEventListener('change', () => {
  const params = new URLSearchParams(window.location.search);
  params.set('boat', boatSelect.value);
  params.set('start', [Math.round(state.east), Math.round(state.north), Math.round(state.heading / DEG)].join(','));
  params.set('wind', [windSpeedInput.value, windDirInput.value].join(','));
  window.location.search = params.toString();
});

// Autopilot.
const pilotInputs = () => ({ heading: state.heading, yawRate: state.r, awa: telemetry.awa });

function togglePilot(): void {
  if (pilot.mode === 'off') engage(pilot, pilotMode, pilotInputs(), controls.rudder);
  else pilot.mode = 'off';
}

function switchPilotMode(): void {
  pilotMode = pilotMode === 'compass' ? 'wind' : 'compass';
  // Switching while engaged holds whatever the boat is doing now, in the new mode.
  if (pilot.mode !== 'off') engage(pilot, pilotMode, pilotInputs(), controls.rudder);
}

document.getElementById('pilot-toggle')!.addEventListener('click', togglePilot);
document.getElementById('pilot-mode')!.addEventListener('click', switchPilotMode);
document.querySelectorAll<HTMLButtonElement>('[data-pilot-adjust]').forEach((button) =>
  button.addEventListener('click', () => adjustTarget(pilot, Number(button.dataset.pilotAdjust) * DEG)),
);

// The anchor, once it is down: where it lies and how much rode is out.
let anchor: Anchor | null = null;
let dragging = false;
const rode = new AnchorRode(spec);
view.scene.add(rode.root);
const RODE_RATE = 2; // m per second while the windlass key is held

function toggleAnchor(): void {
  if (anchor) {
    anchor = null;
    dragging = false;
    hud.notify('Anchor up');
    return;
  }
  hud.notify(letGo());
}

/** Let the anchor go where the boat is, if it can be. @returns what happened, to tell the user */
function letGo(): string {
  const bow = hookPosition(spec, state);
  const depth = -seabed.heightAt(bow.east, bow.north);
  const speed = Math.hypot(state.u, state.v);
  if (!Number.isFinite(depth) || depth < spec.draft) return 'Too shallow to anchor here';
  if (depth > MAX_ANCHOR_DEPTH) return `Too deep to anchor: ${depth.toFixed(0)} m (the chain reaches ${MAX_ANCHOR_DEPTH} m)`;
  if (speed > MAX_ANCHORING_SPEED) return 'Slow down to under 3 knots to let the anchor go';
  anchor = { east: bow.east, north: bow.north, depth, rode: scopeFor(depth) };
  pilot.mode = 'off';
  return `Anchored in ${depth.toFixed(1)} m with ${anchor.rode} m of rode`;
}

// Waypoints: saved in the browser, starred on the chart, and a quick way to jump about.
const waypoints = new Waypoints();
const waypointSelect = document.getElementById('waypoint-select') as HTMLSelectElement;
const waypointForm = document.getElementById('waypoint-form') as HTMLFormElement;
const waypointName = document.getElementById('waypoint-name') as HTMLInputElement;
function showWaypoints(): void {
  chart.waypoints = waypoints.all;
  waypointSelect.length = 1;
  if (waypoints.all.length === 0) return;
  const go = document.createElement('optgroup');
  go.label = 'Go to';
  const remove = document.createElement('optgroup');
  remove.label = 'Delete';
  waypoints.all.forEach((w, k) => {
    go.append(new Option(w.name, `go:${k}`));
    remove.append(new Option(`✕ ${w.name}`, `delete:${k}`));
  });
  waypointSelect.append(go, remove);
}
/** Arrive at a waypoint at rest: sails down, head to wind, and anchored if the depth allows. */
function goTo(w: Waypoint): void {
  anchor = null;
  dragging = false;
  aground = false;
  pilot.mode = 'off';
  controls = { ...controls, rudder: 0, mainHoist: 0, jibHoist: 0, staysailHoist: 0, jibBacked: false };
  state = {
    ...state,
    east: w.east,
    north: w.north,
    heading: wind.fromDirection,
    u: 0,
    v: 0,
    r: 0,
    heel: 0,
    heelRate: 0,
    mainHoist: 0,
    jibHoist: 0,
    staysailHoist: 0,
  };
  trail.clear();
  chart.clearTrack();
  wake.clear();
  slick.clear();
  updateSea(true);
  hud.notify(`At ${w.name}. ${letGo()}`, 4);
}
function closeWaypointForm(): void {
  waypointForm.hidden = true;
  waypointName.blur();
}
document.getElementById('waypoint-add')!.addEventListener('click', () => {
  waypointForm.hidden = false;
  waypointName.value = waypoints.defaultName();
  waypointName.focus();
  waypointName.select();
});
waypointForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const saved = waypoints.add(waypointName.value, state.east, state.north);
  closeWaypointForm();
  showWaypoints();
  hud.notify(`Saved waypoint ${saved.name}`);
});
document.getElementById('waypoint-cancel')!.addEventListener('click', closeWaypointForm);
waypointName.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeWaypointForm();
});
waypointSelect.addEventListener('change', () => {
  const [action, index] = waypointSelect.value.split(':');
  const w = waypoints.all[Number(index)];
  waypointSelect.value = '';
  // Hand the keys back to the boat.
  waypointSelect.blur();
  if (!w) return;
  if (action === 'go') goTo(w);
  if (action === 'delete') {
    waypoints.remove(Number(index));
    showWaypoints();
    hud.notify(`Deleted waypoint ${w.name}`);
  }
});
showWaypoints();

function reset(): void {
  anchor = null;
  dragging = false;
  state = startState();
  controls = startControls();
  pilot.mode = 'off';
  trail.clear();
  chart.clearTrack();
  wake.clear();
  slick.clear();
}

function handleInput(dt: number): void {
  if (keys.wasPressed('KeyP')) paused = !paused;
  if (keys.wasPressed('KeyR')) reset();
  if (keys.wasPressed('KeyT')) trail.line.visible = !trail.line.visible;
  if (keys.wasPressed('KeyN')) chart.toggleVisible();
  if (keys.wasPressed('KeyL')) setNight(!night);
  if (keys.wasPressed('KeyK')) setCockpitView(!cockpitView);
  if (keys.wasPressed('KeyO')) chart.toggleOrientation();
  if (keys.wasPressed('Minus', 'NumpadSubtract')) chart.zoom(1);
  if (keys.wasPressed('Equal', 'NumpadAdd')) chart.zoom(-1);
  if (keys.wasPressed('KeyM')) controls.mainHoist = controls.mainHoist > 0 ? 0 : 1;
  if (keys.wasPressed('KeyJ')) controls.jibHoist = controls.jibHoist > 0 ? 0 : 1;
  if (keys.wasPressed('KeyY')) controls.staysailHoist = controls.staysailHoist ? 0 : 1;
  const maxReefs = spec.sails.main.reefs.length;
  if (keys.wasPressed('KeyZ')) controls.mainReef = Math.min(maxReefs, controls.mainReef + 1);
  if (keys.wasPressed('KeyX')) controls.mainReef = Math.max(0, controls.mainReef - 1);
  // Holding F or G drives the furler; the genoa follows at its own pace.
  if (keys.isHeld('KeyF')) controls.jibHoist = clamp(Math.min(controls.jibHoist, state.jibHoist + 0.05) - FURL_RATE * dt, 0, 1);
  if (keys.isHeld('KeyG')) controls.jibHoist = clamp(Math.max(controls.jibHoist, state.jibHoist - 0.05) + FURL_RATE * dt, 0, 1);
  if (keys.wasPressed('KeyH')) togglePilot();
  if (keys.wasPressed('Space')) toggleAnchor();
  if (anchor && keys.isHeld('BracketLeft')) anchor.rode = Math.max(MIN_RODE, anchor.depth + 1, anchor.rode - RODE_RATE * dt);
  if (anchor && keys.isHeld('BracketRight')) anchor.rode = Math.min(MAX_RODE, anchor.rode + RODE_RATE * dt);
  if (keys.wasPressed('KeyV')) switchPilotMode();
  if (keys.wasPressed('KeyC')) {
    pilot.mode = 'off';
    controls.rudder = 0;
  }

  if (pilot.mode !== 'off') {
    // With the pilot engaged, the helm keys change its course: 1° per press, 10° with Shift.
    for (const [code, direction] of [
      ['ArrowLeft', -1],
      ['KeyA', -1],
      ['ArrowRight', 1],
      ['KeyD', 1],
    ] as const) {
      const press = keys.press(code);
      if (press !== 'none') adjustTarget(pilot, direction * (press === 'shift' ? 10 : 1) * DEG);
    }
  } else {
    const maxRudder = spec.rudder.maxAngle;
    if (keys.isHeld('ArrowLeft', 'KeyA')) controls.rudder = clamp(controls.rudder - HELM_RATE * dt, -maxRudder, maxRudder);
    if (keys.isHeld('ArrowRight', 'KeyD')) controls.rudder = clamp(controls.rudder + HELM_RATE * dt, -maxRudder, maxRudder);
  }

  if (keys.isHeld('KeyW')) controls.mainSheet = clamp(controls.mainSheet - SHEET_RATE * dt, 0, 1);
  if (keys.isHeld('KeyS')) controls.mainSheet = clamp(controls.mainSheet + SHEET_RATE * dt, 0, 1);
  if (keys.isHeld('KeyE')) controls.jibSheet = clamp(controls.jibSheet - SHEET_RATE * dt, 0, 1);
  if (keys.isHeld('KeyQ')) controls.jibSheet = clamp(controls.jibSheet + SHEET_RATE * dt, 0, 1);
  const staysailSheet = controls.staysailSheet ?? 0.5;
  if (keys.isHeld('KeyI')) controls.staysailSheet = clamp(staysailSheet - SHEET_RATE * dt, 0, 1);
  if (keys.isHeld('KeyU')) controls.staysailSheet = clamp(staysailSheet + SHEET_RATE * dt, 0, 1);
  // Hold B to keep the genoa on the side it is on as the bow comes through the wind (backing it).
  controls.jibBacked = keys.isHeld('KeyB');
}

const timer = new THREE.Timer();
let accumulator = 0;
let hudTimer = 0;
const boatPosition = new THREE.Vector3();

function frame(timestamp: number): void {
  timer.update(timestamp);
  const frameDt = Math.min(timer.getDelta(), 0.1);
  handleInput(frameDt);

  if (!paused) {
    accumulator += frameDt * timeScale;
    while (accumulator >= PHYSICS_DT) {
      if (pilot.mode !== 'off') controls.rudder = steer(pilot, pilotInputs(), spec.rudder.maxAngle, PHYSICS_DT);
      const previous = state;
      const result = stepBoat(spec, state, controls, wind, PHYSICS_DT, anchor ?? undefined);
      state = result.state;
      telemetry = result.telemetry;
      if (anchor && telemetry.anchor) ({ anchor, dragging } = dragAnchor(spec, state, anchor, telemetry.anchor.tension, PHYSICS_DT));
      if (terrain || obstacles) ({ state, aground } = applyGrounding(seabed, spec, previous, state));
      if (state.capsized) pilot.mode = 'off';
      accumulator -= PHYSICS_DT;
    }
  }

  updateSea();
  sea.advance(state.time, state.east, -state.north);
  view.setSea(sea);
  boat.update(state, telemetry, state.time, sea);
  seaMarks?.update(state.time, view.camera.position, sea);
  buildings?.update(view.camera.position);
  navigationLights.setAnchored(anchor !== null);
  navigationLights.update(view.camera.position);
  rode.update(state, anchor);
  chart.anchor = anchor;
  chart.update(state, frameDt);
  trail.add(state.east, -state.north);
  if (!state.capsized) {
    wake.emit(state.east, state.north, state.heading, telemetry.boatSpeed, state.time);
    slick.emit(state.east, state.north, state.heading, telemetry.boatSpeed, state.time);
  }
  wake.render(view.renderer, state.time, state.east, -state.north);
  slick.render(view.renderer, state.time, state.east, -state.north);
  boatPosition.set(state.east, 3, -state.north);
  view.follow(boatPosition);
  view.render(state.time);

  hudTimer -= frameDt;
  if (hudTimer <= 0) {
    const position = terrain ? formatLatLon(toLatLon(terrain.meta.origin, state)) : '';
    const anchorInfo = anchor ? { rode: anchor.rode, holding: holdingPower(spec), dragging } : null;
    hud.update(state, controls, telemetry, paused, pilot, pilotMode, { position, aground, sea: describeSea() }, anchorInfo);
    hudTimer = 0.1;
  }
  keys.endFrame();
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
