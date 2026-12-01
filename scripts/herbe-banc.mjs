// Le banc de l'herbe : ce qui apparaît devant l'œil, en chiffres, et un film. Sans écran ni son, sur une version construite et servie.
//   node scripts/herbe-banc.mjs couronnes <adresse> <carte,…> [qualité]   par couronne de distance : le sol avec et sans herbe (teinte, contraste), et ce
//                                                                        que change la seule avance de l'œil (5 m), la caméra immobile
//   node scripts/herbe-banc.mjs point <adresse> <carte,…> [qualité]       un point du bas-côté qui s'approche de 120 m à 3 m : sa teinte, son contraste
//   node scripts/herbe-banc.mjs suite <adresse> <carte,…> [qualité] [m par image] [images] [image.png]   ce qui change d'une image à la suivante, une fois le déplacement de l'œil
//                                                                        compensé par la profondeur (tout le décor) ; l'image montre où
//   node scripts/herbe-banc.mjs film <adresse> <carte> <dossier> [qualité] [km/h] [vue] [départ m] [secondes] [largeur] [hauteur] [image.…]
// L'adresse : http://127.0.0.1:4251/dist-avant, par exemple.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium, firefox } from 'playwright';

const [what, base, maps, ...rest] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RINGS = [3, 8, 14, 20, 28, 36, 46, 60, 80, 110, 160];
/** Des endroits où le bas-côté se voit : abscisse du tracé (m). */
export const SPOTS = { circuit: [560, 1330, 2300], col: [900, 5150], foret: [260, 1400], aerodrome: [240, 3860], essais: [420, 1200] };

export async function launch(kind = process.env.NAV ?? 'chromium') {
  if (kind === 'firefox') return firefox.launch({ headless: true, firefoxUserPrefs: { 'media.volume_scale': '0', 'webgl.force-enabled': true } });
  return chromium.launch({ headless: true, args: ['--use-angle=gl', '--ignore-gpu-blocklist', '--mute-audio', '--enable-webgl-developer-extensions', '--disable-gpu-vsync', '--disable-frame-rate-limit'] });
}

export async function open(browser, { base, map, quality = 'medium', width = 1600, height = 900, car = 'compact', extra = '' }) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => console.error('page :', e.message));
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/lazy init|After reporting|parallel_shader|swizzle|preload/i.test(m.text()) && console.error('console :', m.text().slice(0, 1200)));
  await page.goto(`${base}/jeu.html?nopause=1&lang=fr&shot=1&fixe&map=${map}&car=${car}&opponents=0&quality=${quality}${extra}`);
  await page.waitForFunction(() => globalThis.game, null, { timeout: 60000 });
  await page.evaluate(() => void globalThis.game.start());
  await page.waitForFunction(() => globalThis.game.session, null, { timeout: 180000 });
  await sleep(400);
  await page.evaluate(install);
  return page;
}

