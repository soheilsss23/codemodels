# DUSTLINE

A browser first-person shooter in which every model, texture, sound and animation is generated in code.
No art or audio files are shipped: the level, weapons, soldiers, effects and sounds are all procedural.

Built with Three.js 0.187 (WebGL2) and plain ES modules. There is no bundler and no CDN; Three.js is vendored in `vendor/three`.

| | |
| --- | --- |
| ![Main menu](docs/menu.jpg) | ![Main street](docs/street.jpg) |
| ![Combat](docs/combat.jpg) | |

The images in `docs/` are captures of the running game. The game itself loads no image or sound files.

## Play online

The game is published with GitHub Pages from the repository root:

<https://soheilsss23.github.io/codemodels/>

Nothing is loaded from outside the repository: the page, the styles, the game code and Three.js
(`vendor/three`) are all served from this repository, over HTTPS. The empty `.nojekyll` file tells
GitHub to publish the files as they are, without a Jekyll build step, so the site is exactly the
branch content. Every path in `index.html` is relative, so the game also works from a sub-path.

After a new commit is pushed, GitHub Pages can keep serving the previous files for up to ten
minutes; a hard reload (Ctrl+Shift+R) shows the new version.

## Run

```bash
npm install      # only needed for the headless tools (smoke test, screenshot tool)
npm start        # serves the folder on http://localhost:5173 (PORT env overrides)
```

Open the URL in a desktop browser, pick a loadout and a difficulty, and press **DEPLOY**.
Click the game to capture the mouse; **Esc** pauses and releases it.
If the browser refuses pointer lock (for example inside a sandboxed frame), the game switches to a
free-cursor mode: the view follows the mouse, **Esc** pauses and **RESUME** continues.

## Controls

| Input | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim |
| Left click | Fire |
| Right click | Aim down sights |
| R | Reload |
| 1 / 2 / wheel | Switch weapon |
| Shift | Sprint |
| C / Ctrl | Crouch, slide while sprinting |
| Space | Jump, mantle over cover |
| Q / E | Lean |
| Tab | Scoreboard |
| Esc | Pause |

## What is in the game

- **Mode:** 5 v 5 team deathmatch against bots, first to 30 eliminations or 8 minutes.
- **Loadouts:** assault (KR-7 rifle), rusher (VESPER-9 SMG), breacher (BREACHER 12 pump shotgun), marksman (LONGBOW .308 bolt action with scope); each with a P-45 sidearm.
- **Difficulty:** recruit, regular, hardened, veteran. Harder bots react faster, aim better and are allowed more simultaneous attackers.
- **Map:** a 112 × 112 m desert market district with a main street, cross street, alley, lane, central plaza, an enterable warehouse and garage lit by hanging lamps, wall details (air conditioners, cables, lamps), street clutter, and a navigation grid for the bots.
- **Rendering:** procedural PBR textures with normal and ORM maps, sun shadows, ground-truth ambient occlusion, sky-visibility ambient light (interiors are darker than the street), height fog that glows toward the sun, drifting dust, wall streaks and damp patches, HDR sky with clouds, bloom, tone mapping, vignette, film grain and a separate first-person viewmodel pass. Edges are bevelled so they catch the light.
- **Game feel:** aim-down-sights for every weapon, recoil and spread, hit markers, headshots, damage falloff, tracers, shell casings, impact decals and particles, health regeneration, spawn protection, kill feed, score popups, minimap, compass and a procedural sound set with reverb and occlusion.

## Project layout

```
index.html, css/style.css   page shell and HUD/menu styles
server.js                   zero-dependency static server (serves only index.html, css, src, vendor)
src/main.js                 boot: textures, level, sky, renderer, game loop
src/config.js               weapons, loadouts, difficulty, match rules, settings
src/engine/                 util, geometry builder, texture forge, materials, sky, sky visibility, atmosphere, postfx, input, particles, audio
src/world/                  collision world, navigation grid, level kit, props, level layout
src/game/                   player, weapons and viewmodel, combat, bots, soldier models, match rules, game state
src/ui/                     HUD and menus
vendor/three/               Three.js build and the post-processing addons used
tools/                      headless smoke test and screenshot tool (development only)
ci/smoke.yml               GitHub Actions workflow for the smoke test (move to .github/workflows to activate)
docs/                       screenshots of the running game, used by this README
```

## Development tools

Both tools run the game in headless Chromium. They need the dev dependencies from `npm install` and a
Chromium binary that `tools/browser.mjs` can find (a system Chrome/Chromium, or the `@sparticuz/chromium` package).

`npm test` runs the smoke test: it boots the game without a test flag, starts a match, and checks movement,
all four loadouts, combat, match rules, the four difficulties, audio, GPU resource stability and the
pointer-lock fallback. It prints one line per check and exits non-zero if any check fails.

```bash
npm test
```

`ci/smoke.yml` is a ready-made GitHub Actions workflow for this test. GitHub only runs workflows stored in
`.github/workflows/`, so move the file there to activate it:

```bash
mkdir -p .github/workflows && git mv ci/smoke.yml .github/workflows/smoke.yml
```

`tools/shot.mjs` renders the game in headless Chromium and writes PNG files to `shots/`.

```bash
node tools/shot.mjs '[{"name":"street","x":0,"y":1.7,"z":30,"yaw":0,"pitch":0}]' 'test=1'
node tools/shot.mjs '[{"name":"play","eval":"__dbg.render(120)"}]' 'test=1&auto=1'
```

Query parameters: `test=1` (no animation loop, exposes `window.__dbg`), `auto=1` (start a match), `loadout=0..3`, `diff=recruit|regular|hardened|veteran`, `quality=low|medium|high`, `ao=0|1` (force ambient occlusion off / on; it is switched off automatically when the browser renders in software).

## Licence

The game code is MIT licensed (see `LICENSE`). `vendor/three` is Three.js, also MIT licensed (`vendor/three/LICENSE`).
