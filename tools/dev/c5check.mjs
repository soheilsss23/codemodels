// C5 uniforms probe (browser, real textures): three camo patterns that differ, each with its own
// flat-colour spot; each squad variant wears its own pattern; the trousers and sleeves are weathered
// (mud low down, dust on the lower sleeves), with the amount set per variant.
//   node tools/dev/c5check.mjs
import { spawn } from 'node:child_process';
import { launch, openPage } from '../browser.mjs';

const PORT = 5199;
const server = spawn('node', ['server.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));
const browser = await launch({ width: 640, height: 360 });
let failed = false;
try {
  const { page, errors } = await openPage(browser, `http://localhost:${PORT}/?test=1`, { log: false });
  await page.waitForFunction('window.__ready === true', { timeout: 240000 });
  const res = await page.evaluate(async () => {
    const g = window.__dbg.game;
    const mod = await import('/src/game/soldier.js');
    const out = { checks: [], errors: [] };
    const check = (name, ok, detail) => out.checks.push({ name, ok: !!ok, detail: String(detail) });
    const S = g.tex.surfaces;

    const models = [0, 1, 2].map((v) => new mod.SoldierModel(g, 'blue', v)); // first build fills the calibration

    // ---- 1. the three camo patterns are different textures
    const px = (t) => {
      const img = t.map.image;
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const x = c.getContext('2d');
      x.drawImage(img, 0, 0);
      return x.getImageData(0, 0, img.width, img.height).data;
    };
    const A = px(S.camo); const B = px(S.camoB); const C = px(S.camoC);
    const diff = (P, Q) => { let n = 0; const N = P.length / 4; for (let i = 0; i < N; i++) if (Math.abs(P[i * 4] - Q[i * 4]) > 24) n++; return n / N; };
    const dAB = diff(A, B); const dAC = diff(A, C); const dBC = diff(B, C);
    check('C5 the three camo patterns differ', Math.min(dAB, dAC, dBC) > 0.25, `differing texels A-B ${(dAB * 100).toFixed(0)}%, A-C ${(dAC * 100).toFixed(0)}%, B-C ${(dBC * 100).toFixed(0)}%`);

    // ---- 2. each pattern's flat spot is uniform in its own texture
    const cal = mod.camoCalibration();
    const spotVar = (P, cw, ch, u, v) => {
      // same indexing as calibrate(): u = (x + 0.5) / N, v = 1 - (y + 0.5) / N
      const N = ch; const cx = Math.round(u * N - 0.5); const cy = Math.round((1 - v) * N - 0.5);
      let mn = 255; let mx = 0;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const L = P[((cy + j) * N + cx + i) * 4]; mn = Math.min(mn, L); mx = Math.max(mx, L); }
      return mx - mn;
    };
    const srcs = [[A, S.camo], [B, S.camoB], [C, S.camoC]];
    const spreads = srcs.map(([P, t], i) => spotVar(P, t.map.image.width, t.map.image.height, cal[i].u, cal[i].v));
    check('C5 each pattern has a quiet flat spot', spreads.every((s) => s <= 24), `spot spreads ${spreads.join(', ')} (weave noise floor ≈18, limit 24)`);
    check('C5 the flat spots differ between patterns', new Set(cal.map((c) => c.u.toFixed(4) + c.v.toFixed(4))).size === 3,
      cal.map((c) => `(${c.u.toFixed(3)},${c.v.toFixed(3)})`).join(' '));

    // ---- 3. each variant wears its own cloth pattern
    const clothOf = (m) => m.hips.children.find((c) => c.isMesh).material;
    // every mesh under a group that uses this soldier's cloth material (gear is flat-coloured, filtered in lumBand)
    const clothMeshes = (grp, m) => { const out = []; grp.traverse((c) => { if (c.isMesh && c.material === clothOf(m)) out.push(c); }); return out; };
    const srcImg = [S.camo.map.image, S.camoB.map.image, S.camoC.map.image];
    const matches = models.map((m, v) => clothOf(m).map && clothOf(m).map.image === srcImg[v]);
    check('C5 each variant wears its own camo pattern', matches.every(Boolean), `variant map matches ${matches.join(', ')}`);

    // ---- 4. weathering on the real geometry: mud low down the shins, dust on the sleeves
    // luminance of the cloth vertices (flat gear skipped by its shared texel) in a height band
    const lumBand = (meshes, y0, y1) => {
      let s = 0; let n = 0;
      for (const mesh of meshes) {
        const pos = mesh.geometry.attributes.position; const col = mesh.geometry.attributes.color; const uv = mesh.geometry.attributes.uv;
        const cnt = new Map();
        for (let i = 0; i < uv.count; i++) { const k = uv.getX(i).toFixed(5) + ',' + uv.getY(i).toFixed(5); cnt.set(k, (cnt.get(k) || 0) + 1); }
        let flatKey = null; let best = 0;
        for (const [k, c] of cnt) if (c > best) { best = c; flatKey = k; }
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i);
          if (y < y0 || y > y1) continue;
          if (uv.getX(i).toFixed(5) + ',' + uv.getY(i).toFixed(5) === flatKey) continue;
          s += (col.getX(i) + col.getY(i) + col.getZ(i)) / 3; n++;
        }
      }
      return n ? s / n : NaN;
    };
    // shins are built around the knee: the bottom band is near the ankle
    const shinRatio = (m) => { const ms = clothMeshes(m.shinL, m); return lumBand(ms, -0.42, -0.3) / lumBand(ms, -0.12, 0.0); };
    const rat = models.map(shinRatio);
    check('C5 mud on the shins (bottom darker than top)', rat.every((r) => r < 0.9), `bottom/top ratio ${rat.map((r) => r.toFixed(2)).join(', ')}`);
    // more wear = more mud: variant 2 (wear 1.25) muddier than variant 1 (wear 0.7)
    check('C5 dirt amount follows the variant wear', rat[2] < rat[1], `wear 1.25 → ${rat[2].toFixed(3)}, wear 0.7 → ${rat[1].toFixed(3)}`);
    // the upper sleeve top is lighter (shoulder rub) than the sleeve's lower part
    const sleeveRatio = (m) => { const ms = clothMeshes(m.armL, m); return lumBand(ms, -0.05, 0.05) / lumBand(ms, -0.26, -0.18); };
    const sr = models.map(sleeveRatio);
    check('C5 the shoulder rubs lighter than the lower sleeve', sr.every((r) => r > 1.0), `top/bottom ratio ${sr.map((r) => r.toFixed(2)).join(', ')}`);

    // ---- 5. the chest team patch sits on a dark rim
    const hasRim = models.map((m) => m.chest.children.some((c) => c.geometry && c.geometry.attributes.color && c.material && c.material.color && c.material.color.r < 0.05));
    check('C5 the chest patch sits on a dark rim', hasRim.every(Boolean), `rim meshes present ${hasRim.join(', ')}`);

    for (const m of models) m.root.removeFromParent();
    return out;
  });
  for (const c of res.checks) { console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`); if (!c.ok) failed = true; }
  for (const e of res.errors) { console.log('ERROR ' + e); failed = true; }
  if (errors && errors.length) { console.log('console/page errors:', errors.slice(0, 3)); failed = true; }
} catch (e) {
  console.log('C5 probe crashed:', e && e.message);
  failed = true;
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? 'C5 UNIFORMS: FAIL' : 'C5 UNIFORMS: PASS');
process.exit(failed ? 1 : 0);
