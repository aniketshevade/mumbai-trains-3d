# The street game: contract

An open-world city game in the real Mumbai of this site: a young person on foot who can ride everything that moves. The feel to
aim for is a modern open-world game (third-person camera, weight, instant control, things to do everywhere). **No violence at all**:
no weapons, no fighting, no hitting people, no stealing from drivers, no police chases, no crashes with injuries. Traffic brakes,
people step aside, vehicles bump softly. Parked vehicles are borrowed. Do not use the name, logo, fonts, sounds or interface of
any existing game, and no real brands except those already on the site (BEST, railway lines).

`city3d/CONTRACT.md` still holds (coordinates, `ctx`, materials, light, budgets, own files only, no downloads, no new dependencies,
no git changes, no server start or stop). Coordinates: local metres, x east, y up, z SOUTH. Heading `head`: degrees clockwise
from north, so forward = (sin head, -cos head) in (x, z). Models have their front on **+x**, up +y, right +z, wheels on y = 0;
`rotation.y = (90 - head) * PI / 180`. Pitch is nose up in degrees, roll is right side down in degrees.

## Files and owners
| file | what | owner |
|---|---|---|
| main.js, input.js, fleet.js, ../../street.js, ../core.js | loop, foot, camera, getting in and out, controls, list | lead (do not edit; ask in your report) |
| character.js (+ character.*.js) | the two people, clothes, animation, portraits | character |
| road.js (+ road.*.js) | all road vehicles: bodies and driving | road |
| air.js (+ air.*.js) | helicopter and plane | air |
| boat.js (+ boat.*.js) | boats | boat |
| train.js (+ train.*.js) | trains the player drives | train |
| ../street.world.js (+ ../street.world.*.js) | ground, decks, roofs, obstacles | world |
| ../layers/life.js, life.worker.js | traffic and people that react | traffic |
| hud.js, ../../game.css | everything on the screen | hud |
| missions.js (+ missions.*.js) | things to do, money, places to find | missions |
| audio.js | engines, horns, steps, rotor, chimes | audio |

## `G`, handed to every module
`G.ctx, G.map, G.MTL, G.THREE, G.world, G.root` (the HUD's element), `G.me` { x, y (feet), z, head, v, vy, air, state, emote }: while riding it is
the vehicle's place. `state`: idle walk run jump emote ride. `G.ride` (or null), `G.left` (vehicles left standing), `G.near` (what F would do:
`{ d, id, name, ride | car }` or null), `G.cam` { yaw, tilt, view 0 near 1 far 2 eyes }, `G.save` { who, look, rupees, done, found } + `G.store()`, `G.input` (input.js),
`G.dt`, `G.paused`, `G.waiting` (map data still loading), `G.fleet`.
`G.enter()` (F), `G.leave(force)`, `await G.call(id)` (bring a vehicle from the list), `await G.goTo(x, z, head, y)` (travel at once, with a fade),
`G.spot(x, z, head, room)` clear place in the left lane of the nearest road, `G.move(o, dx, dz, r, wet)` slide a circle, `G.floor(x, z, y, head)`, `G.hit(x, z, r, y)`,
`G.recover()`, `G.toast(text, { kind })`, `G.pay(rupees, why)`, `G.load(name)` import a sibling module with the right version stamp
(never import siblings with a bare path from a module that is itself loaded this way, unless they are only yours).
`G.guide(x, z, label)` shows the way there on the map (`G.guide(null)` clears it), `G.marks` = [{ x, z, color, label (1 or 2 letters), size, edge: false to hide off the map }]
are drawn on the map (missions fills it).
The hud shows: `G.emit('task', { title, text, left: seconds or null, done, of } | null)` the job in hand (send again only when something changed; `left` once a second),
`G.emit('card', { title, text, rows: [[label, value]], pay, again: id })` the result of a job, `G.toast(text, { kind: 'good'|'info' })`. It lists jobs from
`G.parts.missions.list()` -> [{ id, title, text, x, z, pay, done }] and starts one with `.start(id)`, stops with `.stop()`.
Events: `G.listen(type, fn)` returns the undo; `G.emit(type, data)`. Types: start stop key ride(ride|null) view(n) jump land(speed) emote toast money fade(bool) escape
character(changed who/look), bump(strength 0..1), horn, checkpoint, mission(state), route(points|null), garage(open|bool), map, phone.

