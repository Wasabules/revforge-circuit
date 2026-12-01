// Le bord de la route : bornes, panneaux, chevrons, fils téléphoniques, le belvédère, la fourche ; au large, les îles, le phare et les voiles.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import { fbm, hash2, ridged, smooth } from '../kit/num.ts';
import type { Road } from '../kit/road.ts';
import { clearance } from '../kit/scatter.ts';
import type { Layer } from '../scene/base.ts';
import { Decor, decorMaterial, paint, type Paint } from '../scene/decor.ts';
import { GroundSoup, LodTile } from '../scene/groundMesh.ts';
import { SIGN, board } from '../scene/roadside.ts';
import { cover, strata, tone } from './land.ts';
import { WORKS } from './layout.ts';
import { VAULTS, type CornicheMap } from './map.ts';
import { STONE } from './works.ts';

const POST = paint(0x8d9296, 0.6, 0.2), BACK = paint(0x8a9094, 0.6, 0.25), CREAM = paint(0xf1ead8, 0.7);

/** Un panneau rond, triangulaire ou carré, sur son pied, face à −x. */
function sign(d: Decor, p: V3, heading: number, shape: 'triangle' | 'round' | 'plate', draw: (d: Decor) => void, o: { z?: number; w?: number; h?: number; face?: Paint; rim?: Paint } = {}): void {
  const z = o.z ?? 1.75;
  d.frame(p, heading - Math.PI / 2);
  d.bar([0, 0.06, -0.5], [0, 0.06, z + (o.h ?? 0.7)], 0.07, POST);
  const disc = (r: number, y: number, n: number, c: Paint, flip = false, turn = 0): void => {
    const pts = Array.from({ length: n }, (_, k) => [r * Math.sin((2 * Math.PI * k) / n + turn), y, z + 0.35 + r * Math.cos((2 * Math.PI * k) / n + turn)]);
    d.face(flip ? pts : pts.reverse(), c);
  };
  if (shape === 'triangle') {
    disc(0.56, 0.0, 3, o.rim ?? SIGN.red);
    disc(0.4, -0.012, 3, o.face ?? SIGN.white);
    disc(0.56, 0.012, 3, BACK, true);
  } else if (shape === 'round') {
    disc(0.42, 0.0, 18, o.rim ?? SIGN.red);
    disc(0.33, -0.012, 18, o.face ?? SIGN.white);
    disc(0.42, 0.012, 18, BACK, true);
  } else {
    const w = o.w ?? 1.4, h = o.h ?? 0.5;
    d.box(-w / 2, 0, z, w / 2, 0.04, z + h, BACK, '');
    d.face([[-w / 2, -0.01, z], [w / 2, -0.01, z], [w / 2, -0.01, z + h], [-w / 2, -0.01, z + h]], o.face ?? CREAM);
  }
  d.fine = true;
  draw(d);
  d.fine = false;
  d.world();
}

