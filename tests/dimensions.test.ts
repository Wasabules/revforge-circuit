// Ce que le dessin recopie de Revforge, comparé à sa source quand elle est là : le dépôt à côté (REVFORGE, par défaut ../revforge).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { BODY_IDS, CAR_PRESETS, SUSPENSIONS, isTwoWheeler } from '../src/cars/index.ts';
import { presetOf } from '../src/cars/library.ts';
import { allPhysics } from './outils.ts';

const physics = await allPhysics();
const repo = process.env.REVFORGE ?? fileURLToPath(new URL('../../revforge', import.meta.url));
const source = (f: string): string => readFileSync(`${repo}/${f}`, 'utf8');
const near = existsSync(`${repo}/core/src/chassis.cpp`);

describe.each(BODY_IDS)('%s', (id) => {
  const p = physics[id];
  test('vient du préréglage de sa carrosserie', () => {
    expect(p.body).toBe(id);
    expect(presetOf(CAR_PRESETS[id]).body).toBe(id);
  });
  test('la jante retrouvée du montage est celle du préréglage', () => {
    for (const r of p.rimRadius) expect((r * 2) / 0.0254).toBeCloseTo(presetOf(CAR_PRESETS[id]).rimInch!, 6);
  });
  test('les pneus tiennent sous l\'aile et sur la jante, les essieux dans la voiture', () => {
    for (const a of [0, 1]) {
      expect(p.halfTrack[a] + p.tyreWidth[a] / 2).toBeLessThan(p.width / 2);
      expect(p.tyreRadius[a]).toBeGreaterThan(p.rimRadius[a] + 0.04);
      expect(p.axleX[a] + p.tyreRadius[a]).toBeLessThan(p.front);
      // Le pneu arrière d'une moto dépasse un peu de sa selle.
      expect(p.axleX[a] - p.tyreRadius[a]).toBeGreaterThan(p.rear - (isTwoWheeler(id) ? 0.02 : 0));
    }
    expect(p.axleX[0] - p.axleX[1]).toBeCloseTo(p.wheelbase, 6);
  });
});

test.runIf(near)('les trains sont ceux de chassis.cpp', () => {
  const cpp = source('core/src/chassis.cpp');
  const names: Record<string, string> = { MacPherson: 'macpherson', DoubleWishbone: 'doubleWishbone', TwistBeam: 'twistBeam', MultiLink: 'multiLink', RigidAxle: 'rigidAxle' };
  const choice = cpp.slice(cpp.indexOf('ChassisChoice chassisChoiceOf(Body body)'));
  const hpp = source('core/include/revforge/chassis.hpp');
  const standard = (w: string): string => names[new RegExp(`Suspension ${w}Suspension = Suspension::(\\w+)`).exec(hpp)![1]];
  // Une fourche et un bras oscillant n'y sont pas une valeur de `Suspension` : `motorcycleSpecOf` les décrit à part.
  for (const id of BODY_IDS.filter((b) => !isTwoWheeler(b))) {
    const name = id[0].toUpperCase() + id.slice(1);
    const at = choice.indexOf(`case Body::${name}:`);
    const block = choice.slice(at, choice.indexOf('break;', at));
    const of = (w: string): string => {
      const m = new RegExp(`${w}Suspension = Suspension::(\\w+)`).exec(block);
      return m ? names[m[1]] : standard(w);
    };
    expect([of('front'), of('rear')], id).toEqual([...SUSPENSIONS[id]]);
  }
});

test.runIf(near)('le préréglage vendu avec le paquet est celui du dépôt', () => {
  const here = readFileSync(fileURLToPath(new URL('../vendor/revforge/presets.json', import.meta.url)), 'utf8');
  for (const id of BODY_IDS) {
    const there = (JSON.parse(source('presets/presets.json')) as { id: string }[]).find((c) => c.id === CAR_PRESETS[id]);
    expect((JSON.parse(here) as { id: string }[]).find((c) => c.id === CAR_PRESETS[id])).toEqual(there);
  }
});
