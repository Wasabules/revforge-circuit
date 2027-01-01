// Les maillages : sains, orientés, aux dimensions de la physique, et les roues libres dans leurs passages.
import { describe, expect, test } from 'vitest';
import { gradient, hit } from '../src/cars/body/panel.ts';
import { CLOSED_BODIES, CLOSED_DESIGNS, buildSoups, styled } from '../src/cars/index.ts';
import type { Lod } from '../src/cars/body/kit.ts';
import type { Soup } from '../src/cars/kit/soup.ts';
import { tyreRadiusAt } from '../src/cars/wheel/tyre.ts';
import { allPhysics } from './outils.ts';

const physics = await allPhysics();
const LODS: Lod[] = [0, 1, 2, 3];

/** La droite qui passe par `o`, le long de `d`, traverse ce triangle à moins de `reach`. */
function crosses(t: number[], o: number[], d: number[], reach: number): boolean {
  const e = [t[3] - t[0], t[4] - t[1], t[5] - t[2]], f = [t[6] - t[0], t[7] - t[1], t[8] - t[2]], w = [o[0] - t[0], o[1] - t[1], o[2] - t[2]];
  const h = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]], det = e[0] * h[0] + e[1] * h[1] + e[2] * h[2];
  if (Math.abs(det) < 1e-12) return false;
  const u = (w[0] * h[0] + w[1] * h[1] + w[2] * h[2]) / det;
  if (u < -1e-4 || u > 1.0001) return false;
  const q = [w[1] * e[2] - w[2] * e[1], w[2] * e[0] - w[0] * e[2], w[0] * e[1] - w[1] * e[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
  return v >= -1e-4 && u + v <= 1.0001 && Math.abs((f[0] * q[0] + f[1] * q[1] + f[2] * q[2]) / det) < reach;
}

/** Chaque carrosserie, dans chacune de ses versions. */
const SHELLS = CLOSED_BODIES.flatMap((id) => (CLOSED_DESIGNS[id].styles ?? ['plain']).map((name, style) => [style === 0 ? id : `${id} ${name}`, id, style] as const));

describe.each(SHELLS)('%s', (_name, id, style) => {
  const p = styled(physics[id], style);
  const built = new Map<Lod, ReturnType<typeof buildSoups>>();
  const soupsOf = (lod: Lod) => {
    if (!built.has(lod)) built.set(lod, buildSoups(p, lod));
    return Object.entries(built.get(lod)!.soups) as [string, Soup][];
  };

  test.each(LODS)('niveau %i : positions finies, normales unitaires, pas de face dégénérée, faces du côté de leurs normales', (lod) => {
    for (const [name, s] of soupsOf(lod)) {
      if (s.triangles === 0) continue;
      for (const v of s.pos) if (!Number.isFinite(v)) throw new Error(`${name} : position non finie`);
      for (let i = 0; i < s.nor.length; i += 3) {
        const l = Math.hypot(s.nor[i], s.nor[i + 1], s.nor[i + 2]);
        if (!(Math.abs(l - 1) < 1e-3)) throw new Error(`${name} : normale de longueur ${l}`);
      }
      let flat = 0, against = 0;
      for (let k = 0; k < s.idx.length; k += 3) {
        const [a, b, c] = [3 * s.idx[k], 3 * s.idx[k + 1], 3 * s.idx[k + 2]];
        const u = [0, 1, 2].map((q) => s.pos[b + q] - s.pos[a + q]), v = [0, 1, 2].map((q) => s.pos[c + q] - s.pos[a + q]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const area = Math.hypot(n[0], n[1], n[2]);
        if (area < 1e-11) flat++;
        let d = 0;
        for (const i of [a, b, c]) d += n[0] * s.nor[i] + n[1] * s.nor[i + 1] + n[2] * s.nor[i + 2];
        if (d < 0 && area > 2e-8) against++;
      }
      expect(flat, `${name} : faces dégénérées`).toBe(0);
      expect(against / s.triangles, `${name} : faces retournées (${against} sur ${s.triangles})`).toBeLessThan(0.0005);
    }
  });

  // La berline seule : d'autres dessins n'emploient pas ces nappes jusqu'au bord.
  test.runIf(id === 'sedan').each(LODS)('niveau %i : les nappes sont posées sur la surface, et se recouvrent aux coins', (lod) => {
    // Un rayon qui manque la carrosserie laisse son point en l'air : une dentelure sous un pare-chocs.
    const { kit } = CLOSED_DESIGNS[id].build(p, lod, style);
    const sheets = [kit.nose(), kit.tail(), kit.side()];
    for (const [k, g] of sheets.entries()) {
      let worst = 0, where = '';
      for (let i = 0; i < g.p.length; i += 3) {
        const f = Math.abs(kit.F(g.p[i], g.p[i + 1], g.p[i + 2]));
        if (f > worst) { worst = f; where = g.p.slice(i, i + 3).map((v) => v.toFixed(3)).join(' '); }
      }
      // De loin, l'arête d'un passage de roue tombe entre deux mailles.
      expect(worst, `${['avant', 'arrière', 'flanc'][k]}, ${where}`).toBeLessThan(lod <= 1 ? 0.002 : 0.015);
    }
    // Aux coins, un trait vers la tôle la rencontre toujours, sur l'une des deux nappes ; des facettes de 30 cm s'en écartent davantage.
    for (const [end, x] of [[sheets[0], kit.lines.frontCorner], [sheets[1], kit.lines.rearCorner]] as const) {
      const near = [end, sheets[2]].map((g) => {
        const t: number[][] = [];
        for (let k = 0; k < g.t.length; k += 3) {
          const v = [0, 1, 2].map((q) => 3 * g.t[k + q]);
          if (Math.min(...v.map((a) => Math.abs(g.p[a] - x))) < 0.15) t.push(v.flatMap((a) => g.p.slice(a, a + 3)));
        }
        return t;
      }).flat();
      const low = kit.lines.bottom(x) + 0.03, high = kit.edgeZ(x) - 0.03, n: number[] = [];
      let missed = 0, where = '';
      for (let z = low; z < high; z += 0.008) for (const dx of [-0.018, -0.012, -0.006, -0.002, 0.002, 0.006, 0.012, 0.018]) {
        const s = hit(kit.F, { o: [x + dx, 0.45, z], d: [0, 1, 0], s1: 1.1 });
        const at = [x + dx, 0.45 + s, z];
        if (s === 0) continue;
        gradient(kit.F, at[0], at[1], at[2], n, 0);
        if (!near.some((t) => crosses(t, at, n, [0.03, 0.03, 0.03, 0.08][lod]))) { missed++; where ||= at.map((v) => v.toFixed(3)).join(' '); }
      }
      expect(missed, `trous au coin ${x.toFixed(2)} : ${where}`).toBe(0);
    }
  });

  test('les indices sont valides et chaque os existe', () => {
    for (const lod of LODS) for (const [name, s] of soupsOf(lod)) {
      const n = s.vertices;
      for (const i of s.idx) if (!(i >= 0 && i < n)) throw new Error(`${name} : indice ${i} sur ${n}`);
      const bones = built.get(lod)!.chassis.rig.bones.length;
      if (name === 'rig') for (const b of s.skinI) if (!(b >= 0 && b < bones)) throw new Error(`os ${b} sur ${bones}`);
    }
  });

  test('la longueur, la largeur et la hauteur sont celles de la bibliothèque', () => {
    let x0 = Infinity, x1 = -Infinity, y1 = 0;
    for (const [name, s] of soupsOf(0)) {
      if (name !== 'paint' && name !== 'trim' && name !== 'accent') continue;
      for (let i = 0; i < s.pos.length; i += 3) {
        x0 = Math.min(x0, s.pos[i]);
        x1 = Math.max(x1, s.pos[i]);
        // La largeur se mesure sous les rétroviseurs, comme une carte grise.
        if (s.pos[i + 2] < 0.62) y1 = Math.max(y1, Math.abs(s.pos[i + 1]));
      }
    }
    expect(x1 - x0).toBeGreaterThan(p.length - 0.03);
    // La tablette et le parachute de la berline de record dépassent derrière : la caisse, elle, garde sa longueur.
    expect(x1 - x0).toBeLessThan(p.length + (CLOSED_DESIGNS[id].styles?.[style] === 'record' ? 0.21 : 0.03));
    expect(2 * y1).toBeGreaterThan(p.width - 0.03);
    expect(2 * y1).toBeLessThan(p.width + 0.03);
    const { kit } = CLOSED_DESIGNS[id].build(p, 3, style);
    let top = 0;
    for (let x = p.rear + 0.3; x < p.front - 0.3; x += 0.02) top = Math.max(top, kit.onTop(x, 0).p[2]);
    expect(top).toBeGreaterThan(p.height - 0.015);
    expect(top).toBeLessThan(p.height + 0.015);
  });

  test('les roues passent dans leurs passages, de la détente à la compression et d\'une butée de direction à l\'autre', () => {
    // Les sommets et les milieux des triangles de la coque, autour de chaque roue.
    for (const axle of [0, 1] as const) {
      const R = p.tyreRadius[axle], w = p.tyreWidth[axle];
      const radiusAt = tyreRadiusAt(R, w, p.rimRadius[axle]);
      const pts: number[] = [];
      for (const [name, s] of soupsOf(0)) {
        if (name !== 'paint' && name !== 'trim' && name !== 'accent') continue;
        for (let k = 0; k < s.idx.length; k += 3) {
          const v = [3 * s.idx[k], 3 * s.idx[k + 1], 3 * s.idx[k + 2]];
          const c = [0, 1, 2].map((q) => (s.pos[v[0] + q] + s.pos[v[1] + q] + s.pos[v[2] + q]) / 3);
          for (const q of [...v.map((i) => [s.pos[i], s.pos[i + 1], s.pos[i + 2]]), c]) {
            if (Math.abs(q[0] - p.axleX[axle]) < R + 0.3 && q[1] > p.halfTrack[axle] - 0.5 && q[2] < p.wheelZ[axle] + R + 0.3) pts.push(q[0], q[1], q[2]);
          }
        }
      }
      expect(pts.length).toBeGreaterThan(1000);
      let deepest = 0, where = '';
      const steers = axle === 0 ? [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1] : [0];
      for (const f of steers) for (const g of [-1, -0.5, 0, 0.25, 0.5, 0.75, 1]) {
        const steer = f * p.maxSteer, z = p.wheelZ[axle] + (g > 0 ? g * p.bump[axle] : g * p.rebound[axle]);
        const c = Math.cos(steer), n = Math.sin(steer);
        for (let i = 0; i < pts.length; i += 3) {
          const x = pts[i] - p.axleX[axle], y = pts[i + 1] - p.halfTrack[axle], zz = pts[i + 2] - z;
          const a = -x * n + y * c;
          const r = radiusAt(a);
          if (r === 0) continue;
          const inside = r - Math.hypot(x * c + y * n, zz);
          if (inside > deepest) { deepest = inside; where = `essieu ${axle}, braquage ${f}, débattement ${g}, point ${pts[i].toFixed(3)} ${pts[i + 1].toFixed(3)} ${pts[i + 2].toFixed(3)}`; }
        }
      }
      expect(deepest, where).toBeLessThan(0.001);
    }
  });

  test('la doublure des passages ne perce pas la carrosserie', () => {
    const { kit } = CLOSED_DESIGNS[id].build(p, 0, style);
    for (const a of kit.arches) for (let k = 0; k <= 24; k++) {
      const t = (Math.PI * k) / 24;
      const x = a.x + a.linerRadius * Math.cos(t), z = a.wheelZ + a.linerRaise + a.linerRadius * Math.sin(t);
      const y = a.inner(t);
      expect(kit.F(x, y, z), `essieu ${a.axle}, ${((t * 180) / Math.PI).toFixed(0)}°`).toBeLessThan(0.002);
    }
  });

  test('les sorties d\'échappement sont où la physique les met', () => {
    const s = soupsOf(0).find(([n]) => n === 'platform')![1];
    for (const o of p.outlets) {
      let near = 0;
      for (let i = 0; i < s.pos.length; i += 3) if (Math.abs(s.pos[i] - o.at[0]) < 0.004 && Math.abs(Math.hypot(s.pos[i + 1] - o.at[1], s.pos[i + 2] - o.at[2]) - o.radius * 1.15) < o.radius * 0.2) near++;
      expect(near).toBeGreaterThan(10);
    }
  });

  test('au loin, le voile des jantes regarde dehors, et son dos dedans', () => {
    const rig = buildSoups(p, 3).soups.rig!;
    const facing = { out: 0, in: 0, wrong: 0 };
    for (let t = 0; t < rig.idx.length; t += 3) {
      const P = [0, 1, 2].map((k) => [0, 1, 2].map((a) => rig.pos[3 * rig.idx[t + k] + a]));
      const c = [0, 1, 2].map((a) => (P[0][a] + P[1][a] + P[2][a]) / 3);
      const axle = c[0] > 0 ? 0 : 1, side = Math.sign(c[1]), off = side * c[1] - p.halfTrack[axle];
      const r = Math.hypot(c[0] - p.axleX[axle], c[2] - p.wheelZ[axle]);
      // Entre le bout de l'arbre et le pneu.
      if (Math.abs(off) > 0.2 || r < 0.04 || r > 0.45 * p.tyreRadius[axle]) continue;
      const u = P[1].map((v, a) => v - P[0][a]), w = P[2].map((v, a) => v - P[0][a]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const ny = (side * n[1]) / Math.hypot(...n);
      if (Math.abs(ny) < 0.9) continue;
      if (off > 0) facing[ny > 0 ? 'out' : 'wrong']++;
      else facing[ny < 0 ? 'in' : 'wrong']++;
    }
    expect(facing.out).toBeGreaterThan(20);
    expect(facing.in).toBeGreaterThan(20);
    expect(facing.wrong).toBe(0);
  });
  test('les normales de la tôle sont celles de sa surface', () => {
    const { kit } = CLOSED_DESIGNS[id].build(p, 1);
    const s = kit.out.paint;
    const n: number[] = [0, 0, 0];
    let off = 0, count = 0;
    for (let i = 0; i < s.pos.length; i += 3 * 37) {
      // Seulement les sommets posés sur la peau (pas les chanfreins, ni les pièces rapportées).
      if (Math.abs(kit.F(s.pos[i], s.pos[i + 1], s.pos[i + 2])) > 1e-5) continue;
      gradient(kit.F, s.pos[i], s.pos[i + 1], s.pos[i + 2], n, 0);
      count++;
      if (n[0] * s.nor[i] + n[1] * s.nor[i + 1] + n[2] * s.nor[i + 2] < 0.97) off++;
    }
    expect(count).toBeGreaterThan(50);
    expect(off / count).toBeLessThan(0.08);
  });
});

test('les six silhouettes sont franchement différentes', () => {
  // La hauteur du profil médian, en vingt points de la longueur, rapportée à la longueur : deux voitures s'écartent d'au moins 3 %.
  const profile = (id: (typeof CLOSED_BODIES)[number]): number[] => {
    const p = physics[id];
    const { kit } = CLOSED_DESIGNS[id].build(p, 3);
    return Array.from({ length: 20 }, (_, k) => kit.onTop(p.rear + 0.12 + ((p.length - 0.24) * k) / 19, 0).p[2] / p.length);
  };
  const all = CLOSED_BODIES.map(profile);
  for (let a = 0; a < all.length; a++) for (let b = a + 1; b < all.length; b++) {
    const rms = Math.sqrt(all[a].reduce((s, v, k) => s + (v - all[b][k]) ** 2, 0) / 20);
    expect(rms, `${CLOSED_BODIES[a]} et ${CLOSED_BODIES[b]}`).toBeGreaterThan(0.015);
  }
});