export function roadside(d: Decor, map: CornicheMap): void {
  const { main, cape, turn } = map;
  const ground = map.groundModel;
  const L = main.length;
  const place = (road: Road, s: number, o: number): V3 => {
    const p = road.point(s, o);
    return [p[0], p[1], ground.height(p[0], p[1])];
  };
  const covered = (s: number): boolean => VAULTS.some((v) => s > v.s0 - 12 && s < v.s1 + 12) || (s > WORKS.viaduct[0] - 12 && s < WORKS.viaduct[1] + 12) || (s > WORKS.bridge[0] - 10 && s < WORKS.bridge[1] + 10);
  const verge = (road: Road, s: number, side: 1 | -1): number => side * (road.widths(s, side).half + road.widths(s, side).shoulder + 0.72);
  // Les bornes, tous les kilomètres : blanches, la tête jaune.
  for (let k = 1; k * 1000 < L; k++) {
    let s = k * 1000;
    while (covered(s)) s += 8;
    const p = place(main, s, verge(main, s, 1));
    d.frame(p, main.heading(s) - Math.PI / 2);
    const top = (z0: number, z1: number, c: Paint): void => d.box(-0.24, -0.16, z0, 0.24, 0.16, z1, c, 'z');
    top(-0.3, 0.46, paint(0xece8dc, 0.85));
    const n = 7, arc = (y: number): number[][] => Array.from({ length: n }, (_, i) => [0.24 * Math.cos((Math.PI * i) / (n - 1)), y, 0.46 + 0.24 * Math.sin((Math.PI * i) / (n - 1))]);
    const a = arc(-0.16), b = arc(0.16), yellow = paint(0xe0b23a, 0.8);
    d.face(a, yellow);
    d.face([...b].reverse(), yellow);
    for (let i = 0; i + 1 < n; i++) d.face([a[i], b[i], b[i + 1], a[i + 1]], yellow);
    d.fine = true;
    d.text(String(k), 0, -0.17, 0.12, 0.2, SIGN.black, { align: 'center' });
    d.fine = false;
    d.world();
  }
  // Les chevrons, au dehors des virages serrés ; un triangle avant.
  const chevrons = (road: Road, t: { s0: number; mid: number; s1: number; angle: number; radius: number }): void => {
    const out = t.angle > 0 ? -1 : 1, n = t.radius < 50 ? 4 : 3;
    for (let k = 0; k < n; k++) {
      const s = t.s0 + 6 + ((t.mid - t.s0) * 1.25 * k) / (n - 1);
      const off = out * (out < 0 ? road.widths(s, -1).half + 1.95 : road.widths(s, 1).platform - 0.35);
      const p = place(road, s, off);
      const look = road.heading(t.s0 - 10) + (k - 1) * Math.sign(t.angle) * 0.28;
      board(d, p, look, { w: 1.0, h: 0.8, z: out < 0 ? 0.75 : 0.9, face: SIGN.white, draw: () => {
        const z = out < 0 ? 0.75 : 0.9, g = t.angle > 0 ? -1 : 1;
        for (const [y0, y1, z0, z1] of [[-0.2, 0.2, z + 0.06, z + 0.4], [0.2, -0.2, z + 0.4, z + 0.74]]) d.face(g > 0 ? [[y0 - 0.16, -0.012, z0], [y0 + 0.16, -0.012, z0], [y1 + 0.16, -0.012, z1], [y1 - 0.16, -0.012, z1]] : [[-y0 - 0.16, -0.012, z0], [-y0 + 0.16, -0.012, z0], [-y1 + 0.16, -0.012, z1], [-y1 - 0.16, -0.012, z1]], paint(0x2f4f86, 0.6));
      } });
    }
  };
  for (const n of ['Genêts 2', 'Genêts 3', 'Port 2', 'Tamis 2', 'Tamis 3', 'Faille 2', 'Descente 2']) chevrons(main, turn[n]);
  for (const t of cape.align.turns) if (t.radius < 45 && t.s0 > 120 && t.s1 < cape.length - 120) chevrons(cape, t);
  const bend = (s: number, right: boolean): void => {
    const p = place(main, s, verge(main, s, -1) - 0.35);
    sign(d, p, main.heading(s), 'triangle', () => {
      const q = right ? 1 : -1;
      for (const [a, b] of [[[-0.1 * q, 1.92], [-0.1 * q, 2.1]], [[-0.1 * q, 2.1], [0.1 * q, 2.24]]] as const) d.bar([a[0], -0.02, a[1]], [b[0], -0.02, b[1]], 0.06, SIGN.black);
    });
  };
  bend(960, false);
  bend(3250, false);
  bend(7780, false);
  bend(5110, true);
  // Les plaques : ouvrages, calanques, village, fourche. Elles se lisent en roulant vers l'est, et pour certaines au retour.
  const plate = (s: number, text: string, o: { face?: Paint; ink?: Paint; w?: number; back?: boolean; side?: 1 | -1 } = {}): void => {
    const side = o.side ?? (o.back ? 1 : -1);
    const p = place(main, s, verge(main, s, side) + (side < 0 ? -0.3 : 0));
    sign(d, p, main.heading(s) + (o.back ? Math.PI : 0), 'plate', () => d.text(text, 0, -0.025, 1.89, 0.24, o.ink ?? SIGN.black, { align: 'center' }), { w: o.w ?? 0.36 + 0.185 * text.length, h: 0.5, face: o.face ?? CREAM });
  };
  plate(120, 'LA CORNICHE', { w: 2.4 });
  plate(1040, 'CALANQUE DES GENETS', { w: 3.5 });
  plate(WORKS.gallery[0] - 70, 'CAP FAUVE');
  plate(WORKS.belvedere[0] - 60, 'BELVÉDÈRE');
  plate(WORKS.belvedere[1] + 60, 'BELVÉDÈRE', { back: true });
  plate(WORKS.crest - 90, 'COL DE LA FAILLE', { w: 3.0 });
  plate(WORKS.crest + 110, 'COL DE LA FAILLE', { w: 3.0, back: true });
  plate(WORKS.viaduct[0] - 40, 'GRAND VIADUC', { w: 2.6 });
  plate(WORKS.viaduct[1] + 40, 'GRAND VIADUC', { w: 2.9, back: true });
  plate(5256, 'PORT-AUBRELLE', { face: SIGN.white, w: 2.1 });
  plate(5536, 'PORT-AUBRELLE', { face: SIGN.white, w: 2.1, back: true });
  plate(7880, 'CALANQUE DU TAMIS', { w: 3.1 });
  plate(L - 130, 'LE PHARE');
  for (const s of [5292, 5490]) sign(d, place(main, s, s < 5400 ? -(main.widths(s, -1).half + 1.75) : main.widths(s, 1).half + 1.3), main.heading(s) + (s < 5400 ? 0 : Math.PI), 'round', () => d.text('30', 0, -0.025, 1.95, 0.3, SIGN.black, { align: 'center' }));
  // La fourche : le choix.
  {
    const s = map.leave + 4, p = place(main, s, -6.1);
    d.frame(p, main.heading(s) - Math.PI / 2);
    for (const x of [-1.2, 1.2]) d.bar([x, 0.06, -0.6], [x, 0.06, 3.0], 0.1, POST);
    const arrow = (z: number, text: string, right: boolean, c: Paint): void => {
      const w = 1.75;
      d.face(right ? [[-w, -0.01, z], [w - 0.35, -0.01, z], [w, -0.01, z + 0.26], [w - 0.35, -0.01, z + 0.52], [-w, -0.01, z + 0.52]] : [[-w + 0.35, -0.01, z], [w, -0.01, z], [w, -0.01, z + 0.52], [-w + 0.35, -0.01, z + 0.52], [-w, -0.01, z + 0.26]], c, { double: true });
      d.fine = true;
      d.text(text, right ? -0.15 : 0.15, -0.03, z + 0.14, 0.25, SIGN.white, { align: 'center' });
      d.fine = false;
    };
    arrow(2.35, 'TUNNEL DU CAP', false, SIGN.blue);
    arrow(1.7, 'ANCIENNE ROUTE', true, SIGN.green);
    d.world();
  }
  // Les deux bouts, barrés : des blocs rouges et blancs, une pancarte.
  for (const [s, back] of [[5, true], [L - 5, false]] as const) {
    const from = main.widths(s, 1).platform - 0.3, to = -(main.widths(s, -1).half + 1.2), n = Math.round((from - to) / 1.15);
    for (let k = 0; k < n; k++) {
      const o = from + ((to - from) * (k + 0.5)) / n, p = place(main, s, o);
      d.frame(p, main.heading(s));
      d.box(-0.3, -0.5, -0.2, 0.3, 0.5, 0.42, paint(k % 2 ? 0xe9e4d6 : 0xb5352a, 0.8), 'z');
      d.box(-0.18, -0.5, 0.42, 0.18, 0.5, 0.88, paint(k % 2 ? 0xe9e4d6 : 0xb5352a, 0.8), 'z');
    }
    const p = place(main, s + (back ? 1.2 : -1.2), 0);
    board(d, p, main.heading(s) + (back ? Math.PI : 0), { w: 2.6, h: 0.9, z: 1.1, face: SIGN.yellow, draw: () => d.text('ROUTE BARRÉE', 0, -0.012, 1.42, 0.27, SIGN.black, { align: 'center' }) });
  }
  // Les fils du téléphone : des poteaux de bois côté terre, là où la route est à découvert.
  const runs: [number, number][] = [[200, 940], [1500, 2780], [4860, 5200], [5560, 5740], [6700, 7780], [8450, 9560]];
  for (const [s0, s1] of runs) {
    const n = Math.round((s1 - s0) / 42);
    let last: V3 | null = null;
    for (let k = 0; k <= n; k++) {
      const s = s0 + ((s1 - s0) * k) / n;
      const o = main.widths(s, 1).platform + 0.35;
      const p = place(main, s, o);
      d.frame(p, main.heading(s));
      d.cylinder(0, 0, -1, 7.1, 0.13, 0.09, 6, paint(0x6f5a44, 0.95));
      d.fine = true;
      d.box(-0.05, -0.7, 6.55, 0.05, 0.7, 6.66, paint(0x6f5a44, 0.95), '');
      for (const y of [-0.6, 0.6]) d.cylinder(0, y, 6.66, 6.82, 0.05, 0.04, 5, paint(0x9fb8a8, 0.3));
      d.world();
      if (last) for (const y of [-0.6, 0.6]) {
        // Le fil pend.
        const a = last, m = 6, h = Math.atan2(p[1] - a[1], p[0] - a[0]), nx = -Math.sin(h) * y, ny = Math.cos(h) * y;
        const at = (t: number): V3 => [a[0] + (p[0] - a[0]) * t + nx, a[1] + (p[1] - a[1]) * t + ny, a[2] + (p[2] - a[2]) * t + 6.8 - 3.2 * t * (1 - t)];
        for (let i = 0; i < m; i++) d.bar(at(i / m), at((i + 1) / m), 0.026, paint(0x2b2926, 0.8));
      }
      d.fine = false;
      last = p;
    }
  }
  d.world();
  // Le belvédère : une table d'orientation, des bancs, deux longues-vues.
  {
    const [b0, b1] = WORKS.belvedere, mid = 0.5 * (b0 + b1);
    const p = place(main, mid, -17.6);
    d.frame(p, main.heading(mid));
    d.cylinder(0, 0, -0.5, 0.95, 0.75, 0.62, 10, STONE[1]);
    d.cylinder(0, 0, 0.95, 1.08, 0.95, 0.95, 16, STONE[2], { top: paint(0xd9cfae, 0.5) });
    for (const s of [mid - 22, mid - 11, mid + 11, mid + 22]) {
      const q = place(main, s, -17.4);
      d.frame(q, main.heading(s));
      d.box(-0.9, -0.22, 0.4, 0.9, 0.22, 0.5, paint(0x8a6a48, 0.85), '');
      for (const x of [-0.7, 0.7]) d.box(x - 0.1, -0.2, -0.3, x + 0.1, 0.2, 0.4, STONE[3], 'z');
    }
    for (const s of [mid - 5, mid + 5]) {
      const q = place(main, s, -18.0);
      d.frame(q, main.heading(s) - Math.PI / 2);
      d.cylinder(0, 0, -0.3, 1.25, 0.12, 0.09, 8, paint(0x3f5f6f, 0.5, 0.3));
      d.bar([-0.35, 0, 1.42], [0.4, 0, 1.5], 0.26, paint(0x3f5f6f, 0.5, 0.3), 8);
    }
    d.world();
  }
  // Des filets de protection et des blocs peints au pied des parois les plus hautes ; un parapet d'angle à la pointe de la fourche.
  {
    const q = cape.point(112, 5.4);
    if (clearance(ground, q[0], q[1]) > -1) {
      d.frame([q[0], q[1], ground.height(q[0], q[1])], cape.heading(112));
      for (let k = 0; k < 5; k++) d.box(-2 + k, -0.2, -0.3, -1.2 + k, 0.25, 0.55, k % 2 ? paint(0xe9e4d6, 0.85) : paint(0xb5352a, 0.8), 'z');
      d.world();
    }
  }
}