/** Dans la page : la boucle du jeu s'arrête, on dessine à la demande. */
function install() {
  const g = globalThis.game, s = g.session;
  document.querySelectorAll('#hud, .hud, #sound, #touch').forEach((e) => (e.style.display = 'none'));
  s.hud.root.style.display = 'none';
  s.frame = () => {};
  g.client?.send?.({ type: 'pause', paused: true });
  const line = s.map.routes[0].line, closed = s.map.routes[0].closed;
  const cum = [0];
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const L = cum[cum.length - 1];
  const raw = (d) => {
    d = closed ? ((d % L) + L) % L : Math.min(Math.max(0, d), L - 0.01);
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
    const f = (d - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]), a = line[lo], b = line[hi];
    return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])];
  };
  // Le tracé est une ligne brisée : lissé, pour que la caméra ne tremble pas.
  const at = (d) => {
    const p = [0, 0, 0];
    for (let k = -4; k <= 4; k++) { const q = raw(d + k); for (let i = 0; i < 3; i++) p[i] += q[i] / 9; }
    const a = raw(d - 6), b = raw(d + 6);
    return { p, h: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  };
  const under = { height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 };
  const renderer = s.renderer, gl = renderer.getContext(), cam = s.camera;
  const V3 = cam.position.constructor;
  const B = (globalThis.bench = {
    L, at, t: 0, focus: [0, 0, 0], under,
    /** Pose caméra et voiture : s (m), recul, hauteur, tangage, écart en travers ; sans voiture, elle est cachée. */
    pose(d, o = {}) {
      const back = o.back ?? 6.2, c = at(d), e = at(d - back), side = o.side ?? 0;
      const h = back > 0.5 ? Math.atan2(at(d + 10).p[1] - e.p[1], at(d + 10).p[0] - e.p[0]) : c.h;
      const yaw = h + (o.yaw ?? 0), pitch = o.pitch ?? -0.1;
      const ex = e.p[0] - Math.sin(h) * side, ey = e.p[1] + Math.cos(h) * side;
      const ez = s.map.ground(ex, ey, under).height + (o.up ?? 2);
      cam.up.set(0, 1, 0);
      cam.position.set(ex, ez, -ey);
      cam.lookAt(ex + Math.cos(yaw) * Math.cos(pitch), ez + Math.sin(pitch), -(ey + Math.sin(yaw) * Math.cos(pitch)));
      cam.fov = o.fov ?? 58;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      const z = s.map.ground(c.p[0], c.p[1], under).height;
      B.focus = [c.p[0], c.p[1], z + 0.5];
      const m = s.cars[0].model;
      m.root.visible = !!o.car;
      if (o.car) {
        m.setPose([c.p[0], c.p[1], z + 0.45], [Math.cos(c.h / 2), 0, 0, Math.sin(c.h / 2)]);
        m.selectLod(cam, innerHeight);
        m.update(m.state);
      }
    },
    draw(time) {
      if (time !== undefined) B.t = time;
      s.mapScene.light(s.scene, renderer, B.focus);
      s.mapScene.update(cam, B.t);
      renderer.render(s.scene, cam);
    },
    /** Comme en jeu : anticrénelage, échelle, netteté. */
    full(time) {
      B.t = time;
      s.mapScene.light(s.scene, renderer, B.focus);
      s.mapScene.update(cam, B.t);
      g.pipeline.render(s.scene, cam, s.boxes);
    },
    /** L'image et la distance de chaque pixel. `hide` : ce qu'on ne dessine pas. */
    shot(hide = () => false, update = true) {
      const p = g.pipeline;
      p.resize();
      B.rt ??= p.colour('banc', 0, true);
      if (!B.depth) {
        B.depth = p.colour('banc-profondeur', 0, false);
        B.pass = new p.taa.constructor(`precision highp float; precision highp sampler2D; uniform sampler2D uDepth; uniform vec2 uPlanes; uniform vec2 uLens; uniform vec2 uSize; out vec4 color;
void main() { float d = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r; float z = uPlanes.x * uPlanes.y / (uPlanes.y - d * (uPlanes.y - uPlanes.x));
  vec2 n = 2.0 * gl_FragCoord.xy / uSize - 1.0; float r = z * length(vec3(n * uLens, 1.0)); float v = clamp(r / 1024.0, 0.0, 0.99999);
  vec3 e = fract(v * vec3(1.0, 255.0, 65025.0)); e -= e.yzz * vec3(1.0 / 255.0, 1.0 / 255.0, 0.0); color = vec4(e, 1.0); }`,
          { uDepth: { value: B.rt.depthTexture }, uPlanes: { value: new p.out.constructor() }, uLens: { value: new p.out.constructor() }, uSize: { value: new p.out.constructor(B.rt.width, B.rt.height) } });
      }
      const W = B.rt.width, H = B.rt.height, hidden = [];
      s.mapScene.light(s.scene, renderer, B.focus);
      if (update) s.mapScene.update(cam, B.t);
      s.scene.traverse((o) => { if (o.isMesh && o.visible && hide(o)) { hidden.push(o); o.visible = false; } });
      const wasAuto = renderer.shadowMap.autoUpdate;
      renderer.setRenderTarget(B.rt);
      renderer.clear();
      renderer.render(s.scene, cam);
      renderer.shadowMap.autoUpdate = wasAuto;
      for (const o of hidden) o.visible = true;
      const rgb = new Uint8Array(4 * W * H), d = new Uint8Array(4 * W * H);
      renderer.readRenderTargetPixels(B.rt, 0, 0, W, H, rgb);
      const e = cam.projectionMatrix.elements;
      B.pass.uniforms.uPlanes.value.set(cam.near, cam.far);
      B.pass.uniforms.uLens.value.set(1 / e[0], 1 / e[5]);
      B.pass.draw(renderer, B.depth);
      renderer.readRenderTargetPixels(B.depth, 0, 0, W, H, d);
      renderer.setRenderTarget(null);
      const dist = new Float32Array(W * H);
      for (let i = 0; i < W * H; i++) dist[i] = 1024 * (d[4 * i] / 255 + d[4 * i + 1] / 255 / 255 + d[4 * i + 2] / 255 / 65025);
      return { W, H, rgb, dist };
    },
    grass: (o) => o.name === 'herbe',
    /** L'herbe voit l'œil ailleurs que la caméra : `B.shift` (m, repère de la scène). Ne change que ce qui dépend de la distance. */
    shiftable() {
      if (B.shift) return;
      B.shift = new V3();
      s.scene.traverse((o) => {
        if (!o.isMesh || !B.grass(o)) return;
        const m = o.material, before = m.onBeforeCompile, key = m.customProgramCacheKey;
        m.onBeforeCompile = (sh, r) => {
          before.call(m, sh, r);
          sh.uniforms.uBanc = { value: B.shift };
          sh.vertexShader = sh.vertexShader.replace(/cameraPosition/g, '(cameraPosition + uBanc)').replace('#include <common>', '#include <common>\nuniform vec3 uBanc;');
        };
        m.customProgramCacheKey = () => `${key.call(m)}-banc`;
        m.needsUpdate = true;
      });
    },
    lab(r, gg, b) {
      const l = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const R = l(r), G = l(gg), U = l(b);
      const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
      const x = f((0.4124 * R + 0.3576 * G + 0.1805 * U) / 0.9505), y = f(0.2126 * R + 0.7152 * G + 0.0722 * U), z = f((0.0193 * R + 0.1192 * G + 0.9505 * U) / 1.089);
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    },
  });
  const forward = () => { const v = new V3(0, 0, -1).applyQuaternion(cam.quaternion); v.y = 0; return v.normalize(); };
  B.forward = forward;
}