## A part (character, hud, audio, missions)
`export async function makeX(G) -> { update(dt), dispose() }`. update runs every frame after movement and after the vehicle has moved,
before the camera is aimed. Never throw; never allocate much per frame.
- character: `makeCharacter(G)`: draws the person at `G.me` (foot) or in the vehicle's seat (`G.ride.seat`, `G.ride.root`), hidden in view 2 (eyes).
  Also `people: [{ id: 'f'|'m', name, looks: [{ name }] }]`, `portrait(id, look, w, h) -> Promise<dataURL>` for the picker, `set(id, look)` (saves, emits `character`).

## A vehicle module (road, air, boat, train)
```js
export async function place(G, id)            // optional: where a called one stands -> { x, y, z, head } or null; default is G.spot
export async function make(G, id, spot)       // -> ride. spot: { x, y?, z, head, seed?, tint?, here? } (here: it replaces a parked car exactly)
ride = {
  id, name, kind, x, y, z, head, pitch, roll, v,     // y = wheels / skids / waterline; v metres a second along the heading
  size: { L, W, H }, root,                           // root: an Object3D in ctx.scene that the module places itself
  seat: { x, y, z, pose: 'bike'|'scooter'|'car'|'stand'|'cycle'|'push', show: bool, lean? },   // hip point in the model, front +x
  cam: { dist, height, tilt? }, eyeAt() -> [x, y, z],   // third-person arm; driver's eyes in the world
  rpm (0..1), throttle, skid (0..1), lights, horn,   // for audio and hud
  update(dt, input), idle(dt),                       // ridden; left standing (cheap, may do nothing)
  canExit(), whyNot(), exitSpot(), recover(), taken(bool), keep: false to vanish when left,   // all optional
  dispose()
}
```
`input`: f (-1..1 gas or brake/reverse), r (-1..1 right), side (Q/E), up (Space), down (C), run (Shift), brake (Space), horn (H), `hit('lights')`.
Move with `G.move` (circles; use two or three along a long vehicle) and stand on `G.floor(x, z, y, head)`. On a hard stop emit `bump`.

## The world (street.world.js)
Existing: `ensure(x, z, r)` true when loaded, `wall(x, z, r, y?)` -> `{ d, nx, nz }` nearest building wall (negative d inside), `road(x, z, max, ok)`, `sea(x, z)`.
To come: `floor(x, z, y, head)` height of what one stands on when at height y (road or footpath, bridge deck, roof, platform), `hit(x, z, r, y)` like
wall but also trunks, poles, parked and moving vehicles (`kind`), `roof(x, z)` -> roof height or null, `route(x0, z0, x1, z1)` -> road path for the map
(`[[x, z], ...]`), walls that end at the roof (nothing is hit from above it), bridges as roads. main.js falls back to plain ground without them.

## Traffic (life.js), as `ctx.layers.life.game`
`near(x, z, y, r)` -> `[{ key, type (TYPES name), moving, x, y, z, head, size: { L, W, H }, seed, tint: [r, g, b], tint2 }]`, `take(key)` hides a parked one for good,
`solid(x, z, r, y)` -> the same shapes for bumping. `ctx.player` = { x, y, z, head, v, r, L, riding, kind, horn } or null is set by main.js each frame:
vehicles behind it slow and stop, wait, and catch up; people step out of its way.

## Budgets on top of the city (high, 1440x900, M4)
Character 0.3 ms and 12,000 triangles; a vehicle 0.3 ms and 25,000; world queries 0.4 ms; traffic + 0.5 ms; hud 0.4 ms (no layout reads per frame);
missions 0.3 ms. No garbage per frame worth naming. Everything `dispose()`d: G.stop() and a new start must leave no meshes behind.

## Trying it
`node scripts/play3d.mjs out.jpg "18.9330,72.8258,10" "await G.call('auto'); return await G.sim([[4,{f:1}],[2,{f:1,r:.5}]], 1)" --t 16:30`
opens the real app, enters the street there and runs your script; `G.sim([[seconds, input], ...], every)` plays quickly without drawing and returns samples, then the picture is taken.
Put `press: ['enter']` in an input for single presses. Good places: Marine Drive 18.9330,72.8258 · Dadar 19.0195,72.8415 · Fort 18.9330,72.8333 · Bandra W 19.0600,72.8300 ·
under the flyover 19.0290,72.8570 · Gateway 18.9225,72.8343 · BKC 19.0660,72.8680. One browser runs at a time for all agents: do the arithmetic parts in
plain node where you can, batch checks into one call, keep a run under a minute, and look at every picture you take, hard.
A 404 for a part somebody else is still writing is normal.
