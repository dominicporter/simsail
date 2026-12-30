# simsail

A 3D sailing simulator in the browser, with physics driven by a real boat's
specification, sailing in the **Firth of Forth** from just off Granton,
Edinburgh. There are three boats: **Tahnee**, a Prout Snowgoose 37 Elite cruising
catamaran; **Janus**, a 1975 Diamond 24 catamaran with a blue hull and red
stripe; and **Twin Wakes**, a Catalac 8M family cruising catamaran.

Choose the boat with **Boat** at the top of the conditions panel, or
`?boat=tahnee`, `?boat=janus` or `?boat=twin-wakes` in the URL. Changing boat restarts the sim with the new boat
where the old one was, in the same wind, and the choice is remembered next time.

## Running it

```sh
npm install
npm run dev        # open http://localhost:5173
npm test           # physics tests
npm run polars     # print Tahnee's simulated polar table (npm run polars -- janus for Janus)
npm run build      # type-check and production build
npm run coast      # rebuild the coastline data (only needed to change the area)
```

Add `?start=east,north,heading` to the URL to start somewhere else, in metres
east and north of the origin off Granton, e.g. `?start=5640,-600,270` next to a
cardinal buoy off Leith, or `?start=-10600,400,300` between the Forth bridges.

**Waypoints**: *Add* in the settings panel saves where the boat is, under a
name you type or the next number (WP 1, WP 2…). They are kept in the browser,
starred on the chart plotter, and the *Go to…* list jumps the boat to any of
them (or deletes one). She arrives head to wind with her sails down, and
anchored unless the water there is too deep or too shallow.

## Controls

| Key | Action |
| --- | --- |
| ← → or A D | Helm. The wheel stays where you leave it. With the autopilot on: course ±1°, Shift ±10° |
| H | Engage / disengage the autopilot |
| V | Autopilot mode: compass heading or apparent wind angle |
| C | Centre the helm (disengages the autopilot) |
| W / S | Trim / ease the mainsheet |
| E / Q | Trim / ease the genoa sheet |
| I / U | Trim / ease the staysail sheet |
| M | Hoist or lower the main |
| Z / X | Put in / shake out a reef in the main (two reefs on Tahnee, four on Janus) |
| J | Roll the genoa fully away or out |
| F / G | Hold to roll the genoa in / out partway |
| Y | Hoist or lower the staysail, or roll it out or in if it furls (it starts down) |
| B | Hold to back the genoa: it stays on its side as the bow comes through the wind. Janus's staysail is held back with it; Tahnee's self-tacks |
| Space | Let go or weigh the anchor (in up to 25 m of water, under 3 knots) |
| [ / ] | Hold to shorten / let out the anchor rode |
| T | Show or hide the track line |
| N | Show or hide the chart plotter |
| − / + | Chart range out / in (⅛ to 8 nautical miles) |
| O | Chart north-up or course-up |
| K | View from the helm, or orbit the boat (also the Helm button) |
| L | Day or night (also the Night button) |
| P / R | Pause / reset |
| Mouse | Drag to orbit (or look around from the helm), scroll to zoom |

Wind speed, wind direction and time speed are set in the top-right panel.
Add `?camera=x,y,z` to the URL to start the camera at a particular spot, and
`?wind=knots,direction` (e.g. `?wind=25,60`) to start in that wind with the sea
already built.

### On a phone or tablet

Touch screens and narrow windows get a touch layout: hold-down buttons for the
helm, mainsheet, genoa and staysail sheets, and Back genoa, along the bottom. **Helm**
puts you at the wheel, **Chart** shows the chart plotter, and **☰** opens wind and time settings, the autopilot,
day/night, reset, and the other boat actions. Drag to look around and pinch to
zoom. The buttons drive the same controls as the keyboard, so they behave
identically. In landscape the sail panel is hidden for room.

### Tacking and getting out of irons

Like the real boat, the Snowgoose is a little slow through the wind: long shallow keels, the mast well aft and a lot of windage. To tack reliably:

1. Tack from close-hauled with the boat moving well, not from a reach: the longer turn bleeds off speed.
2. Put the helm hard over. In light air, also **hold B** to back the genoa: it stays on the old side and the wind on its back pushes the bow round.
3. Let go of B once the wind is well round on the new side (the genoa then crosses over) and steer on to the new course. If the boat is slow coming out of the tack, ease the main until it picks up speed.