const VIEWS = {
  poursuite: { back: 6.2, up: 1.9, pitch: -0.1, car: true },
  capot: { back: -0.6, up: 1.1, pitch: -0.04, fov: 62 },
  habitacle: { back: 0.2, up: 1.15, side: 0.35, pitch: -0.06, fov: 64 },
  basse: { back: 0, up: 1.2, pitch: -0.05, yaw: -0.5 },
  haute: { back: 0, up: 5, pitch: -0.2, yaw: 0.4 },
};

async function rings(browser) {
  for (const map of maps.split(',')) {
    const page = await open(browser, { base, map, quality: rest[0] ?? 'medium', width: 1280, height: 720 });
    const r = await page.evaluate(async ({ RINGS, spots, views }) => {
      const B = globalThis.bench;
      const n = RINGS.length - 1;
      const acc = Array.from({ length: n }, () => ({ px: 0, a: [0, 0, 0], b: [0, 0, 0], la: 0, la2: 0, lb: 0, lb2: 0, cov: 0, step: 0, big: 0 }));
      B.shiftable();
      for (const s0 of spots) for (const v of views) {
        B.pose(s0, { ...v, car: false });
        B.t = 1;
        for (let k = 0; k < 8; k++) B.draw(1);
        const isGround = (o) => !!o.geometry?.attributes?.aMatA;
        B.shift.set(0, 0, 0);
        const withG = B.shot();
        const bare = B.shot(B.grass);
        const only = B.shot((o) => !isGround(o));
        const f = B.forward();
        // L'œil 5 m en arrière, la caméra en place : ce que 5 m d'avance font paraître.
        B.shift.copy(f).multiplyScalar(-5);
        const late = B.shot(undefined, false);
        B.shift.set(0, 0, 0);
        for (let i = 0; i < bare.dist.length; i++) {
          const d = bare.dist[i];
          if (d < RINGS[0] || d >= RINGS[n] || Math.abs(d - only.dist[i]) > 0.02 * d) continue;
          // L'herbe seulement : ni route ni gravier, où elle ne pousse pas.
          const q = 4 * i;
          if (bare.rgb[q + 1] < bare.rgb[q] * 0.98 || bare.rgb[q + 1] < bare.rgb[q + 2] * 1.12) continue;
          let k = 0;
          while (d >= RINGS[k + 1]) k++;
          const A = acc[k];
          const a = B.lab(bare.rgb[q], bare.rgb[q + 1], bare.rgb[q + 2]), b = B.lab(withG.rgb[q], withG.rgb[q + 1], withG.rgb[q + 2]), c = B.lab(late.rgb[q], late.rgb[q + 1], late.rgb[q + 2]);
          A.px++;
          for (let j = 0; j < 3; j++) { A.a[j] += a[j]; A.b[j] += b[j]; }
          A.la += a[0]; A.la2 += a[0] * a[0]; A.lb += b[0]; A.lb2 += b[0] * b[0];
          const e = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
          if (e > 2) A.cov++;
          const st = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
          A.step += st;
          if (st > 12) A.big++;
        }
        await new Promise((ok) => setTimeout(ok, 0));
      }
      return acc;
    }, { RINGS, spots: SPOTS[map] ?? [200, 900], views: [VIEWS.basse, { ...VIEWS.poursuite }, { ...VIEWS.basse, yaw: 0.5 }] });
    console.log(`\n${map} ${rest[0] ?? 'medium'} ${base}`);
    console.log('couronne    pixels  écart moyen ΔE   L nu/couvert      contraste nu/couvert   changé   5 m d’avance : ΔE moyen, pixels > 12');
    r.forEach((A, k) => {
      if (!A.px) return;
      const m = (v) => v / A.px, dE = Math.hypot(...[0, 1, 2].map((j) => m(A.a[j]) - m(A.b[j])));
      const sd = (l, l2) => Math.sqrt(Math.max(0, m(l2) - m(l) ** 2));
      console.log(`${String(RINGS[k]).padStart(3)}-${String(RINGS[k + 1]).padEnd(4)} ${String(A.px).padStart(8)} ${dE.toFixed(2).padStart(12)}      ${m(A.la).toFixed(1)} / ${m(A.lb).toFixed(1)}       ${sd(A.la, A.la2).toFixed(2)} / ${sd(A.lb, A.lb2).toFixed(2)}         ${(100 * m(A.cov)).toFixed(0).padStart(4)} %        ${m(A.step).toFixed(3)}     ${(100 * m(A.big)).toFixed(2)} %`);
    });
    await page.close();
  }
}