// ── Au large ──

/** Une île : où, de quelle taille, et sa hauteur. */
const ISLES = [
  { x: 980, y: -420, rx: 215, ry: 120, turn: 0.5, h: 62, seed: 1 },
  { x: 1180, y: -640, rx: 62, ry: 44, turn: 1.1, h: 22, seed: 2 },
  { x: 420, y: -2060, rx: 300, ry: 150, turn: -0.35, h: 84, seed: 3 },
  { x: 2050, y: -2500, rx: 130, ry: 90, turn: 0.2, h: 40, seed: 4 },
] as const;
export const LIGHTHOUSE = ISLES[0];

const isleHeight = (i: (typeof ISLES)[number], x: number, y: number): number => {
  const c = Math.cos(i.turn), s = Math.sin(i.turn);
  const u = (c * (x - i.x) + s * (y - i.y)) / i.rx, v = (c * (y - i.y) - s * (x - i.x)) / i.ry;
  const r = Math.hypot(u, v) + 0.17 * fbm(x / 70 + i.seed, y / 70, 3, 700 + i.seed);
  const t = 1 - r;
  let z = t > 0 ? i.h * (0.42 * smooth(0, 0.13, t) + 0.58 * smooth(0.05, 1, t)) : 46 * t;
  z += Math.max(0, t) * 22 * (ridged(x / 60, y / 60, 3, 710 + i.seed) - 0.4);
  const step = smooth(4, 14, z), a = (z + 0.06 * x) / 13, f = a - Math.floor(a);
  return Math.max(-14, z + step * 6 * (smooth(0.2, 0.8, f) - f));
};

