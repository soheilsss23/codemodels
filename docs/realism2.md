# DUSTLINE realism round 2 (vehicles, props, characters, lighting)

Goal: the scene should read as a modern, believable city, not a 2000s-style block world.
Each item is one round: research, change, verify with a shot and the battery, commit, push, report.

## Research basis

- **Car proportions**: average sedan 180–192 in long, 70–74 in wide, 55–58 in tall; Toyota Corolla
  182.3 in / 70.1 in / 56.5 in, wheelbase 106.3 in; Honda Civic 184 in / 70.9 in / 55.7 in, wheelbase 107.7 in
  (https://realsizecompare.com/car-size-comparison, https://10federalstorage.com/blog/average-car-dimensions).
  Current `car()` is close to these numbers (about 4.3 m long, 1.78 m wide, 1.42 m tall, 2.76 m wheelbase).
  The problem is shape, not size.
- **Realism drivers** (Digital Foundry on GTA 6, Leonida interview): ray-traced global illumination and
  reflections, physically based materials, cinematic light placement, atmosphere, detail on models, and
  above all natural animation (https://www.eurogamer.net/digitalfoundry-2025-gta-6-trailer-2-tech-breakdown-incredible-realism-impressive-rt-astonishing-detail,
  https://tech.yahoo.com/gaming/articles/gta-6-looks-movie-asked-121815235.html).

## Items (in order)

1. **Car body shape**: replace the straight extruded sides with a body that narrows toward the roof
   (tumblehome), rounds the corners of the plan view, and has a curved hood and tail. Build the body
   with a lofted cross-section along the car's length (length = local Z). Keep the existing
   dimensions. Verify with a rear 3/4 shot and a side shot against the sedan proportions above.
2. **Wheels and arches**: visible rims and tyres that protrude slightly past the body, with round
   arches. Verify from the rear corner.
3. **Glass**: windscreen and side glass follow the new body curve, with a darker tint and a clear
   reflection band.
4. **Material pass**: paint clearcoat look, rubber tyres, worn plastic trim, PBR roughness per surface.
5. **Sandbags**: rounded pillow shape. Note: the sandbox renders with `detail 0`, so the shape is
   checked with a low-poly test, and the detail-2 version is verified on GPU only.
6. **Lighting and atmosphere**: light placement along streets, a warm sun key, and a visible haze
   in the distance. Verify on several wide shots.
7. **Character animation**: natural walk, run, cover and turn transitions. Verify with `gait.mjs`
   numbers and a frame sequence, not one still.

## Constraints

- This environment renders without a GPU (`GeoDetail.level = 0`). Shape changes that depend on
  geometry detail can only be checked on a real GPU, and that caveat must be stated in each report.
- Triangle budget: the menu footer shows 276,450 triangles. A change that raises it a lot needs a
  reason and a note.

## Status (round 2)

- 1 Car body shape: done (`72409c8`, `d74f97c`). Colour tone (`0xd8d4c8`) is the intended palette, not a bug.
- 2 Wheels and arches: partly done (`26640e8`). Tyres protrude; the round arch opening is not verified.
- 3 Glass: partly done (`05c4359`). Darker tint and a reflection band; curve match and band not verified on the windscreen.
- 4 Materials: partly done. Tyres (`d521033`) and bumpers (`6b330e7`) use own PBR materials. Clearcoat deferred: it needs MeshPhysicalMaterial, and `patchWorld` patches MeshStandardMaterial, so it needs a GPU check first.
- 5 Sandbags: done (`0485155`). Lofted pillow bags, about 100 triangles each. Shape checked with `tools/dev/bagcheck.mjs`.
- 6 Lighting and atmosphere: base present (warm sun, shadows, height fog in `atmosphere.js`). A denser fog (0.0052) made no visible change, so it was reverted. Street-lamp placement not yet tuned.
  Round 6 measurement (`shots/g6_before_street.png` vs `g6_final_street.png`, camera 0,1.7,30, `test=1&auto=1`, mean luminance in boxes): distant buildings 147.8 → 166.3, mid 121.8 → 130.4, street 82.2 → 89.0. The 0.0034 → 0.0053 trial changed distant buildings by only +4.6, so the first attempt was too weak. Set `installFog(sky.sunDir, { density: 0.012 })` in `src/main.js`. Haze at 200 m, from the shader formula (horizontal ray, camera 1.7 m, falloff 0.085, exp(-1.7×0.085) ≈ 0.865): density 0.0034 → ≈44%, 0.0053 → ≈60%, 0.012 (shipped) → ≈87%. The shipped value is stronger than the 60% target that was proposed; it was kept by the user's choice. Still open: the haze-to-sky colour match at a measured distance was not checked.
- 7 Character animation: `gait.mjs` and `transitions.mjs` pass. Open issue: planted foot twist of 1.10 rad in "turn on the spot". The clamp at ±1.1 in `soldier.js` is the cause. Tried and rejected: clamp ±0.8 (twist 0.80 but strafe unchanged, foot out of step with body); heel/toe pivot past 1.0 rad (twist rises to 1.25, the metric counts yaw). Planted-foot slide metric was tried and dropped: it reads 0.00 by construction because a planted foot is pinned in world space. Left open: needs a visual-based check (`tools/dev/turn_frame.mjs` renders frames) before any fix.

## Open issue: support hand on the rifle (measured)

- Support point of the rifle (`gunmodels.js`, `support: [0, -0.026, -0.31]`) at low ready is about 24 cm from the left palm.
- Cause: the reach limit `SUPPORT_REACH` (0.87) and the floor `-0.25` in `soldier.js` keep the hand short of the foregrip.
- Tried and reverted: reach 0.95, 0.98 and 1.0 (0.95 and 0.98 fail `ik all`; 1.0 cuts the gap to 14 cm but breaks aim); shoulder moved forward by 6 cm (gap 10 cm, `ik all` fails at aim 1).
- A real fix needs shoulder, elbow and reach changed together, with a foregrip wrap target (C-clamp, per the references in the round 2 research).
- Low-ready pose (this round): `LOW` raised to `p: [0.12, 0.04, -0.15]`, `r: [-0.4, 0.4, 0.1]`, bringing the stock closer to the chest. Stronger shifts (`p y 0.06`, `p z -0.12`, `r x -0.3`) fail `ik all` (support hand off 22–37 mm). Still open: the support arm crosses the chest and the foregrip gap is not closed. First-person references so far: 3 usable (Warzone first-person, a Reddit first-person MW frame, and a BO6 first-person frame, which is actually a CS2 broadcast and was excluded). Target is 10.