/** D'une image à la suivante : chaque pixel est cherché où il était, par sa profondeur ; ce qui s'en écarte a changé de lui-même. */
async function sequence(browser) {
  const [quality = 'medium', step = '1', count = '40', out = ''] = rest;
  for (const map of maps.split(',')) {
    const page = await open(browser, { base, map, quality, width: 1280, height: 720 });
    const all = [];
    for (const s0 of SPOTS[map] ?? [300]) {
      const r = await page.evaluate(async ({ RINGS, s0, step, count, view }) => {
        const B = globalThis.bench, { camera: cam, map } = globalThis.game.session;
        const n = RINGS.length - 1, sum = new Float64Array(n), big = new Float64Array(n), px = new Float64Array(n);
        const lum = (a, q) => 0.2126 * a[q] + 0.7152 * a[q + 1] + 0.0722 * a[q + 2];
        let heat = null, W = 0, H = 0, before = null, beforeView = null;
        const v = cam.position.clone();
        B.t = 1;
        B.pose(s0, view);
        for (let k = 0; k < 6; k++) B.draw(1);
        for (let f = 0; f < count; f++) {
          B.pose(s0 + f * step, view);
          const now = B.shot();
          W = now.W; H = now.H;
          heat ??= new Float32Array(W * H);
          const e = cam.projectionMatrix.elements, lx = 1 / e[0], ly = 1 / e[5];
          if (before) {
            const toWorld = cam.matrixWorld.clone();
            for (let y = 0; y < H; y++) for (let x = y & 1; x < W; x += 2) {
              const i = y * W + x, d = now.dist[i];
              if (d < RINGS[0] || d >= RINGS[n]) continue;
              const nx = ((x + 0.5) / W * 2 - 1) * lx, ny = ((y + 0.5) / H * 2 - 1) * ly, z = d / Math.hypot(nx, ny, 1);
              v.set(nx * z, ny * z, -z).applyMatrix4(toWorld);
              // Ce qui tient au sol : l'herbe, les cailloux, les buissons, le sol lui-même ; les arbres et le bâti ont leurs bancs.
              if (v.y - map.ground(v.x, -v.z, B.under).height > 1.2) continue;
              v.applyMatrix4(beforeView);
              const was = Math.hypot(v.x, v.y, v.z), sx = (v.x / -v.z / lx * 0.5 + 0.5) * W - 0.5, sy = (v.y / -v.z / ly * 0.5 + 0.5) * H - 0.5;
              const ix = Math.floor(sx), iy = Math.floor(sy);
              if (ix < 1 || iy < 1 || ix > W - 3 || iy > H - 3) continue;
              // Ni découvert, ni bord : la profondeur est la même autour.
              if (Math.abs(before.dist[iy * W + ix] - was) > 0.04 * was || Math.abs(before.dist[(iy + 1) * W + ix + 1] - was) > 0.04 * was) continue;
              let k = 0;
              while (d >= RINGS[k + 1]) k++;
              // L'écart à ce que montraient ses voisins : la plus petite et la plus grande clarté autour, une marche de texture n'est pas un saut.
              let lo = 1e9, hi = -1e9;
              for (let b = -1; b <= 2; b++) for (let a = -1; a <= 2; a++) { const l = lum(before.rgb, 4 * ((iy + b) * W + ix + a)); if (l < lo) lo = l; if (l > hi) hi = l; }
              const l = lum(now.rgb, 4 * i), off = Math.max(0, lo - l, l - hi);
              px[k]++; sum[k] += off;
              if (off > 12) { big[k]++; heat[i] += off; }
            }
          }
          before = { rgb: now.rgb.slice(), dist: now.dist.slice() };
          beforeView = cam.matrixWorld.clone().invert();
          if (f % 4 === 0) await new Promise((ok) => setTimeout(ok, 0));
        }
        let top = null;
        if (heat) {
          top = document.createElement('canvas');
          top.width = W; top.height = H;
          const g = top.getContext('2d'), im = g.createImageData(W, H);
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (H - 1 - y) * W + x, o = 4 * (y * W + x); const h = Math.min(255, heat[i] * 2); im.data[o] = Math.min(255, before.rgb[4 * i] * 0.6 + h); for (const c of [1, 2]) im.data[o + c] = before.rgb[4 * i + c] * 0.6 * (1 - h / 255); im.data[o + 3] = 255; }
          g.putImageData(im, 0, 0);
          top = top.toDataURL('image/png');
        }
        return { sum: [...sum], big: [...big], px: [...px], top };
      }, { RINGS, s0, step: +step, count: +count, view: { ...VIEWS.poursuite, car: false } });
      if (out) writeFileSync(out.replace('.png', `-${map}-${s0}.png`), Buffer.from(r.top.split(',')[1], 'base64'));
      all.push(r);
    }
    console.log(`\n${map} ${quality} ${base} : ${step} m par image`);
    console.log(RINGS.slice(0, -1).map((_, k) => { const t = (f) => all.reduce((a, r) => a + r[f][k], 0); return `${RINGS[k]}-${RINGS[k + 1]} m : écart ${(t('sum') / Math.max(1, t('px'))).toFixed(3)}, sauts ${(1000 * t('big') / Math.max(1, t('px'))).toFixed(2)} ‰`; }).join('\n'));
    await page.close();
  }
}

