# city3d: how the 3D city is put together

Goal: a three.js Mumbai (r170, ES modules, no build step) that looks better than the reference sites from 2 km up down to
rooftop height, and still holds up from a street corner. Even quality over all of Greater Mumbai and Navi Mumbai; every kind of place matters
(Fort, Dharavi, Bandra, Powai, Aarey, Vashi, docks, mangroves, hills), not just the postcard spots.

## Pieces
- `core.js` engine, `geo.js` coordinates and heights, `mat.js` materials, `atmos.js` haze, `worker.js` pool, `dev.html` bench. Shared: do not edit
  them (except `atmos.js`, owned by sky). Need a change there? Say so in your report.
- `layers/<id>.js` one layer each, default export. Helper files: `layers/<id>.*.js`. Baked data: `data/3d/<id>/`. Bake script: `scripts/build_3d_<id>.py`
  run with `raw/city/venv/bin/python` (numpy, scipy-free, shapely 2, pyarrow, duckdb, rasterio, Pillow).

## Coordinates
Local metres: x east, y up, z SOUTH. `geo.toLocal(lon, lat) -> [x, z]`. A cell is a square of the web-mercator grid; `geo.TILE` = 2311.6 m at zoom 14.
A cell's object sits at (cell.ox, 0, cell.oz): give vertices relative to its north-west corner, y absolute (metres above sea).
`ctx.groundHeight(x, z)` / `geo.heightGrid(cell, n)` + `geo.gridAt` (workers) give the ground; most of the city is exactly 0 m.
Yaw of a thing heading `b` degrees clockwise from north: a model whose front is +x gets rotation.y = (90 - b) in degrees.

## A layer
```js
export default {
  id: 'trees', grid: 15,               // cell zoom: 14 = 2.3 km, 15 = 1.2 km, 16 = 578 m, 17 = 289 m
  lods: [{ d: 600 }, { d: 3000 }],     // detail level i is built when the camera is nearer than d metres (3D distance, scaled by quality.far)
  shadow: true,                        // false: placing a cell does not redraw the shadow map
  async init(ctx) {},                  // load shared things, make materials
  has(z, x, y) { return true; },       // optional: is there anything in this cell
  async build(cell, lod, ctx) {},      // -> THREE.Object3D (or null). cell: { x, y, size, ox, oz, pz: [z14 x, z14 y] }
  placed(cell, ctx) {}, update(ctx, dt) {}, resize(ctx, w, h, ratio) {}, quality(ctx) {},   // all optional
};
```
When a level changes the old object stays until the new one is ready, then its geometries are disposed (mark shared ones `geometry.userData.shared = true`).
Heavy work (parsing, triangulating) goes to a worker: `ctx.pool.run(new URL('./x.worker.js', import.meta.url), 'fn', [args], [transfer])`; workers may import `../geo.js`
but not three (no import map in workers). Decode a city tile once and cache by tile, several levels use it.

`ctx`: THREE, geo, U (uniforms: uTime uDark uWarm uSun uLight uAlt ...), material(spec) (read mat.js), tex(name) -> {c, n}, loadTexture(path, {srgb}), scene, camera,
renderer, pool, quality {name, level 0..3, far, shadow, post}, time {sec (IST seconds of day), el (sun elevation deg), dark, warm, dt}, view {target, dist, alt, moving}, layers, asset(path), reduceMotion.
Everything solid uses `ctx.material` so light, shadow, haze and night agree. Set castShadow / receiveShadow. Instanced or merged geometry only: count draw calls.

