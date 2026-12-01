// Les marques au sol : leur noirceur suit l'énergie frottée sur la route, et une légère perte d'adhérence ne noircit rien.
import { expect, test } from 'vitest';
import type { BufferAttribute } from 'three';
import type { BodyId } from '../src/cars/index.ts';
import type { CarHost } from '../src/game/physics/carHost.ts';
import { STEP } from '../src/game/physics/world.ts';
import { Marks, RUBBER_DARKEST, RUBBER_FROM, RUBBER_SCALE, contactLength, rubberOpacity, rubbingPower, sweptWidth, type Rub } from '../src/game/render/marks.ts';
import { bareMap, run, worldWith } from './jeu-outils.ts';

type HostControls = CarHost['controls'];

/** La plus forte opacité déposée par une roue (le 95e centile de ses morceaux de 0,2 m), de `from` à `to` secondes. */
async function darkest(body: BodyId, speed: number, aids: boolean, drive: (t: number, c: HostControls, car: CarHost) => void, from: number, to: number): Promise<number> {
  const { world, car } = await worldWith(bareMap(), body, 0, 0, 0, speed);
  car.vehicle.aids = { abs: aids, traction: aids, stability: aids };
  const last = car.out.wheels.map((w) => [...w.point]);
  const sum = [0, 0, 0, 0], gap = [0, 0, 0, 0], laid: number[][] = [[], [], [], []];
  run(world, to, (t, c) => drive(t, c.controls, c), STEP, (t) => {
    car.out.wheels.forEach((w, i) => {
      const dx = w.point[0] - last[i][0], dy = w.point[1] - last[i][1];
      last[i] = [...w.point];
      if (t < from) return;
      sum[i] += rubbingPower(w.tyreForceX, w.tyreForceY, w.slipSpeedX, w.slipSpeedY) * STEP;
      gap[i] += Math.hypot(dx, dy);
      if (gap[i] < 0.2) return;
      laid[i].push(rubberOpacity(sum[i] / (gap[i] * car.physics.tyreWidth[i < 2 ? 0 : 1])));
      sum[i] = gap[i] = 0;
    });
  });
  world.destroy();
  return Math.max(...laid.map((a) => (a.length ? a.sort((x, y) => x - y)[Math.floor(0.95 * (a.length - 1))] : 0)));
}

test('une courbe soutenue, la limite et un freinage sous ABS ne noircissent pas la route ; une roue bloquée, un patinage franc, si', async () => {
  const turn = (angle: number) => (_t: number, c: HostControls): void => {
    c.steeringWheelRad = angle;
    c.throttle = 0.35;
  };
  const brake = (t: number, c: HostControls): void => {
    c.brake = t > 0.3 ? 1 : 0;
  };
  const full = (_t: number, c: HostControls): void => {
    c.throttle = 1;
  };
  expect(await darkest('compact', 20, true, turn(1.3), 2, 4)).toBe(0);
  expect(await darkest('compact', 22, true, turn(2.2), 1.5, 4)).toBeLessThan(0.05);
  expect(await darkest('compact', 30, true, brake, 0.6, 2.2)).toBeLessThan(0.08);
  expect(await darkest('compact', 0, true, full, 0.3, 3)).toBeLessThan(0.08);
  const locked = await darkest('compact', 30, false, brake, 0.8, 2.2);
  expect(locked).toBeGreaterThan(0.3);
  expect(locked).toBeLessThan(0.5);
  expect(await darkest('supercar', 0, false, full, 0.3, 3)).toBeGreaterThan(0.5);
});

test('la gomme : rien sous le seuil, de plus en plus ensuite, jamais toute la route ; une manœuvre lente ne marque pas', () => {
  expect(rubberOpacity(RUBBER_FROM)).toBe(0);
  let before = 0;
  for (let e = RUBBER_FROM + 500; e < 1e6; e *= 1.3) {
    const a = rubberOpacity(e);
    expect(a).toBeGreaterThanOrEqual(before);
    expect(a).toBeLessThanOrEqual(RUBBER_DARKEST);
    before = a;
  }
  expect(rubbingPower(4000, 0, 0.5, 0)).toBe(0);
  expect(rubbingPower(4000, 1000, 3, -2)).toBeCloseTo(14000, 6);
});

const rub = (amount: number, o: Partial<Rub> = {}): Rub => ({ loose: false, amount, lean: 0, width: 0.2, length: contactLength(4000, 0.2), reach: 2, ...o });
const attribute = (m: Marks, name: string): BufferAttribute => m.mesh.geometry.getAttribute(name) as BufferAttribute;
/** Le dépôt aux quatre coins du quadrilatère k. */
const deposits = (m: Marks, k: number): number[] => [0, 1, 2, 3].map((v) => attribute(m, 'aBand').getY(4 * k + v));
/** Roule tout droit, en frottant `joules` par mètre. */
function roll(m: Marks, from: number, to: number, step: number, joules: number, o: Partial<Rub> = {}, fx = 1, fz = 0): void {
  const n = Math.round(Math.abs(to - from) / step), way = Math.sign(to - from);
  for (let k = 1; k <= n; k++) m.lay(0, from + way * k * step, 0, 0, fx, fz, rub(joules * step, o), 0, 0, 0);
}

