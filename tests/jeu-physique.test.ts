import { expect, test } from 'vitest';
import { BODY_IDS, CAR_PRESETS, type BodyId } from '../src/cars/index.ts';
import { STEP } from '../src/game/physics/world.ts';
import { WheelProbe, wheelContact } from '../src/game/physics/wheelGround.ts';
import { bareMap, library, run, speedOf, worldWith } from './jeu-outils.ts';
import type { RevforgeVehicle, Terrain } from '#revforge';

/** Le châssis de référence, au même pas que le jeu. */
async function alone(body: BodyId): Promise<{ v: RevforgeVehicle; ground: Terrain }> {
  const lib = await library();
  const v = lib.createVehicle({ preset: CAR_PRESETS[body] });
  const ground = lib.createFlatTerrain({ surface: 'asphalt' });
  v.place({ position: [0, 0, v.mount.rideHeightM], orientation: [1, 0, 0, 0], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] });
  return { v, ground };
}

const within = (a: number, b: number, share: number): void => expect(Math.abs(a / b - 1), `${a} face à ${b}`).toBeLessThan(share);

function aloneZeroTo(v: RevforgeVehicle, ground: Terrain, target: number, dt: number): number {
  for (let t = 0; t < 40; t += dt) {
    v.stepAlone(dt, { throttle: 1 }, ground);
    if (v.output().body.velocity[0] >= target) return t + dt;
  }
  return Infinity;
}

for (const body of BODY_IDS) {
  // Un scooter de 50 cm³ n'ira jamais à 100.
  const target = body === 'scooter' ? 40 : 100;
  test(`0 à ${target} et freinage, comme le châssis de référence : ${body}`, async () => {
    const { v, ground } = await alone(body);
    const ref = aloneZeroTo(v, ground, target / 3.6, STEP);
    const { world, car } = await worldWith(bareMap(), body);
    let time = Infinity;
    run(world, 40, (_t, c) => { c.controls.throttle = 1; }, STEP, (t) => {
      if (car.body.velocity[0] >= target / 3.6) {
        time = t;
        return true;
      }
    });
    // Le ralenti d'un 50 cm³ n'en est pas au même point au départ des deux côtés : un dixième de seconde sur huit.
    within(time, ref, body === 'scooter' ? 0.02 : 0.01);
    // Le freinage, d'une voiture posée en roulant : la même vitesse au même instant des deux côtés.
    const v0 = body === 'scooter' ? 13.9 : 27.9;
    v.place({ position: [0, 0, v.mount.rideHeightM], orientation: [1, 0, 0, 0], velocity: [v0, 0, 0], angularVelocity: [0, 0, 0] });
    for (let k = 0; k < 240; k++) v.stepAlone(STEP, {}, ground);
    const b0 = v.output().body;
    for (let k = 0; k < 3600 && v.output().body.velocity[0] > 0.1; k++) v.stepAlone(STEP, { brake: 1 }, ground);
    car.place(0, 0, 0, v0);
    Object.assign(car.controls, { throttle: 0, brake: 0 });
    run(world, 1);
    const x0 = car.body.position[0];
    car.controls.brake = 1;
    run(world, 15, undefined, STEP, () => car.body.velocity[0] < 0.1);
    within(car.body.position[0] - x0, v.output().body.position[0] - b0.position[0], 0.01);
    world.destroy();
    v.destroy();
    ground.destroy();
  });
}

test('un cercle au volant tenu : même rayon et même lacet que le châssis de référence', async () => {
  for (const body of ['compact', 'supercar'] as const) {
    const { v, ground } = await alone(body);
    const drive = (speed: number, t: number): { throttle: number; steeringWheelRad: number } => ({ throttle: Math.max(0, Math.min(1, 0.35 * (14 - speed))), steeringWheelRad: 1.2 * Math.min(1, t / 2) });
    const { world, car } = await worldWith(bareMap(), body);
    const radius = (px: number, py: number, vx: number, vy: number, yaw: number): number => {
      void px;
      void py;
      return Math.hypot(vx, vy) / yaw;
    };
    let t = 0;
    for (; t < 16; t += STEP) {
      const b = v.output().body;
      v.stepAlone(STEP, drive(Math.hypot(b.velocity[0], b.velocity[1]), t), ground);
      Object.assign(car.controls, drive(speedOf(car), t));
      world.step(STEP);
    }
    const r = v.output().body;
    const c = car.body;
    within(speedOf(car), Math.hypot(r.velocity[0], r.velocity[1]), 0.01);
    within(c.angular[2], r.angularVelocity[2], 0.01);
    within(radius(0, 0, c.velocity[0], c.velocity[1], c.angular[2]), radius(0, 0, r.velocity[0], r.velocity[1], r.angularVelocity[2]), 0.01);
    world.destroy();
    v.destroy();
    ground.destroy();
  }
});