## Rules
- Budget for the whole city at `q=high`, 1440x900 at 1.5x on an M4: under 14 ms a frame, 900 draw calls, 9 M triangles, 1.2 GB of GPU memory. Your share is in your brief.
- Vary by hash of position or id, never Math.random (a rebuild must give the same city). No visible tiling, no shimmering: fade detail with fwidth/derivatives and distance.
- Colours are Mumbai's: sun-bleached plaster, monsoon-stained concrete, blue tarpaulin, rusted corrugated roofs, red Mangalore tiles, haze. Not toy pastel, not grey.
- Night (uDark = 1) and sunset must look right too.
- Real where data exists; what is generated must be plausible. No invented names, logos or shop names.
- All code and models are our own. Do not read or copy code or assets of the reference sites.
- No downloads, no new dependencies. Raw data: raw/city/*.parquet, raw/city/*.npy, raw/textures. Never write into raw/ or data/city/ (the live map uses it).
- Only touch your own files. No git commands that change anything (no add, commit, checkout, stash). Do not start or stop servers: http://localhost:8820 serves the repo.
- Code style as in the repo: compact, small comments that say why, plain words.

## Looking at it
`node scripts/shot3d.mjs out.jpg "layers=sky,ground,trees&at=18.9398,72.8354&zoom=16&pitch=60&bearing=30&t=16:30" out2.jpg "..." --size 1200x750`
(one Chrome at a time across all agents: batch 3 to 5 views in one call; prints errors, fps, calls, triangles). Then Read the jpg and judge it hard. Save shots in the scratch folder of your brief.
Zoom 13 is about 13 km from the target, 15 = 3.4 km, 16 = 1.7 km, 17 = 850 m, 18 = 425 m, 19 = 210 m, 20 = 105 m, 21 = 50 m.
Bench views: Fort `at=18.9398,72.8354`, Marine Drive `at=18.9440,72.8232`, Dharavi `at=19.0405,72.8530`, BKC `at=19.0660,72.8680`, Bandra W `at=19.0600,72.8300`,
Lower Parel `at=19.0000,72.8300`, Powai `at=19.1190,72.9050`, Sanjay Gandhi park `at=19.2100,72.9000`, Vashi `at=19.0650,72.9990`, Sewri mudflats `at=18.9950,72.8620`, Dadar `at=19.0186,72.8430`.
Until other layers exist, list only those that do (a missing one only logs an error).

## Data published between layers
(each owner writes its format here, under its own heading)

### Roads (owner: roads layer)
`data/3d/roads/index.json` = `{ "tiles": ["x_y", ...] }`, one gzip binary `data/3d/roads/{x}_{y}.bin` per zoom-14 tile.
Read it only through `layers/roads.data.js` (pure JS, main thread or worker):
`await roadsOf(asset, x, y)` -> `{ pieces, nodes }` (empty for a tile with no roads); `asset` is `ctx.asset` or, in a worker, the site root URL string.
- piece: `{ cls, hw, flags, pts, pave, sep, s0, trim: [a, b], end: [k0, k1] }`. `pts` Float32Array `[x0, z0, x1, z1, ...]`, the CENTRE line in metres
  from the tile's north-west corner. `hw` half width of the carriageway (m, already shrunk to fit between buildings); `pave` footpath width each side
  beyond it (m, 0 none; only on the outer side of a divided road); `sep` centre-to-centre distance to the twin carriageway (m, 0 none);
  `s0` metres along the road at pts[0]; `trim` metres at each end taken by a junction; `end` 0 plain, 1 junction, 2 big junction.
- `cls`: 0 motorway, 1 trunk, 2 primary, 3 secondary, 4 tertiary, 5 residential, 6 unclassified, 7 living street, 8 service, 9 unknown,
  10 pedestrian, 11 track, 12 footway, 13 path, 14 steps, 15 cycleway (>= 10: no cars).
- `flags`: 1 one-way (inferred), 2 link/ramp, 4 along a bridge (the bridge layer draws it: skip it on the ground), 8 in a tunnel (skip),
  16 has footpath, 32 divided (half of a dual carriageway), 64 median on the RIGHT of point order (else left), 128 concrete surface.
- Each piece is in exactly one tile (the one holding its middle), NOT clipped: coordinates may run a little outside 0..geo.TILE
  (pieces are at most about 400 m). Junctions are only at piece ends.
- node: `{ x, z, deg, arms: [{ x, z, dx, dz, hw, cls, flags }] }` in the tile holding it; an arm's x, z is where its trimmed piece starts
  (same tile frame), dx, dz points away from the junction.

## Light
(sky layer)
- Give materials their real albedo. A lit wall at 16:30 is about 3x brighter than a shaded one; do not paint in your own sun or sky light. Mid grey is about `#808080`; keep sun-bleached white under `#e0dcd2` and tar or asphalt above `#3a3836`, or they clip or go black.
- Tone map is ACES (set by the sky layer), exposure 1.0 by day to 1.7 at night (times the eye's, below). Sky light and reflections come from `scene.environment` (the sky itself); glass and water only need low roughness. Do not add lights of your own.
- Below 90 m (fading in) the sky layer lifts shade itself: `scene.environmentIntensity` up to 1.55 (2.2 at night), a hemisphere bounce light, weaker AO and contrast, and by day an eye that changes exposure 0.85 to 1.7 (`ctx.layers.sky.eye` -> `{ level, exposure }`). Custom ShaderMaterials get none of this. From the air nothing changes.
- The sky's clouds are painted into a panorama by `layers/sky.clouds.js`; standing in the street the shadow box is 96 m half width.
- Sun and moon: one directional light along `U.uLight`; `U.uSunCol` is its colour times strength (1 = noon, orange and weak when low, faint blue at night).
- Emissive `emis`, multiply by `uDark` (or your switch-on curve): 0.6..1.2 lit window, 2 shop front or sign, 4..6 street lamp or headlight head (these bloom). Below about 0.75 nothing blooms at night, and by day only values above 2.4 do (bloom is off until sunset). Spread light pools on the ground as `emis = albedo * 0.3..0.8`.
- Haze: every `ctx.material` gets it. A custom ShaderMaterial should include `ATMOS` from atmos.js and call `c3dAir(colour, worldPos)`.
- Shadows are drawn only inside `ctx.layers.sky.shadowBox` `{ x, z, half }` (metres, 150 m to 3.5 km half width, faded at the edge). Call `ctx.shadowsChanged()` if something of yours that casts a shadow moves a lot.
- Post (high, medium): HDR target with MSAA, ambient occlusion below 1500 m altitude. Do not render to the screen yourself.

### Buildings
- `layers/buildings.js` (+ `.worker.js`, `.shaders.js`) draws `data/city` as it is; no baked data of its own.
- It leaves out buildings whose centroid is inside a `clear: [[lon, lat, r m]]` circle anywhere in `data/3d/landmarks.json`.
- A roof sits at `max(stored ground, ground at the centroid) + height`; flat roofs have a parapet 0.25 to 1.5 m above that.
  Walls run down to 0.6 m below the lowest ground under the footprint.
- `layers/buildings.street.js` adds three near-camera instance pools (signs, boxes and window surrounds, within about 115 m, meshes named `street`).
- Ground floors of many houses are shops: awnings reach about 0.85 m out from the wall at 2.4 to 2.7 m, steps and goods 0.5 m, hanging signs 0.8 m
  at 2.45 to 3.3 m; balconies 1.1 m, gallery railings 1 m out higher up. Street trees, poles and vehicles should keep about 1.5 m off footprints.
- Out from the wall higher up: chawl galleries about 1.1 m, Art Deco balconies 0.85 m, window grilles 0.45 m, ladders and drums 0.35 to 0.6 m.
- On the airfields (`data/airports.json`, the shapes and widths of `scripts/airfield.py`) only what stands in a terminal or hangar footprint is drawn.
- Night lighting follows `uLit` (homes about 60 % at 19:30, 10 % at 02:00); street spill, stair lights and roof glow fade with it.
- To save cost, far walls facing away and covered or unseen skyline runs are compacted out of the buffers on the CPU, and buildings cast no
  shadow from roofs or copings. A buildings mesh's `instanceCount` and `drawRange` therefore change with the camera.
- Stored buildings under 10 m that stand on a platform or between the lines of a rail yard (`data/rails.json`, `data/platforms.json`) are not drawn.

### Trees and life (owner: trees and life layers)
Nothing for others to read. They assume: roads are drawn at ground + at most 0.16 m (footpaths about 0.17 m higher), and buildings stay inside their
footprints. Life draws decorative BEST buses only while `ctx.vehiclesLive` is unset. Moving vehicles run on bridge pieces too (height from
`rail.deck.js` `deckIndex` in the life worker), not in tunnels; people and parked things stay off bridges.

### Road vehicles (owner: `layers/life.models.js`, vehicle parts of `life.js`)
- `TYPES[i] = { name, len, far, make(level) }`, order fixed (BOX, MIX, PAINTS index by it). Levels 0 to 30 m, 1 to 120 m, 2 to 420 m
  (`LEVELS`), dither cross-fade; then one box to 2.2 km and light streaks to 6 km at night. Small cars share one far mesh.
- Own material `life-vehicle`; surface codes in `aLamp` are listed at the top of the vehicle section. `aAnim` = (metres driven,
  seed + .25 braking or .5 parked, 0). Parked ones carry no riders.

### Ground (owner: ground layer)
- Land and water are one mesh on the height lattice (`ctx.groundHeight`, 72 m cells split along the x=z diagonal), pushed back with
  polygonOffset factor 1, units 2. Water is only shading: it lies at ground height (0 m at sea; inland lakes follow the terrain).
- Flat things (roads, paint, paving): y = ground + 0.1 m or more, plus `polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4`.
  On slopes, split long pieces where they cross the lattice edges and diagonals, or they sink into the hill.
- `ctx.layers.ground.water(x, z)` -> signed metres to water (negative: in water), about 3 m accurate at the shore, capped at +40 on land
  and -600 offshore; null while that tile is not loaded (only tiles within about 7.5 km of the camera are). Not for workers or bakes:
  decode `data/3d/ground/s/{x}_{y}.webp` R there (514 px, 1 px border; e = (R-128)/127, metres = e*|e|*600; no file = open sea).

### Landmarks (owner: landmarks layer)
`data/3d/landmarks.json` = `[{ id, name, lon, lat, rot, h, far, clear: [[lon, lat, r m], ...] }]` (baked by `scripts/build_3d_landmarks.py`;
`rot` is unused, headings come from the footprints). `data/3d/landmarks/fp.json` holds the footprints the models are built on.
- `layers/landmarks.west.js`: Chaitya Bhoomi, Bandra station, racecourse stands, Powai (six towers), Elephanta jetty and
  cave. Its `fp.json` entries also hold mapped points: Chaitya's gate, Powai's per-tower ground (`lift`), Elephanta's pier,
  walk and stairs as `[x, z, height above the origin's ground]`, and a ground grid round the cave front.
- Trees do not read `clear`: forest trees still stand on the Elephanta stairs and hide the cave front.

### Rail (owner: rail layer: tracks, stations, metro viaducts, every bridge and flyover, road and rail)
- `ctx.layers.rail.deckHeight(lon, lat, yaw, kind)`: metres of bridge deck ABOVE THE GROUND under a thing at lon/lat heading `yaw` (radians from east,
  counter-clockwise, = `rotation.y` of a model whose front is +x); `kind` 0 road, 1 rail; 0 off a bridge or when crossing one at more than 15 degrees.
  Rail decks have the numbers of `MTL.deckH` in `bridges.js`; road decks their own heights, `data/3d/bridges.json` (`scripts/build_3d_bridges.mjs`). Stand on `groundHeight + deckHeight`. `inTunnel(...)` likewise. Traffic on roads flagged "along a bridge" uses kind 0.
- Surface rail (tracks on `data/rails.json`): rail TOP is at `groundHeight + deckHeight(.., 1) + ctx.layers.rail.railTop` (0.35 m). Put train wheels there.
  Platform tops are 1.15 m above the ground.
- Metro and monorail: rail (beam) top at `groundHeight + ELEV[line]` exactly (13, 11, 10 m as in app.js), no railTop added. Line 3 is underground: nothing drawn.
- Keep buildings and trees off `data/rails.json` (about 4 m each side of a line) and `data/platforms.json`. Rail draws platform roofs, furniture,
  entrance halls, foot overbridges and elevated OSM footways. Walk decks sit 8.1 m above ground. They are separate from vehicle deckHeight.
- `scripts/build_3d_rail.py` bakes `data/3d/rail/rail.json.gz` in local metres. Divide `platforms[].x` triples (x, z, half width) by 100.
  `r[i]` marks a roof bay from point i to i+1. Runs of two or more bays share one section. `halls[].p` and `fobs[].p` are x,z pairs in decimetres.
  Hall half width `w` is in metres along unit vector `u`, depth 7 m, front towards (-uz, ux). Crossings follow mapped bridges with gaps filled
  from platform outlines. Stair landings and clear sites for halls are inferred. Signs use station names with Marathi and Hindi where both are available.
- Static rail chunks use the zoom returned by `rail.worker.js` (12). Subtract that chunk's origin before converting positions to Float32.
  Deck and detail indices are grouped at zoom 14 and 15 for culling. The Sea Link and Atal Setu stay visible at long range.
- Road bridge decks, their asphalt, markings, barriers, piers and lamp posts are the rail layer's; the roads layer skips pieces flagged 4. Pillars of metro lines, stations and footbridges that moved out of a lane, and openings in trackside walls, are in `data/3d/posts.json`; `rail.worker.js` and `street.world.worker.js` both read it.

### Sound
- Import `makeSound` from `city3d/sound.js` and call `const sound = makeSound({ ctx })` once with the engine context.
  The caller owns the button. Call `sound.on()` in its click handler, `sound.off()` to mute, `sound.setVolume(0..1)` for level
  and `sound.dispose()` on teardown. `sound.playing` remembers the user's choice while a hidden page fades out and suspends.
- Call `sound.update(dt)` each frame after aiming the camera. It copies the view and IST clock. A timer schedules Web Audio
  on its own clock. The first `on()` builds 24 reusable voices and a stereo impulse in memory. Fades take 0.4 s and the output
  limiter caps samples at ±0.5. No audio files.
- Road class and direction come from `roadsOf` in the city worker pool. Shore sounds use `ground.water`, markets and stations
  use `life.spots.markets` and `life.spots.stands`. Local trains use the nearest car in `MTL.v3d.lists.train` and changes in
  `MTL.data().running[].loc.km` for its `ref` over city time. The joint rhythm assumes 13 m rails and 2.4 m axle spacing.
  Missing layers drop their sounds. The standalone bench has no live trains.

### Airports
- Add `airport` to the layer list. On the bench use `layers=sky,ground,roads,buildings,landmarks,airport`.
  Landmarks supplies T2 and the Navi Mumbai terminal. Aircraft belong to vehicles.
- `raw/city/venv/bin/python scripts/build_3d_airport.py` bakes `data/3d/airport/{BOM,NMI}.bin` from `data/airports.json`,
  local OSM holding positions and tower, roads and the height grid. Keep ENDS in step with the thresholds in `air.js`.
  Each file is gzip JSON relative to one z14 cell (11508_7306, 11517_7311). Surface and paint triangles are flat x,z pairs
  in centimetres. Other coordinates are metres. Paving sits 25 mm above ground, paint 37 mm.
- Static equipment, windsocks and mapped bridges hide while vehicles draws the live airside list. Only BOM has mapped
  bridges. The live list is separate and can include estimated bridges at NMI. NMI's control tower position is estimated.

### Harbour
- Add `harbour` to the layer list. Skip `life.moored(inst, spots)` when harbour is present. It replaces all three
  `boatGeo` kinds and `craneGeo`. Live ferries stay separate. For bench shots use `layers=sky,ground,buildings,landmarks,harbour`.
- Run `raw/city/venv/bin/python scripts/build_3d_harbour.py` after the ground bake. It reads local Overture features,
  railway lines and the ground water mask. Ports and shorelines are mapped. Berths, cargo and civilian traffic are estimates.
  The naval dockyard gets plain quay edges only.
- `data/3d/harbour/harbour.json` has `items` by kind, each `[x,z,angle,size,extra]` in local metres, angle in radians
  from east towards south. Size is model scale or quay length. Extra is stack tiers, quay depth scale,
  trawler mooring (1 tied in a raft, 0 alone) or canoe roll in radians.
  Each route is `[x,z,angle,legLength,turnRadius,speed,phase]` with speed in m/s and phase in turns.
  The clock is `U.uTime`. Instances share batches across tiles, with less detail past 2 and 6 km.

### People (owner: life.people.js; placing in life.js and life.worker.js)
- `new People(ctx, group)`, then each frame `begin()`, `add(seed, x, y, z, fx, fz, mode, walked)`, `end()`. Mode 0 standing,
  1 walking (`walked` in metres drives the legs, so feet do not slide), 3 talking, 5 sitting on the ground (2, a chair-height
  seat, is unused until something to sit on exists).
- Three levels, dithered across 22-28 m and 80-98 m, none past 300 m: about 1,800 / 270 / 70 triangles.
- Walkers take the footpath of each road piece where `pave >= .5`, else the road's edge. Stalls stand at the kerb facing
  the road, long side along it; seller and buyers are placed by `life.stalls.js` (below).

### Stalls (owner: `layers/life.stalls.js`; spots baked by life.worker.js)
- `STALLS[i] = { id, weight, seller: [x, z, facing], seated, geo(THREE, level) }`; `pick(seed, place)` -> index (`place` 'koli' is mostly fish).
  Twelve kinds: vegetables, fruit, flowers, vadapav, clothes, bags, canejuice, coconut, newspapers, household, fish, cobbler.
- Model space: x along the kerb, -z towards the road, y = 0; drawn 0.11 m above ground. `facing` is radians from the road towards +x.
  Level 0 (under 60 m, at most 60 stalls) is at most 3,500 triangles; level 1 under 150.
- `new Stalls(ctx, group)`, each frame `begin()`, `add(x, y, z, fx, fz, seed, d, folk)`, `end()`. Two `THREE.BatchedMesh`es,
  one material (`life-stalls`), so two draw calls plus one in the shadow pass; only the near ones cast. Rewritten only when the set changes.
- `aPaint` 1 = tarpaulin or umbrella, coloured in the shader by where the stall stands. `aLamp`: 5 the bulb, 6 goods it lights, 7 steel.

### Street furniture
- Add `furniture` to the layer list. On the bench use `layers=sky,ground,roads,buildings,trees,life,furniture`.
  It leaves lamps, signals and kerbs to roads, stalls to life and shop signs to buildings.
- Run `raw/city/venv/bin/python -B scripts/build_3d_furniture.py` after baking roads, ground, trees and life.
  Python reads local OpenFreeMap name lines, crossings, land and airport masks. It pipes these to
  `layers/furniture.bake.js`, which runs the city workers under Node with local files.
- Shelters use `bus_stops.json` and up to 12 matching route numbers from `bus.json`. A stop needs a clear site
  within 18 m. Street boards require an aligned named road. Both use one shared canvas atlas. Other placements
  are estimates. Upright objects leave 1.2 m beyond the kerb. Power equipment and wires use older neighbourhoods.
- `data/3d/furniture/index.json` lists populated z14 tiles in `tiles`. Each `{x}_{y}.bin` is gzip JSON with rows
  `[kind, x, z, angle, lift, ...]` in metres from the tile's north-west corner. Angle is the local +x axis from
  east towards south in 0.0001 radians. Local +z faces the road. Lift is footpath height in mm. Extra fields are
  stop name and route list, street name, or wire end dx, dz and height above ground in metres.
- The worker makes z16 cells. Two instance pools draw fittings within 80 m, street detail to 250 m and
  silhouettes to 600 m at high quality. The pools hold at most 124,000 triangles per pass.

### Rain (layers/rain*.js)
- `ctx.layers.rain.set(true | false)` starts and stops the monsoon over three seconds; `.on`, `.amount` 0..1, `.onThunder(wait, strength)`. Off costs nothing: no meshes, no draws.
- `uRain` (rain.weather.js, in `U` and HEAD): x amount, y lightning, zw its direction. `material()` wets every opaque surface by itself; pools form only on the keys
  `city3d-ground`, `roads-near` and `rail`. The layer owns `uHaze` while it rains: thick in the street, thin from high up.