/** Un point du bas-côté : là où l'herbe pousse au plus près de la route, de ce côté. */
async function approach(browser) {
  for (const map of maps.split(',')) {
    const page = await open(browser, { base, map, quality: rest[0] ?? 'medium', width: 1600, height: 900 });
    const rows = await page.evaluate(async ({ spots }) => {
      const B = globalThis.bench, s = globalThis.game.session;
      const out = [];
      const dists = [];
      for (let d = 120; d > 3; d /= 1.06) dists.push(d);
      for (const s0 of spots) for (const side of [1, -1]) {
        const c = B.at(s0);
        let target = null;
        for (let off = 4; off < 16; off += 0.5) {
          const x = c.p[0] - Math.sin(c.h) * side * off, y = c.p[1] + Math.cos(c.h) * side * off;
          const g = s.map.ground(x, y, B.under);
          if (g.surface === 'grass') { target = [x - Math.sin(c.h) * side * 4, y + Math.cos(c.h) * side * 4]; break; }
        }
        if (!target) continue;
        const tz = s.map.ground(target[0], target[1], B.under).height;
        const cam = s.camera, v = cam.position.clone();
        for (const d of dists) {
          B.pose(s0 - d, { back: 0, up: 1.6, pitch: -0.04 });
          B.t = 1;
          B.draw(1); B.draw(1);
          const shot = B.shot();
          // Ce qui tient dans un carré de 3 m de côté autour du point, jusqu'à 1 m au-dessus du sol : par sa profondeur, rien de ce qui passe devant ne compte.
          let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, behind = false;
          for (const a of [-2.2, 2.2]) for (const b of [-2.2, 2.2]) for (const h of [-0.5, 1.2]) {
            v.set(target[0] + a, tz + h, -(target[1] + b)).project(cam);
            behind ||= v.z > 1;
            x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
          }
          if (behind || x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) continue;
          const X0 = Math.max(0, Math.floor((x0 * 0.5 + 0.5) * shot.W)), X1 = Math.min(shot.W, Math.ceil((x1 * 0.5 + 0.5) * shot.W)), Y0 = Math.max(0, Math.floor((y0 * 0.5 + 0.5) * shot.H)), Y1 = Math.min(shot.H, Math.ceil((y1 * 0.5 + 0.5) * shot.H));
          const e0 = cam.projectionMatrix.elements, lx = 1 / e0[0], ly = 1 / e0[5];
          let m = [0, 0, 0], l2 = 0, k = 0;
          for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
            const i = y * shot.W + x, nx = ((x + 0.5) / shot.W * 2 - 1) * lx, ny = ((y + 0.5) / shot.H * 2 - 1) * ly, z = shot.dist[i] / Math.hypot(nx, ny, 1);
            v.set(nx * z, ny * z, -z).applyMatrix4(cam.matrixWorld);
            if (Math.abs(v.x - target[0]) > 1.5 || Math.abs(-v.z - target[1]) > 1.5 || v.y > tz + 1.3 || v.y < tz - 0.6) continue;
            const q = 4 * i, e = B.lab(shot.rgb[q], shot.rgb[q + 1], shot.rgb[q + 2]);
            for (let j = 0; j < 3; j++) m[j] += e[j];
            l2 += e[0] * e[0]; k++;
          }
          if (k < 10) continue;
          m = m.map((q) => q / k);
          out.push([s0, side, +d.toFixed(1), ...m.map((q) => +q.toFixed(1)), +Math.sqrt(Math.max(0, l2 / k - m[0] * m[0])).toFixed(2), k]);
        }
        await new Promise((ok) => setTimeout(ok, 0));
      }
      return out;
    }, { spots: SPOTS[map] ?? [400] });
    console.log(`\n${map} ${rest[0] ?? 'medium'} ${base} : point qui s’approche ; moyenne des places`);
    const by = new Map();
    for (const r of rows) (by.get(r[2]) ?? by.set(r[2], []).get(r[2])).push(r);
    const keys = [...by.keys()].sort((a, b) => b - a);
    let prev = null, worst = 0, total = 0, at = 0;
    const lines = [];
    for (const d of keys) {
      const rs = by.get(d), m = [3, 4, 5, 6].map((j) => rs.reduce((a, r) => a + r[j], 0) / rs.length);
      if (prev) {
        // Par place, puis moyenné : une teinte qui dérive d'un côté ne cache pas l'autre.
        const jump = rs.reduce((a, r) => { const p = by.get(prev).find((q) => q[0] === r[0] && q[1] === r[1]); return a + (p ? Math.hypot(r[3] - p[3], r[4] - p[4], r[5] - p[5]) : 0); }, 0) / rs.length;
        total += jump;
        if (jump > worst) { worst = jump; at = d; }
      }
      prev = d;
      lines.push(`${String(d).padStart(6)}  L ${m[0].toFixed(1)}  a ${m[1].toFixed(1)}  b ${m[2].toFixed(1)}  contraste ${m[3].toFixed(2)}`);
    }
    console.log(lines.filter((_, i) => i % 4 === 0).join('\n'));
    console.log(`plus grand pas (6 % plus près) : ΔE ${worst.toFixed(2)} à ${at} m ; chemin total ${total.toFixed(1)}`);
    if (process.env.JSON_OUT) writeFileSync(`${process.env.JSON_OUT}-${map}.json`, JSON.stringify(rows));
    await page.close();
  }
}

async function film(browser) {
  const [dir, quality = 'medium', kmh = '90', view = 'poursuite', from = '300', seconds = '6', W = '1600', H = '900', ...image] = rest;
  mkdirSync(dir, { recursive: true });
  const page = await open(browser, { base, map: maps, quality, width: +W, height: +H, extra: image.map((i) => `&${i}`).join('') });
  const fps = +(process.env.FPS ?? 60), n = Math.round(+seconds * fps), step = +kmh / 3.6 / fps;
  for (let i = -12; i < n; i++) {
    const jpeg = await page.evaluate(({ d, v, t }) => { const B = globalThis.bench; B.pose(d, v); B.full(t); return document.getElementById('stage').toDataURL('image/jpeg', 0.93); }, { d: +from + i * step, v: VIEWS[view], t: 1 + i / fps });
    if (i >= 0) writeFileSync(`${dir}/${String(i).padStart(4, '0')}.jpg`, Buffer.from(jpeg.split(',')[1], 'base64'));
  }
  await page.close();
}

if (what) {
  const browser = await launch();
  if (what === 'couronnes') await rings(browser);
  else if (what === 'point') await approach(browser);
  else if (what === 'suite') await sequence(browser);
  else if (what === 'film') await film(browser);
  await browser.close();
}
