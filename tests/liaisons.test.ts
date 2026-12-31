// Les liaisons restent jointes sur tout le débattement et tout le braquage, sans navigateur.
import { describe, expect, test } from 'vitest';
import { buildChassis } from '../src/cars/chassis/build.ts';
import { CLOSED_BODIES, CLOSED_DESIGNS, poseState, restState } from '../src/cars/index.ts';
import { dist } from '../src/cars/kit/vec.ts';
import { allPhysics } from './outils.ts';

const physics = await allPhysics();

/** Tout ce que les roues peuvent faire : chacune de la détente à la compression, braquage d'une butée à l'autre, un peu de carrossage. */
function* poses(id: (typeof CLOSED_BODIES)[number]) {
  const p = physics[id];
  const s = restState(p);
  const levels = [-1, -0.5, 0, 0.5, 1];
  for (const left of levels) for (const right of levels) for (const steer of [-1, -0.5, 0, 0.5, 1]) for (const camber of [-0.04, 0, 0.04]) {
    poseState(p, s, { heave: 0, roll: 0, pitch: 0, steer: steer * p.maxSteer });
    s.wheels.forEach((w, i) => {
      const a = i < 2 ? 0 : 1;
      const f = i % 2 === 0 ? left : right;
      w.travel = f > 0 ? f * p.bump[a] : -f * -p.rebound[a];
      w.center[2] = p.wheelZ[a] + w.travel;
      w.camber = p.suspension[a] === 'rigidAxle' ? 0 : camber;
      w.spin = 2.1 * left + 0.7 * steer;
    });
    if (p.suspension[1] === 'rigidAxle') {
      const roll = (s.wheels[2].travel - s.wheels[3].travel) / (2 * p.halfTrack[1]);
      s.wheels[2].camber = s.wheels[3].camber = -roll;
    }
    yield s;
  }
}

describe.each(CLOSED_BODIES)('%s', (id) => {
  const p = physics[id];
  const { rig, knuckles, hubs } = buildChassis(p, CLOSED_DESIGNS[id].build(p, 2).chassis, 1);

  test('au repos, les os ne bougent rien', () => {
    rig.update(restState(p));
    for (const [k, b] of rig.bones.entries()) for (let i = 0; i < 16; i++) expect(Math.abs(rig.m[k][i] - (i % 5 === 0 ? 1 : 0)), `${b.name} [${i}]`).toBeLessThan(1e-9);
  });

  test('chaque liaison reste jointe', () => {
    expect(rig.joints.length).toBeGreaterThan(15);
    let worst = 0, where = '';
    for (const s of poses(id)) {
      rig.update(s);
      for (const j of rig.joints) {
        const d = dist(rig.at(j.a), rig.at(j.b));
        if (d > worst) { worst = d; where = j.name; }
      }
    }
    expect(worst, where).toBeLessThan(1e-6);
  });

  test('les bras et les biellettes gardent leur longueur, à leur tolérance près', () => {
    const worst = new Map<string, number>();
    for (const s of poses(id)) {
      rig.update(s);
      for (const k of rig.sticks) {
        const change = Math.abs(dist(rig.at(k.a), rig.at(k.b)) / dist(k.a.p, k.b.p) - 1);
        worst.set(k.name, Math.max(worst.get(k.name) ?? 0, change));
        expect(change, k.name).toBeLessThan(k.tolerance);
      }
    }
    expect(worst.size).toBe(rig.sticks.length);
  });

  test('les tiges d\'amortisseur restent dans leur tube, et ne le traversent pas', () => {
    expect(rig.sliders.length).toBe(4);
    for (const s of poses(id)) {
      rig.update(s);
      for (const k of rig.sliders) {
        const l = dist(rig.at(k.lower), rig.at(k.upper));
        expect(l - k.tube, `${k.name} : tige visible`).toBeGreaterThan(0.004);
        expect(k.tube + k.rod - l, `${k.name} : tige engagée`).toBeGreaterThan(0.008);
        expect(l - k.rod, `${k.name} : fond du tube`).toBeGreaterThan(0.004);
      }
    }
  });

  test('les ressorts se compriment sans que leurs spires se touchent', () => {
    expect(rig.coils.length).toBe(4);
    for (const s of poses(id)) {
      rig.update(s);
      for (const k of rig.coils) expect(dist(rig.at(k.lower), rig.at(k.upper)), k.name).toBeGreaterThan(k.solid);
    }
  });

  test('les roues sont là où la physique les met, et tournent avec elle', () => {
    for (const s of poses(id)) {
      rig.update(s);
      s.wheels.forEach((w, i) => {
        const a = i < 2 ? 0 : 1;
        const rest: [number, number, number] = [p.axleX[a], (i % 2 === 0 ? 1 : -1) * p.halfTrack[a], p.wheelZ[a]];
        for (const bone of [knuckles[i], hubs[i]]) expect(dist(rig.at({ bone, p: rest }), w.center)).toBeLessThan(1e-9);
        // Un point devant l'axe, sur la jante : braqué de δ, il va vers la gauche ; roulant, il descend.
        const front = rig.at({ bone: knuckles[i], p: [rest[0] + 0.1, rest[1], rest[2]] });
        expect(Math.atan2(front[1] - w.center[1], front[0] - w.center[0])).toBeCloseTo(w.steer, 6);
      });
    }
    const s = restState(p);
    s.wheels[0].spin = 0.2;
    rig.update(s);
    const top = rig.at({ bone: hubs[0], p: [p.axleX[0], p.halfTrack[0], p.wheelZ[0] + 0.2] });
    expect(top[0], 'en marche avant, le haut de la roue avance').toBeGreaterThan(p.axleX[0] + 0.03);
  });
});