If you do stall head to wind the boat starts going backwards (the speed readout says "going astern"). Hold B to back the genoa, ease the main right out (S), and remember the rudder works the other way round going astern: put the helm over so the bow is pushed away from the wind. When the wind is about 60° off the bow, let go of B, steer on to a reach and sheet the main in once the boat is moving.

## How the physics works

Everything in `src/physics` is plain TypeScript with no graphics code, so it
can be tested and run headless.

- **Motion**: four degrees of freedom (surge, sway, yaw, roll), including
  added mass and the cross-coupling terms of a rotating body frame.
  Semi-implicit Euler at 120 Hz.
- **Sails** (`sail.ts`): lift and drag from the apparent wind. The sheet sets
  how far the sail may swing out, so easing too far makes it luff and
  over-trimming stalls it. Hoisting, reefing and furling take a few seconds,
  and shrink the sail and lower its centre of effort. When running, the main
  blankets part of the genoa. All three boats are cutters with a staysail on
  an inner forestay: it sits in the genoa's wind shadow, so it adds most with
  the genoa rolled away. Tahnee's and Janus's are hank-on: Tahnee's self-tacks
  on a block just forward of the mast, and Janus's has a sheet each side led
  back to a winch on the cabin roof. Twin Wakes's is a roller-furling staysail
  tacked on the foredeck just forward of the cabin windows, sheeted to the
  cabin-roof winches.
- **Anchoring** (`anchor.ts`): the anchor goes down at the bow with five
  times the depth of rode. The chain lies on the bottom and barely pulls
  until the boat drifts back, then pulls harder and harder as it lifts and
  comes taut. Pulling at the bow while the wind and water act nearer the
  middle swings her head to wind, and round with any wind shift. Pulled
  harder than it holds, the anchor drags. All three boats lie to a bridle:
  a rope leg from the deck at each bow to a hook on the chain. Being rope,
  it goes wherever the chain pulls it: ahead of the bows with both legs
  sharing the load, along one leg with the other slack when the chain is
  off to one side, and back under the bridgedeck when the anchor is astern.
- **Keels, rudders and hulls** (`foil.ts`): finite-wing lift with stall,
  flat-plate behaviour beyond it. Leeway emerges from the balance between
  sail side force and appendage lift.
- **Hull resistance** (`hull.ts`): ITTC-57 friction on a Denny–Mumford wetted
  area, plus residuary (wave-making) resistance tabulated against Froude
  number.
- **Catamaran stability** (`boat.ts`): righting moment rises until the
  windward hull lifts, then falls away towards capsize. Flying a hull takes
  that hull's keel and rudder out of the water.
- **Autopilot** (`autopilot.ts`): holds a compass heading or an apparent wind
  angle, steering with PID on the course error plus yaw-rate damping, and a
  rudder drive limited to 8°/s.
- **Wind** (`wind.ts`): sampled by position and time through a `WindField`
  interface, so gusts, shifts and wind shadow from land can be added later.

Waves are visual only for now: the physics treats the sea as flat.

## Boat data

`src/boats/snowgoose37Elite.ts` tags every value as **SOURCED** (brokers, data
sites, a 2008 Sailing Magazine review), **DRAWING** (measured off the published
sail plan), **ESTIMATE** or **TUNING**, and lists its sources. No official
Prout specification or published polar has turned up.

The tuning parameters are calibrated against owners' reports, which are
recorded as `CALIBRATION_TARGETS` and checked by
`src/boats/snowgoose37Elite.test.ts`: about 45–50° best pointing, 3.5–4 kn
close-hauled, 6–7 kn reaching in moderate wind, little heel and neutral helm.
Owners sail in real seas and the simulated sea is flat, so the model is about
half a knot to a knot quicker upwind and in strong winds. Run `npm run polars`
to see the full table.

The 3D model's shape comes from the same file (`snowgoose37EliteAppearance`),
based on the sail plan and photos.

