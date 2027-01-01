# Sweet Spot

A first-person 3D cricket batting game for the browser. You stand at the crease, the phone is
the bat: tilt it to put the middle of the blade behind the ball. The stroke plays itself when
the ball arrives; where the ball meets the willow decides everything.

Three.js · TypeScript · Vite · WebGL · Device Orientation · Web Audio · no backend.

## Run it

```bash
npm install
```

```bash
npm run dev
```

Open the printed URL. On a desktop the mouse (or arrow keys / WASD) moves the bat.

```bash
npm test
```

```bash
npm run build
```

`dist/` is a static site with relative paths – it can be hosted from any folder on any static host.

```bash
npm run preview
```

Browser smoke test (phone-sized viewport, synthetic tilt, a full 12 Ball Challenge). Needs the
preview server running and Playwright installed globally:

```bash
NODE_PATH=$(npm root -g) npm run e2e
```

## Put it on your phone (HTTPS is required for motion sensors)

Browsers only deliver gyroscope data on `https://` pages. Any of these work:

- **GitHub Pages** – this repo ships `.github/workflows/pages.yml`. In the repository go to
  Settings → Pages → Source: **GitHub Actions**. Every push to `main` then tests, builds and
  publishes to `https://<user>.github.io/slipcric/`.
- **Cloudflare Pages** – connect the repo; build command `npm run build`, output directory `dist`.
- **Vercel** – import the repo; framework preset "Vite" (build `npm run build`, output `dist`).
- **Local network** – `npm run dev -- --host` only gives `http://`, so motion will not work;
  use a tunnel that provides HTTPS if you want to test a local build on a phone.

### Testing on a real iPhone

1. Open the HTTPS URL in **Safari** (iOS 13+). Hold the phone upright or sideways – both work.
2. Tap **Play**, then **Tap to Enable Motion** and allow "Motion & Orientation Access".
   If you tapped "Don't Allow": close the tab, reopen it and try again (iOS remembers the
   answer per page load); in a home-screen app, remove and re-add it.
3. Hold the phone the way you want "bat in the middle" to feel and keep still while it calibrates.
4. Tilt left/right to move the bat across the stumps, tilt towards/away from you to raise/lower it.
   **Recalibrate** (bottom-left) at any time. Settings has sensitivity, invert vertical,
   left-handed mode and a control-scheme switch (motion / touch-drag).
5. "Add to Home Screen" gives a full-screen app (manifest + service worker included).

iOS has no Vibration API, so haptics are Android-only; the edge is still clearly audible.

## How it plays

| Contact | Result |
|---|---|
| 97–100 (dead centre of the sweet spot) | Six |
| 88–96 | Four |
| 70–87 | 1–3 runs |
| 45–69 | Weak contact |
| < 45 | Poor contact / toe / splice |
| Ball centre beyond the edge band | Physical edge – keeper, three slips and gully react |
| Feather | A faint tick and a tiny buzz, the bowler appeals, the umpire's verdict is a coin flip |

A middled ball is never turned into a random outcome and the bat is never moved for you.
Practice mode has an optional, clearly labelled forgiving sweet spot.

Modes: **Practice** (no wickets, slower, aids), **12 Ball Challenge** (12 balls, 3 wickets,
local best), **Survival** (one wicket, pace rises).

## Developer panel

Press `` ` `` or `F2`, tap with three fingers, or add `?dev=1`. It shows FPS, draw calls,
sensor values and contact data, and can force delivery types, seeds, catch/drop outcomes,
autopilot aims (middle, four, edges, feather, miss), slow motion and the collision outline.
`?seed=123` makes deliveries repeatable; `?quality=low|medium|high` picks a preset.

## Layout

```
src/core         Config (all tuning), DeliverySim (headless rules + physics), Game, loop
src/physics      ball flight, bounce, bat collision, contact quality, shot, stumps, deliveries
src/systems      catching/fielding AI, scoring, audio, haptics, difficulty, performance, storage
src/input        calibration maths, motion / mouse / touch controllers
src/animation    procedural character rig, bowling and fielding animation
src/entities     bat, ball, stumps, bowler, fielders, officials
src/environment  sky, lighting, grass, pitch, crowd, stadium
src/camera       first-person and cinematic cameras
src/ui, src/modes, src/debug
tests            33 unit tests: physics, contact model, catching, dismissals, modes, motion maths
```

## Status

**Done and verified here** (unit tests, production build, and a headless-browser run with
screenshots): all three modes, ball physics with swing and bounce, swept bat collision that
matches the visible bat, sweet-spot scoring, edges, slip cordon with catch / drop / falls
short, bowled / played on / caught behind / caught in the field, feather-edge appeal,
cinematic cameras with tap-to-skip, HUD, per-ball card with impact diagram, results screen,
settings, synthesised audio, haptics calls, PWA shell, developer panel, seeded deliveries.

**Needs a real device – not tested by the author of this build:**

- Motion controls on an actual iPhone and Android phone (permission prompt, landscape axis
  mapping in both rotations, feel of the sensitivity and smoothing). The maths is unit-tested
  and was driven with synthetic sensor samples in a browser, nothing more.
- Frame rate. The only browser available during development was a software renderer.
- Haptic strength on Android, audio unlock on iOS, home-screen install.

**Not built yet:**

- LBW and pads (the sim has a single place to add it: `DeliverySim.afterBat`).
- A true replay system – only the ball's trail is recorded.
- A visible striker body in the cinematic cameras; the first-person bat is hidden there.
- Bowler walks back to the mark (currently cuts back).
- Changing shadow/crowd quality applies after a reload.
- Recorded audio and motion-captured animation; everything is procedural.

Asset and licence information: [ASSETS_LICENSE.md](ASSETS_LICENSE.md).

## Player model pipeline

Every character (batsman, bowler, keeper, fielders, umpires) is one skinned model,
`public/models/player.glb`, plus a lighter `player_lod.glb` for distant figures. Both are
generated, not hand-edited:

```bash
pip install bpy            # Blender as a Python module (Python 3.13)
git clone https://github.com/makehumancommunity/mpfb2
mkdir -p ~/.config/blender/5.3/extensions/user_default
ln -s "$PWD/mpfb2/src/mpfb" ~/.config/blender/5.3/extensions/user_default/mpfb
python tools/blender/build_player.py public/models/player.glb
```

Add `--preview=<dir>` to also render reference stills with Cycles. At run time
`src/animation/PlayerModel.ts` drives the model's bones from the game's logical skeleton and
solves both arms so each glove stays on the bat handle. If the model fails to load the game
falls back to the old simple figure.

After building, the models are compressed with meshopt (the game loads them with `MeshoptDecoder`):

```bash
npx @gltf-transform/cli meshopt player.glb public/models/player.glb --level medium
```

## Developer switches (add to the address)

| Switch | What it does |
|---|---|
| `?quality=low` / `medium` / `high` | Picture quality. Low: painted crowd, no shadow maps. Medium: one tier of instanced crowd, 1024 shadow map, two shadow-casting floodlights at night. High: every seat instanced, 2048 shadow map, four shadow-casting floodlights. |
| `?time=night` | Floodlit match (stadium only). |
| `?pitch=hard` / `green` / `dusty` | How the pitch bounces and turns (`src/physics/PhysicsSettings.ts`). |
| `?venue=turf` | Indoor-style turf arena. |
| `?perf=1` | Frame profiler. Run it on the device you care about; after about half a minute it shows processor and graphics-chip time per part of the scene. |
| `?audit=1` | Five fixed test cameras, a screenshot and frame time from each. |