test('la bande naît et s’éteint en fondu, et un roulement ordinaire ne pose rien', () => {
  const m = new Marks();
  m.lay(0, 0, 0, 0, 1, 0, rub(0), 0, 0, 0);
  roll(m, 0, 10, 0.2, 100);
  expect(m.count).toBe(0);
  roll(m, 10, 14, 0.2, 4000);
  roll(m, 14, 20, 0.2, 0);
  const n = m.count;
  expect(n).toBeGreaterThan(20);
  expect(n).toBeLessThan(40);
  for (const d of deposits(m, 0).slice(0, 2)) expect(d).toBeLessThan(RUBBER_FROM / RUBBER_SCALE);
  for (const d of deposits(m, n - 1).slice(2)) expect(d).toBeLessThan(RUBBER_FROM / RUBBER_SCALE);
  // La naissance et l'extinction prennent plus d'un morceau.
  expect(deposits(m, 1)[2]).toBeLessThan((0.8 * 20000) / RUBBER_SCALE);
  expect(deposits(m, 20)[2]).toBeGreaterThan(RUBBER_FROM / RUBBER_SCALE);
  expect(deposits(m, 18)[2]).toBeCloseTo(20000 / RUBBER_SCALE, 1);
  // Les morceaux se suivent sans trou ni marche.
  const p = attribute(m, 'position');
  for (let k = 1; k < n; k++) {
    for (const v of [0, 1]) {
      expect(p.getX(4 * k + v)).toBeCloseTo(p.getX(4 * (k - 1) + v + 2), 5);
      expect(p.getZ(4 * k + v)).toBeCloseTo(p.getZ(4 * (k - 1) + v + 2), 5);
    }
    expect(deposits(m, k)[0]).toBeCloseTo(deposits(m, k - 1)[2], 5);
  }
  m.dispose();
});

test('la même marque à 20 et à 240 images par seconde', () => {
  const at = (step: number): number => {
    const m = new Marks();
    m.lay(0, 0, 0, 0, 1, 0, rub(0), 0, 0, 0);
    roll(m, 0, 30, step, 3000);
    const d = deposits(m, m.count - 1)[2];
    m.dispose();
    return d;
  };
  const slow = at(1.25), fast = at(30 / 290);
  expect(slow).toBeCloseTo(15000 / RUBBER_SCALE, 1);
  expect(Math.abs(slow / fast - 1)).toBeLessThan(0.03);
});

test('une roue en travers laisse la longueur de son aire de contact, et un demi-tour commence une autre bande', () => {
  const length = contactLength(4000, 0.2);
  expect(sweptWidth(0.2, length, 1, 0)).toBeCloseTo(0.2, 9);
  expect(sweptWidth(0.2, length, 0, 1)).toBeCloseTo(length, 9);
  const m = new Marks();
  m.lay(0, 0, 0, 0, 0, 1, rub(0), 0, 0, 0);
  roll(m, 0, 4, 0.2, 4000, {}, 0, 1);
  const p = attribute(m, 'position');
  const k = m.count - 1;
  expect(Math.abs(p.getZ(4 * k + 2) - p.getZ(4 * k + 3))).toBeCloseTo(length, 5);
  roll(m, 4, 0, 0.2, 4000, {}, 0, 1);
  // Le premier morceau du retour : il part de zéro, sans se replier sur l'aller.
  const back = Array.from({ length: m.count - k - 1 }, (_, i) => k + 1 + i).find((q) => p.getX(4 * q + 2) < p.getX(4 * q))!;
  expect(deposits(m, back)[0]).toBe(0);
  m.dispose();
});

test('l’épaule chargée marque la première, et la bande épouse un sol en dévers', () => {
  const m = new Marks();
  m.ground = (x, z) => 0.1 * x - 0.15 * z;
  m.lay(0, 0, 0, 0, 1, 0, rub(0), 0, 0, 0);
  roll(m, 0, 4, 0.2, 4000, { lean: 0.5 });
  const p = attribute(m, 'position'), n = attribute(m, 'normal'), k = m.count - 1;
  expect(attribute(m, 'aBand').getZ(4 * k + 2)).toBeCloseTo(0.5, 5);
  // u = 1 à gauche de la marche (z négatif dans three.js quand on roule vers +x).
  expect(attribute(m, 'aBand').getX(4 * k + 2)).toBe(1);
  expect(p.getZ(4 * k + 2)).toBeLessThan(p.getZ(4 * k + 3));
  for (const v of [0, 1, 2, 3]) {
    const i = 4 * k + v;
    expect(p.getY(i) - m.ground(p.getX(i), p.getZ(i))).toBeCloseTo(0.012, 4);
    const l = Math.hypot(0.1, 1, 0.15);
    expect(n.getX(i)).toBeCloseTo(-0.1 / l, 4);
    expect(n.getY(i)).toBeCloseTo(1 / l, 4);
    expect(n.getZ(i)).toBeCloseTo(0.15 / l, 4);
  }
  m.dispose();
});

test('l’anneau se reprend sans déborder, et une voiture remise en place ne tire pas un trait', () => {
  const m = new Marks();
  m.lay(0, 0, 0, 0, 1, 0, rub(0), 0, 0, 0);
  roll(m, 0, 1400, 0.2, 4000);
  expect(m.count).toBeGreaterThan(6000);
  m.flush();
  const count = m.count;
  expect(m.mesh.geometry.drawRange.count).toBe(6 * 6000);
  m.lay(0, 1450, 0, 8, 1, 0, rub(4000), 0, 0, 0);
  expect(m.count).toBe(count);
  m.clear();
  expect(m.mesh.geometry.drawRange.count).toBe(0);
  m.dispose();
});