`src/boats/diamond24.ts` (Janus) tags its values as **ADVERT** (her 2014
Boatshed listing: 7.60 m LOA, 7.00 m LWL, 3.50 m beam, 0.60 m draft, 2,032 kg,
cutter rig with a four-reef main, wheel steering, 8 hp outboard), **PLAN** (a
plan-view drawing), **PHOTO** (the listing's photo), **ESTIMATE** or **TUNING**.
No sail plan has turned up, so the rig dimensions are estimates.
`src/boats/diamond24.test.ts` checks her speeds against the listing's 6 kn
cruising and 10 kn top speed, and that she is slower than Tahnee.

`src/boats/catalac8m.ts` (Twin Wakes) tags its values as **SPEC** (CatamaranSite's
8M/9M performance page, Good Old Boat's rig dimensions and the Yachtsnet
archive: 8.23 m LOA, 7.77 m LWL, about 4.1 m beam, hull centres 3.17 m apart,
3,000 kg, I 33 ft, J 9.5 ft, P 30.67 ft, E 13 ft), **PHOTO** (the Yachtsnet
archive photos and the builder's brochure), **ESTIMATE** or **TUNING**. Her own
colours and fit-out aren't known yet, so she is drawn as a typical white Mk II
boat with skegs. `src/boats/catalac8m.test.ts` checks she sits between Janus and
Tahnee for speed.

The keyboard Controls panel folds away with the chevron by its heading, and
stays folded next time.

Reference photos and pages go in `reference/`, which is not committed because
they are not ours to publish.

## View from the helm

Press K (or Helm) to stand at the wheel, on the starboard side behind the
coachroof, with your eyes just under the hard top. The cloth sides and back of
the enclosure come off so you can see out, and the windscreen goes clear. Look up
through the clear panel in the hard top to watch the mainsail. Drag
to look around, and scroll or pinch to zoom; press K again to go back to
orbiting the boat from where you left it.

## Sea state

The waves come from the wind. The wind speed and the fetch (the open water
upwind of the boat, measured from the coastline data over radials within 45° of
the wind) give the significant wave height and peak period from the standard
fetch-limited growth curves (JONSWAP, as in the Shore Protection Manual),
capped at a fully developed sea. 15 knots across the 10 km of the Forth from
Fife builds about 0.4 m at 2.7 s; a 28 knot easterly with 80 km of fetch builds
about 2 m at 6.5 s. Beyond the charted area the fetch is taken as 300 km of open
sea.

A JONSWAP spectrum spreads that energy over 16 wave components travelling
within about 45° of downwind, so the crests are short and cross each other, and
the water moves towards the crests (Gerstner waves) so they are sharper than the
troughs. Whitecaps start around Force 3 and spread as the wind rises; in light
airs the surface goes glassy. When the wind changes the sea builds or dies down
over a minute or two rather than at once. The boat rides on the water under the
ends of both hulls, so it pitches and rolls to waves of its own length and
shrugs off short chop. The Waves row on the instruments shows the height,
period and fetch.

The waves only affect how the boat moves on screen: the sailing physics still
treats the water as flat, so there is no added resistance or surfing yet.

## Night

Night mode (L) swaps the sun for a moon in the south-east, with stars and a
dark sea. Buoy, beacon and harbour lights show as points that stay the same
size on screen and fade out towards their charted range (or a typical one
where the data has none). The boat shows its navigation lights, red to port,
green to starboard and white astern, each only from within its proper arc. At
anchor they go off and an all-round white anchor light shows at the masthead.
The chart plotter dims, as real ones do at night.

## Chart plotter

A chart centred on the boat, drawn from the same data as the 3D world: land,
depth shading (darker blue is shallower), harbour walls, buoys and beacons as
simplified chart symbols, and lights as magenta flares that go solid as each
light flashes. It shows the boat with a 6-minute course line, your track, a
range ring at half range and a compass rose with heading (red) and COG (black)
markers. Underneath: speed and course over ground, depth and position. Depth
turns red under 3 m. It's only as good as the depth data (see below).

## Coastline

The land comes from open data, prebuilt into `public/coast/forth.bin` (a
40 m height grid, Int16 decimetres) and `forth.json` (its origin, size and
credits). The app loads those two files and makes no other requests.
`scripts/buildCoast.ts` builds them:

- **Where the land ends**: OpenStreetMap coastline ways from the Overpass API,
  drawn into a 10 m mask. The sea is flood-filled from the start point, so
  islands and headlands come out as land.
- **The shape of the land**: AWS Terrain Tiles (Terrarium, zoom 12, about 21 m
  per pixel here). Gentle shores are drawn as beaches, steep ones as rock.
- **Harbour walls**: OpenStreetMap breakwaters, piers, quays and groynes,
  outlined or along their centre lines with typical widths and heights. A
  breakwater mapped only as the path along its top (such as Granton's
  Eastern Breakwater) is taken as a breakwater too, and so is a pier mapped
  only as a thin strip of land between two coastlines (such as the west
  pier of Newhaven harbour) where it joins other harbour works. They
  are cut out of the land grid (the coastline usually runs round them) and
  drawn as stone walls, and the boat stops against them.
- **Buildings**: OpenStreetMap footprints within 500 m of the shore (about
  38,000), at their tagged height or number of storeys where OSM has one, and
  otherwise a typical height for the kind of building. Small four-cornered
  buildings get a ridged roof; walls and roofs are coloured from local
  materials (sandstone, harling, slate, pantiles). They are built in 1.5 km
  tiles as you come near.
- **The Forth bridges**: the Forth Bridge, Forth Road Bridge and Queensferry
  Crossing, placed from their piers, towers and abutments in OpenStreetMap
  and modelled from their published dimensions (`src/world/forthBridges.ts`,
  `src/render/forthBridges.ts`). The boat stops against the piers and tower
  bases, and the navigation lights under the spans hang from the bridge.
- **Buoys, beacons and lights**: the seamark tags that OpenSeaMap shows,
  drawn to IALA region A: lateral cans and cones, cardinal and other pillar
  buoys with their colour bands and topmarks, beacons, lighthouses and harbour
  lights. Where the data leaves something out, the IALA default is used (a
  cardinal's bands and topmark, for example). Lights flash with their charted
  character (Fl(2) 10s, Q(6)+LFl 15s, Iso 4s…), and buoys bob on the waves.
- **Depth**: the EMODnet Bathymetry DTM (about 115 m per cell), fetched from
  its WCS. Its depths are below chart datum; with no tides in the sim the
  water stands at mean sea level, so they are 3.2 m deeper here (Leith's mean
  level above chart datum). EMODnet's source map shows which cells come from
  a survey: elsewhere (along the Edinburgh shore from Cramond to Granton, and
  around Aberlady and Largo bays) it falls back on GEBCO, which is far too
  shallow inshore, so those cells are interpolated smoothly between the
  surveyed sea around them and the beaches and tidal flats in OpenStreetMap,
  which dry at low water. Within a cell of the shore the depth ramps up to
  the coastline, the sea is at least 2 m deep, and harbours and dredged
  channels narrower than a cell come out at the depth around them. The boat goes aground
  where the water under either hull is shallower than its 0.86 m draft, and can
  be sailed or blown back into deeper water.

The area runs from the Forth bridges to the Isle of May, and from Fife to East
Lothian. Downloads are cached in `scripts/.cache` (not committed), so rebuilding
doesn't fetch them again.

Coastline data © OpenStreetMap contributors, available under the
[Open Database License](https://opendatacommons.org/licenses/odbl/). The
derived files in `public/coast` (`forth.bin`, `forth.json` and
`forth-features.json`) are under the same licence. Elevation from
[Mapzen Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md).
Depths from the [EMODnet Bathymetry](https://emodnet.ec.europa.eu/en/bathymetry)
Digital Terrain Model, under CC BY 4.0.
**Not for navigation.**

## Known gaps

- The genoa can't be goosewinged (poled out to windward), and the genoa and
  staysail are treated as separate sails rather than as one slot.
- Tacking hasn't been checked against owners' reports that tacks stall unless entered with speed.
- No pitch or heave, and waves don't affect the boat.
- No traveller, outhaul, twist or other sail controls yet.
- No tides or tidal streams, and depths are only as fine as the 115 m bathymetry.
- Night is a single clear, moonlit sky: no dusk, dawn or cloud, and no shore or town lights.
- Rocks and wrecks in the seamark data aren't drawn yet.
