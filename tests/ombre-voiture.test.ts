// L'ombre d'une voiture : d'un seul tenant. Une carte d'ombre ne dessine que l'envers des faces ; la carrosserie est faite de feuilles ouvertes, et
// sans leur doublure (`toShadow`, src/cars/car.ts) le soleil passait par le capot, le toit et les vitres.
import { describe, expect, test } from 'vitest';
import type * as THREE from 'three';
import { BODY_IDS, isOpen } from '../src/cars/index.ts';
import { Garage, shadowOf } from '../src/cars/car.ts';
import type { CarPhysics } from '../src/cars/physics.ts';
import { allPhysics } from './outils.ts';

const physics = await allPhysics(), garage = new Garage();
const CELL = 0.05, PARTS = ['paint', 'accent', 'trim', 'glass', 'platform'] as const;

/** Le sol sous la voiture, soleil de côté à cette hauteur (degrés) : 1 où un triangle arrête la lumière. `back` : l'envers seul, comme la carte d'ombre. */
function ground(p: CarPhysics, meshes: (THREE.BufferGeometry | undefined)[], elevation: number, back: boolean): Uint8Array {
  const e = (elevation * Math.PI) / 180, t = Math.tan(e), far = p.height / t + p.width / 2 + 0.3;
  const nx = Math.ceil((p.length + 0.6) / CELL), ny = Math.ceil((far + p.width / 2 + 0.3) / CELL), out = new Uint8Array(nx * ny);
  const P = [[0, 0], [0, 0], [0, 0]], v = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const edge = (a: number[], b: number[], x: number, y: number): number => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  for (const g of meshes) {
    if (!g) continue;
    const pos = g.getAttribute('position').array, idx = g.getIndex()!.array;
    for (let k = 0; k < idx.length; k += 3) {
      for (let q = 0; q < 3; q++) {
        for (let c = 0; c < 3; c++) v[q][c] = pos[3 * idx[k + q] + c];
        P[q][0] = (v[q][0] + p.length / 2 + 0.3) / CELL;
        P[q][1] = (v[q][1] - v[q][2] / t + far) / CELL;
      }
      // L'aire projetée, signée : positive, la face regarde le soleil.
      const area = edge(P[0], P[1], P[2][0], P[2][1]);
      if (area === 0 || (back && area > 0)) continue;
      const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]))), x1 = Math.min(nx - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0])));
      const y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]))), y1 = Math.min(ny - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const s = Math.sign(area);
        if (s * edge(P[0], P[1], x + 0.5, y + 0.5) >= 0 && s * edge(P[1], P[2], x + 0.5, y + 0.5) >= 0 && s * edge(P[2], P[0], x + 0.5, y + 0.5) >= 0) out[y * nx + x] = 1;
      }
    }
  }
  return out;
}
const dark = (g: Uint8Array): number => g.reduce((n, v) => n + v, 0) * CELL * CELL;

describe('l’ombre d’une voiture', () => {
  test.each(BODY_IDS)('%s : tout ce que touche le soleil fait ombre', (id) => {
    const p = physics[id], set = garage.lodSet(p, 2);
    for (const elevation of [12, 31, 50, 70]) {
      const full = ground(p, PARTS.map((n) => set.geometry[n]), elevation, false);
      const drawn = ground(p, PARTS.map((n) => shadowOf(set)[n]), elevation, true);
      const bare = ground(p, PARTS.map((n) => set.geometry[n]), elevation, true);
      let light = 0;
      for (let i = 0; i < full.length; i++) if (full[i] && !drawn[i]) light += CELL * CELL;
      // Un liseré de quelques centimètres, là où la doublure rentre.
      expect(light, `soleil à ${elevation}° : ${light.toFixed(2)} m² de jour sur ${dark(full).toFixed(1)}`).toBeLessThan(0.02 * dark(full));
      // Et la doublure y est pour quelque chose : sans elle, le jour passe. La moto et la monoplace, elles, sont faites de volumes pleins.
      if (elevation === 50 && !isOpen(id)) expect(dark(full) - dark(bare)).toBeGreaterThan(0.05 * dark(full));
    }
  });
});