/** Les îles : chacune un maillage, sa roche par bancs comme celle de la côte. */
export function isles(material: THREE.Material): LodTile[] {
  const w = new Float32Array(8);
  return ISLES.map((i) => {
    const R = Math.max(i.rx, i.ry) * 1.3, n = i.h > 30 ? 72 : 40, cell = (2 * R) / n, row = n + 1;
    const soup = new GroundSoup(), z = new Float32Array(row * row);
    for (let b = 0; b < row; b++) for (let a = 0; a < row; a++) z[b * row + a] = isleHeight(i, i.x - R + a * cell, i.y - R + b * cell);
    for (let b = 0; b < row; b++) for (let a = 0; a < row; a++) {
      let x = i.x - R + a * cell, y = i.y - R + b * cell;
      const zz = z[b * row + a];
      const gx = (z[b * row + Math.min(n, a + 1)] - z[b * row + Math.max(0, a - 1)]) / (2 * cell), gy = (z[Math.min(n, b + 1) * row + a] - z[Math.max(0, b - 1) * row + a]) / (2 * cell);
      const l = 1 / Math.sqrt(1 + gx * gx + gy * gy), slope = Math.hypot(gx, gy);
      cover(x, y, zz, slope, w);
      const t = tone(x, y, zz, slope);
      if (zz > 0.5 && slope > 0.4) {
        // Les falaises avancent et reculent.
        const push = 1.4 * strata(x, y, zz)[0] * smooth(0.4, 1, slope);
        x -= (gx / slope) * push;
        y -= (gy / slope) * push;
      }
      soup.vertex(x, y, zz, [-gx * l, -gy * l, l], w, 0, 0, 60, 0, 0, t);
    }
    const indices = [1, 2].map((jump) => {
      const idx: number[] = [];
      for (let b = 0; b + jump <= n; b += jump) for (let a = 0; a + jump <= n; a += jump) {
        const p = b * row + a, q = p + jump, r = p + jump * row, s = r + jump;
        if (Math.max(z[p], z[q], z[r], z[s]) < -2) continue;
        idx.push(p, q, s, p, s, r);
      }
      return idx;
    });
    return new LodTile(soup.attributes(), indices, material);
  });
}

