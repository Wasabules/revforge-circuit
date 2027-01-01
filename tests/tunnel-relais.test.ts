// Le relais dans le tunnel : celle qu'on quitte s'en va, la suivante arrive, et aucune n'en traverse une autre, même en plein coup de gaz ou en en passant
// plusieurs d'affilée.
import { expect, test } from 'vitest';
import { FAR, FROM, GAP, arrivalAt, behind, clear, coasting, departure, partWays, type Rush } from '../src/game/sim/convoy.ts';

const DT = 1 / 60;
interface Car { x: number; v: number; age: number; from: number; pull: number; leaving: boolean; top: number }

/** On tient les gaz `held` secondes, on les lâche `wait` secondes, puis on change de voiture aux instants `picks`. */
function relay(pulls: readonly number[], held: number, wait: number, picks: readonly number[]): { back: number; gap: number; kept: number; brake: number } {
  const gas: Rush & { a: number } = { age: -1, v: 0, a: 0, lead: 0, leadV: 0 };
  const rush = (on: boolean): void => {
    gas.age = on ? Math.max(0, gas.age) + DT : -1;
    gas.a = on ? departure(gas.age, gas.v, pulls[0]) : coasting(gas.v);
    gas.v = Math.max(0, gas.v + gas.a * DT);
    const lead = row.length === 1 ? Math.max(-0.5, Math.min(1.5, gas.a * 0.2)) : 0;
    gas.leadV += (12 * (lead - gas.lead) - 6.9 * gas.leadV) * DT;
    gas.lead += gas.leadV * DT;
  };
  const car = (from: number): Car => ({ x: -from, v: 0, age: 0, from, pull: pulls[row.length % pulls.length], leaving: false, top: -Infinity });
  const row: Car[] = [];
  row.push(car(0));
  for (let t = 0; t < held; t += DT) rush(true);
  for (let t = 0; t < wait; t += DT) rush(false);
  let back = 0, gap = Infinity, kept = 0, brake = 0, next = 0;
  for (let t = 0; t < 14; t += DT) {
    const last = row[row.length - 1];
    if (next < picks.length && t >= picks[next]) {
      next++;
      // Encore au loin, la nouvelle est remplacée sur place : rien ne change sur la route.
      if (last.x >= FAR) {
        if (row.length === 1) {
          const before = gas.v;
          partWays(last, gas);
          kept = last.v - before;
          last.leaving = true;
        }
        row.push(car(Math.max(FROM, GAP - Math.min(...row.map((c) => c.x)))));
      }
    }
    rush(false);
    row.forEach((c, k) => {
      const ahead = row[k - 1];
      if (!c.leaving && k < row.length - 1 && ahead.leaving && clear({ x: c.x, v: c.v + gas.v }, ahead)) {
        partWays(c, { age: -1, v: gas.v, lead: 0, leadV: 0 });
        c.leaving = true;
      }
      c.age += DT;
      if (!c.leaving) {
        if (c.from) Object.assign(c, arrivalAt(c.age, c.from));
        return;
      }
      const own = departure(c.age, c.v, c.pull), a = ahead ? Math.min(own, behind(c, ahead)) : own;
      brake = Math.max(brake, -a);
      c.v += a * DT;
      c.x += (c.v - gas.v) * DT;
      c.top = Math.max(c.top, c.x);
      back = Math.max(back, c.top - c.x);
    });
    for (let k = 1; k < row.length; k++) gap = Math.min(gap, row[k - 1].x - row[k].x);
  }
  return { back, gap, kept, brake };
}

const PULLS = [[4.5], [8.5], [4.5, 8.5, 6], [8.5, 4.5, 8.5]] as const;

test('quittée en plein élan, une voiture garde sa vitesse et ne recule pas', () => {
  for (const pulls of PULLS) for (const held of [0, 0.3, 1.1, 3, 8]) for (const wait of [0, 0.5, 2]) {
    const { back, gap, kept } = relay(pulls, held, wait, [0]), name = `élans ${pulls}, gaz ${held} s, lâchés ${wait} s`;
    expect(Math.abs(kept), `${name} : sa vitesse`).toBeLessThan(2.5);
    expect(back, `${name} : recul`).toBeLessThan(0.3);
    expect(gap, `${name} : écart`).toBeGreaterThan(8);
  }
});

test('plusieurs choix d’affilée : aucune n’en traverse une autre', () => {
  for (const pulls of PULLS) for (const held of [0, 3, 8]) for (const every of [0.4, 0.8, 1.2, 1.6, 2, 2.5, 3.5, 5]) {
    const { back, gap, brake } = relay(pulls, held, 0, [0, 1, 2, 3].map((k) => k * every)), name = `élans ${pulls}, gaz ${held} s, une toutes les ${every} s`;
    expect(back, `${name} : recul`).toBeLessThan(0.3);
    // Une longueur de voiture, et de quoi respirer.
    expect(gap, `${name} : écart`).toBeGreaterThan(7);
    // Repartie trop tôt, elle se jetterait sur celle de devant et pilerait.
    expect(brake, `${name} : freinage`).toBeLessThan(2);
  }
});