test('le pas de 1/120, 1/240 ou 1/480 s donne la même voiture', async () => {
  const times: number[] = [], stops: number[] = [];
  for (const hz of [120, 240, 480]) {
    const { world, car } = await worldWith(bareMap(), 'coupe');
    let time = 0;
    run(world, 30, (_t, c) => { c.controls.throttle = 1; }, 1 / hz, (t) => {
      time = t;
      return car.body.velocity[0] > 100 / 3.6;
    });
    const x = car.body.position[0];
    car.controls.throttle = 0;
    car.controls.brake = 1;
    run(world, 10, undefined, 1 / hz, () => car.body.velocity[0] < 0.1);
    times.push(time);
    stops.push(car.body.position[0] - x);
    world.destroy();
  }
  console.log('0-100', times.map((v) => v.toFixed(3)), '100-0', stops.map((v) => v.toFixed(2)));
  for (const k of [0, 2]) {
    within(times[k], times[1], 0.01);
    within(stops[k], stops[1], 0.015);
  }
});

test('au repos, la caisse ne rampe ni ne vibre : à plat, sur une pente et en travers d’elle', async () => {
  for (const slope of [0, 0.1]) {
    for (const body of BODY_IDS) {
      for (const heading of slope ? [0, 0.8, 1.57] : [0.3]) {
        const { world, car } = await worldWith(bareMap((x) => slope * x), body, 0, 0, heading);
        car.controls.brake = slope ? 1 : 0;
        run(world, 5);
        const p = [...car.body.position];
        let shake = 0;
        run(world, 4, undefined, STEP, () => {
          shake = Math.max(shake, speedOf(car));
        });
        const creep = Math.hypot(car.body.position[0] - p[0], car.body.position[1] - p[1], car.body.position[2] - p[2]);
        expect(creep, `${body} rampe, pente ${slope}, cap ${heading}`).toBeLessThan(0.0005);
        expect(shake, `${body} vibre, pente ${slope}, cap ${heading}`).toBeLessThan(0.003);
        world.destroy();
      }
    }
  }
});

test('le plan sous la roue est exactement celui d’un plan, dans tous les sens', () => {
  for (const [a, b] of [[0, 0], [0.1, 0], [0, 0.15], [0.2, -0.2], [-0.35, 0.1]]) {
    const map = bareMap((x, y) => a * x + b * y + 0.3);
    const probe = new WheelProbe(map, 0.31, 0.225);
    const n = [-a, -b, 1].map((v) => v / Math.hypot(a, b, 1));
    for (const yaw of [0, 0.7, 2]) {
      for (const lift of [-0.02, 0.01]) {
        // Le centre à R + lift du plan, au-dessus de (2, 1).
        const foot = [2, 1, a * 2 + b + 0.3];
        const c = foot.map((v, i) => v + n[i] * (0.31 + lift));
        const out = wheelContact();
        // L'avant de la roue, dans le plan du sol ; son haut et son axe, d'une caisse posée dessus.
        const f = [Math.cos(yaw), Math.sin(yaw), 0];
        const k = f[0] * n[0] + f[1] * n[1];
        const fw = f.map((v, i) => v - k * n[i]);
        probe.probe(out, c, fw, n, [-Math.sin(yaw), Math.cos(yaw), 0], 0.6);
        const d = n[0] * (c[0] - out.point[0]) + n[1] * (c[1] - out.point[1]) + n[2] * (c[2] - out.point[2]);
        expect(out.hit).toBe(true);
        expect(Math.abs(d - (0.31 + lift))).toBeLessThan(1e-4);
        expect(Math.hypot(out.normal[0] - n[0], out.normal[1] - n[1], out.normal[2] - n[2])).toBeLessThan(2e-4);
      }
    }
  }
});

test('une marche : la roue la touche avant que son centre y soit, et sa poussée tourne sans saut', () => {
  const h = 0.12, R = 0.31;
  const map = bareMap((x) => (x > 0 ? h : 0));
  const probe = new WheelProbe(map, R, 0.225);
  const out = wheelContact();
  // Le bord touche le disque quand son centre est à √(R² − (R − h)²) devant lui.
  const first = Math.sqrt(R * R - (R - h) * (R - h));
  let before = 0, tilt = 0, jump = 0, last = NaN;
  for (let x = -0.4; x < 0.3; x += 0.004) {
    probe.probe(out, [x, 0, R - 0.015], [1, 0, 0], [0, 0, 1], [0, 1, 0], 0.6);
    const defl = R - (out.normal[0] * (x - out.point[0]) + out.normal[2] * (R - 0.015 - out.point[2]));
    if (!Number.isNaN(last)) jump = Math.max(jump, Math.abs(defl - last));
    last = defl;
    if (x < -first - 0.03) {
      before = Math.max(before, Math.abs(out.normal[0]));
      expect(defl).toBeCloseTo(0.015, 4);
    }
    tilt = Math.min(tilt, out.normal[0]);
  }
  expect(before).toBeLessThan(1e-6);
  // Contre le bord, la poussée recule la roue (normale vers −x).
  expect(tilt).toBeLessThan(-0.4);
  // D'un pas de 4 mm à l'autre, l'écrasement ne saute pas (un rayon vertical sauterait de 12 cm).
  expect(jump).toBeLessThan(0.012);
});