/** Le phare de la première île. */
export function lighthouse(d: Decor): void {
  const i = LIGHTHOUSE;
  let x: number = i.x, y: number = i.y, best = -1;
  for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) {
    const px = i.x + a * 12, py = i.y + b * 12, z = isleHeight(i, px, py);
    if (z > best) {
      best = z;
      x = px;
      y = py;
    }
  }
  d.frame([x, y, best - 1], 0.4);
  const white = paint(0xf0ece0, 0.7), red = paint(0xb5372c, 0.65);
  d.box(-7, -4, -4, 7, 4, 4.6, white, 'z', paint(0xb0694a, 0.9));
  d.cylinder(0, 0, -2, 19, 2.6, 1.9, 16, white);
  d.cylinder(0, 0, 9, 13.5, 2.3, 2.12, 16, red);
  d.cylinder(0, 0, 19, 19.6, 2.7, 2.7, 16, white);
  d.cylinder(0, 0, 19.6, 22.2, 1.4, 1.4, 10, paint(0x9fc3cf, 0.1, 0.2, 0.08));
  d.cylinder(0, 0, 22.2, 24, 1.8, 0.1, 12, red);
  d.world();
}

interface Boat {
  x: number;
  y: number;
  heading: number;
  size: number;
  speed: number;
  tint: number;
}

