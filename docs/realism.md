# DUSTLINE — Realism roadmap (piece by piece)

Rule: **one item = one round**. Each round picks the next unchecked item, implements it fully,
screenshots it, runs the battery (test:soldier, smoke, probes) and ships. Check the box when done.

Reference basis: modern PBR pipelines (ACES tone mapping, GTAO, IBL, bloom, filmic grade —
see github.com/victorfisac/rPBR, github.com/nolmoonen/pbr, and the deferred-PBR checklist in
github.com/Maximilian-Winter/Shoonyakasha PR #8) plus the Call-of-Duty-style look targeted by
the reference sheets in `image-search/`.

## G — Graphics / rendering
- [x] **G1 Lighting ratio + filmic grade** — sun key 5.0 / hemi fill 0.45 / env 0.62 (deep shadow
      sides), exposure 1.12, subtler warm highlights, neutral saturation, tighter shadow contact.
      Before/after: `shots/g0_re.png` → `shots/g1_re.png`.
- [x] **G2 Surface detail** — per-surface normal-map strength + tiling scale (walls, road, sand);
      grunge/stain decals so big walls stop reading flat. Walls now tile at 2.4 m (was 4 m),
      road 3.6 m (was 5), sand 4.5 m (was 6); normals raised (plaster 5, concrete 6, brick 8.5,
      asphalt 5, sand 5.5, paving 6.5); shader adds blotch stains + darker base grime; sand gets
      wind ripples. Shots: `shots/g1_re.png` → `shots/g2_after.png`.
- [x] **G3 Contact occlusion** — GTAO radius 0.75→1.0 m, scale 1.25→1.5, thickness 1.15,
      blend 0.85→1.0: contact pools under cones/trucks/crates and into wall corners.
      Shots: `shots/g3_before_b.png` → `shots/g3_after_b.png`.
- [x] **G4 Road wear** — twin wheel-track decals per lane (V/H sprites with phase-locked UVs),
      9 oil blobs near stops, 6 irregular repair patches; plaza paving layers over them naturally.
      Shots: `shots/g3_after_b.png` → `shots/g4_after_a.png`.
- [x] **G5 Sky & sun** — two cloud decks (cumulus base + faster wispy layer) with silver lining,
      wide warm glare veil + tighter halo when looking into the sun (bloom picks up the disc).
      Shots: `shots/g5b_sky.png` → `shots/g5a_sky.png`, `g5b_sun.png` → `g5a_sun.png`.
- [x] **G6 Firing debris on lens** — muzzle flash light spill already lived in the effects light
      pool; added the lens half: `uDirt` in the final shader (out-of-focus specks + greasy veil)
      bumped +0.4 per player shot and +0.18…0.35 on close whizzes, decaying at 1.3/s.
      Probe: peak 0.65 under auto fire, cleared to 0; pixel diff 58% at full strength.
      Shot: `shots/g6_dirt.png`.
- [x] **G7 Per-weapon camera kick** — real recoil patterns with ADS recovery, not just viewmodel shake.
      Deterministic `pattern` drift arrays per weapon (AR climbs then S-drifts, SMG wiggles fast,
      shot/sniper mostly vertical), burst index resets after a 0.28 s pause, viewmodel roll/yaw
      follow the drift, recovery snaps back ~1.9× faster while ADS. Probe: 8/8 large-drift signs
      matched, idx reset to 0, ADS residual 0.00145 vs hip 0.00249 after 0.5 s.
- [x] **G8 Ambient motion** — heat shimmer on asphalt (uHeat mirage band, low+level camera only),
      dust motes flare when looking into the sun (forward-scatter boost), cloth/pole sway via a
      shared WIND clock (stall/shop awnings flutter with height-gated lift, power-line wires ripple
      with a mid-span aWind attribute). Probes: heat 0.785 low/level → 0 high/pitched;
      mote boost 0.997 into sun → 0 away; wind A/B 37,666 px moved. Shot: `shots/g8_heat.png`.

## E — Environment
- [x] **E1 Street clutter pass 1** — seeded barrels, pallets, tires, trash, sandbag walls along streets.
      33 seeded spots (RNG 9911) hugging walls/kerbs on all three lanes; `y` params added to
      pallet/tires/trashBags/sandbags/dumpster/cone (default 0, existing calls unchanged).
      Tris 213496 → 217548 (+4052), colliders 332 → 358. Shots: `shots/e1_west.png`, `e1_east.png`.
- [x] **E2 Building detail** — awnings/shutters/balconies/dishes already lived in kit.building;
      added the missing half: projecting **blade signs** at shop edges (55% of storefronts, double-
      sided, 5 landed), **8 catenary street cables** strung across the avenues/alleys (shared
      wind-rippled wireMat), and the **east road finally gets poles + wires** (3 poles).
      Colliders 358 → 361. Shots: `shots/e2_avenue.png`, `e2_eastroad.png`.
- [x] **E3 Vegetation** — palms, dry bushes, grass tufts at sand edges (wind sway).
      +8 palms (avenues + sand strips), 14 seeded dry bushes (new `dryBush` builder), 160 extra
      grass tufts along the border sand and building alleys (own RNG 3311 — original map untouched).
      `windify` now parameterised: fronds sway with the palm trunks (same world-phase), grass gets
      a low lift curve (0–0.3) at 1.8× amplitude. Palm wind A/B diff 63,790 px.
      Tris 217112 → 221566. Shots: `shots/e3_palms.png`, `e3_bush.png`.
- [x] **E4 Vehicles** — more wrecks, damaged bodywork, flat tires, doors ajar. (`car()` wreck/door/flat: crumpled hood, dark glass, knocked-out lamp, ajar door; 5 wrecks placed; plus shot.mjs compositor-sync fix)
- [x] **E5 Doorways & interiors** — recessed doors, dark interior planes behind windows. (transparent glass + dim-room/curtain/lit planes, recessed door leaves + interior seals, shop interior planes; **fix: wbox bevel path passed min-corner y as rbox centre — shutters/doors/steps drew half-buried & see-through; shot.mjs now captures via same-task toDataURL**) 
- [x] **Ground blending** — worn sand↔pavement transitions, chipped curbs. (segmented `kerbRun` — 1.0–1.8 m stones, joints, ~9% missing→rubble, ~26% chipped; 19 sand drifts at avenue/road ends, alley mouths, plaza edges; **capture fix: `preserveDrawingBuffer:true` + shot.mjs warm-up + page.screenshot + on-image cam stamp**)

## C — Characters (soldiers)
- [ ] **C1 Faces** — eye/brow geometry, better skin shading at close range.
- [ ] **C2 Silhouettes** — distinct gear per class: helmet types, vests, packs, ear pro.
- [ ] **C3 Hit reactions** — flinch by hit location, stagger on heavy rounds, distinct deaths
      (headshot snap vs body collapse).
- [ ] **C4 Idle & move life** — breathing, weapon-ready shifts, lean into turns, weight transfer.
- [ ] **C5 Uniforms** — procedural camo variants, dirt/wear gradients, readable patches.

## W — Weapons
- [x] **W1 Firing life** — muzzle smoke, shell ejection, bolt/rack motion on reload start. (per-shot barrel smoke puffs that build into haze; brass eject verified in flight; AR/SMG charging handles modeled as moving parts — rack 3.6 cm at u≈0.80 of empty reload + blowback jitter 0.04 on autos; sniper bolt stays static outside its cycle)
- [x] **W2 Sights** — red-dot/hofopt models for ADS on AR/SMG, correct sight picture. (SMG gains a micro red-dot on the rail — hooded window + emissive dot + tinted lens, sightY 0.069 with iron co-witness; AR holo dot verified dead-center by pixel scan; ADS screenshots `w2_sight_ar` / `w2_sight_smg`)
- [x] **W3 Recoil feel** — camera kick + recovery per weapon (pairs with G7). (per-weapon `kickRate` attack 30–44, `recoverDelay` 0.08–0.16 s, two-phase amplitude-boosted recovery; probe: attack 46–58 ms, recovery pistol 321 → sniper 521 ms, settle ≈0)
- [x] **W4 Hands** — finger index on trigger guard, support-hand placement variants per grip. (index finger gets its own curl [0.4, 0.7, 0.35] riding the trigger guard while the wrapped fingers stay at 1.4; per-weapon support pose — AR C-clamp, SMG handstop, sniper open palm via supportCurl/supportFore/supportFingers; pistol two-hand wrap unchanged)

## A — AI / bots
- [x] **A1 Marksmanship model** — first-shot delay, burst discipline, per-difficulty spread that
      punishes standing still instead of instant laser.
- [x] **A2 Tactical tools** — suppressive fire on last-known position, pre-fire corners, grenades.
- [x] **A3 Cover & peek** — use boxes/walls for peeking, reposition when suppressed.
- [x] **A4 Squad behavior** — move in pairs, flank together, callouts (voice lines from grunt/cry bank).
- [ ] **A5 Hearing** — bots react to nearby footsteps and gunfire, not just line of sight.

## Au — Audio
- [ ] **Au1 Ambience** — distant battle bed, wind shifts, reverb zones in alleys/interiors.
- [ ] **Au2 Ballistics layer** — supersonic crack by distance, muffled shots behind cover.

## UI
- [ ] **U1 Feedback** — damage-direction indicator, killstreak banners, low-ammo warning.

## Done in earlier rounds (context)
- Bot footsteps (`0b6f3bd`), three looks per team (`2a077ee`), bot pain/death voices (`6bcbb50`),
  CoD-Mobile-style touch controls + settings (`a5afbaf`), fullscreen-on-deploy for touch (this round).