/** Les voiles : de petits voiliers, presque immobiles, un peu gîtés. Un seul dessin. */
export class SailLayer implements Layer {
  readonly object: THREE.InstancedMesh;
  private readonly boats: Boat[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  constructor(count: number) {
    // La coque, les deux voiles : un maillage de quelques faces, une longueur de 1.
    const pos: number[] = [], nor: number[] = [], col: number[] = [], srf: number[] = [];
    const tri = (a: number[], b: number[], c: number[], color: THREE.Color, rough: number, both = false): void => {
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1;
      for (const [order, sign] of both ? [[[a, b, c], 1], [[a, c, b], -1]] as const : [[[a, b, c], 1]] as const) for (const p of order) {
        pos.push(...p);
        nor.push((sign * n[0]) / l, (sign * n[1]) / l, (sign * n[2]) / l);
        col.push(color.r, color.g, color.b);
        srf.push(rough, 0, 1, 0);
      }
    };
    const white = new THREE.Color().setHex(0xf6f3ea, THREE.SRGBColorSpace), hull = new THREE.Color().setHex(0xe6e4dc, THREE.SRGBColorSpace), deck = new THREE.Color().setHex(0xb59a70, THREE.SRGBColorSpace);
    const side = [[-0.5, 0.11], [-0.2, 0.15], [0.15, 0.13], [0.5, 0]];
    for (let i = 0; i < 3; i++) for (const q of [1, -1]) {
      const a = side[i], b = side[i + 1];
      const A = [a[0], q * a[1], 0.1], B = [b[0], q * b[1], 0.12], C = [b[0], q * b[1] * 0.6, -0.05], D = [a[0], q * a[1] * 0.6, -0.05];
      if (q > 0) {
        tri(B, A, D, hull, 0.4);
        tri(B, D, C, hull, 0.4);
      } else {
        tri(A, B, D, hull, 0.4);
        tri(B, C, D, hull, 0.4);
      }
      tri([a[0], 0, 0.11], A, B, deck, 0.8, true);
    }
    // La grand-voile creusée, et le foc.
    const main: number[][] = [[0.06, 0, 0.2], [-0.5, 0.09, 0.2], [-0.2, 0.09, 0.75], [0.06, 0, 1.32]];
    tri(main[0], main[1], main[2], white, 0.8, true);
    tri(main[0], main[2], main[3], white, 0.8, true);
    tri([0.5, 0, 0.14], [0.1, 0.07, 0.2], [0.08, 0, 1.1], white, 0.8, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
    g.setAttribute('surf', new THREE.BufferAttribute(Uint8Array.from(srf, (v) => Math.round(255 * v)), 4, true));
    this.object = new THREE.InstancedMesh(g, decorMaterial(), count);
    this.object.frustumCulled = false;
    this.object.name = 'voiles';
    for (let k = 0; k < count; k++) {
      const near = k < count * 0.6;
      const boat = { x: near ? 250 + 1700 * hash2(k, 1, 801) : -400 + 3400 * hash2(k, 1, 801), y: near ? -700 + 1350 * hash2(k, 2, 801) : -2900 + 2100 * hash2(k, 2, 801), heading: 6.283 * hash2(k, 3, 801), size: 9 + 6 * hash2(k, 4, 801), speed: 0.5 + 0.9 * hash2(k, 5, 801), tint: hash2(k, 6, 801) };
      if (ISLES.some((i) => Math.hypot(boat.x - i.x, boat.y - i.y) < Math.max(i.rx, i.ry) * 1.5)) boat.y -= 520;
      this.boats.push(boat);
    }
  }
  update(_eye: THREE.Vector3, _camera: THREE.PerspectiveCamera, seconds: number): void {
    this.boats.forEach((b, k) => {
      // De longs bords lents, aller et retour.
      const t = seconds * b.speed, leg = 260, u = ((t / leg) % 2 + 2) % 2, go = u < 1 ? u : 2 - u;
      const a = b.heading + (u < 1 ? 0 : Math.PI);
      this.p.set(b.x + Math.cos(b.heading) * leg * go, b.y + Math.sin(b.heading) * leg * go, 0.05 * Math.sin(seconds * 0.7 + k));
      this.e.set(0.16 + 0.03 * Math.sin(seconds * 0.8 + 2 * k), 0.02 * Math.sin(seconds * 0.9 + k), a, 'ZYX');
      this.s.setScalar(b.size);
      this.object.setMatrixAt(k, this.m.compose(this.p, this.q.setFromEuler(this.e), this.s));
    });
    this.object.instanceMatrix.needsUpdate = true;
  }
  dispose(): void {
    (this.object.material as THREE.Material).dispose();
    this.object.dispose();
  }
}
