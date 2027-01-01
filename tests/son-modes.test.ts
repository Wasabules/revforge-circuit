// Les modes du son : ce qu'ils calculent, et le choix automatique sur un appareil qui peine, qui suffit, ou qui change d'avis.
import { expect, test } from 'vitest';
import { PLANS, Pace, TIERS, WEIGHT, otherDetail, weightOf, type Tier } from '../src/game/audio/quality.ts';
import { AWAY, NEAR, TAIL, boreOf, echoOf, reverberant, sends } from '../src/game/audio/echo.ts';

/** Un appareil où une voix entière coûte `unit` cœur, mesurée au départ ; ce qui dépasse `room` cœur ne s'entend pas à temps. */
function drive(pace: Pace, unit: number, cars: number, seconds: number, { room = 0.9, known = unit } = {}): Tier[] {
  const seen: Tier[] = [];
  if (known) pace.measured(known, cars);
  for (let s = 0; s < seconds; s++) seen.push(pace.tick(Math.max(0, 1 - room / (unit * weightOf(pace.tier, cars))), cars));
  return seen;
}
const climbs = (seen: Tier[]): number[] => seen.flatMap((t, i) => (i > 0 && TIERS.indexOf(t) > TIERS.indexOf(seen[i - 1]) ? [i] : []));

test('chaque mode coûte nettement moins que le précédent, et le complet est celui d’avant', () => {
  const [light, balanced, full] = TIERS.map((t) => weightOf(t, 4));
  expect(balanced).toBeLessThan(0.6 * full);
  expect(light).toBeLessThan(0.65 * balanced);
  expect(PLANS.full).toMatchObject({ own: 'full', others: 3, echo: { at: [NEAR, AWAY], seconds: TAIL } });
});

test('au complet, une voiture proche se calcule en entier, et n’hésite pas à la frontière', () => {
  const { full, balanced } = PLANS;
  expect(otherDetail(full, 10, 'distant')).toBe('full');
  expect(otherDetail(full, 45, 'distant')).toBe('distant');
  expect(otherDetail(full, 45, 'full')).toBe('full');
  expect(otherDetail(full, 60, 'full')).toBe('distant');
  expect(otherDetail(balanced, 1, 'distant')).toBe('distant');
});

test('un ordinateur reste au complet, un téléphone moyen à l’équilibré, un petit au léger, et aucun ne craque', () => {
  for (const [unit, tier] of [[0.1, 'full'], [0.16, 'balanced'], [0.33, 'light']] as const) {
    expect(new Set(drive(new Pace('balanced'), unit, 4, 600)), tier).toEqual(new Set([tier]));
  }
});

test('ce qu’une seule voiture permet à l’accueil ne vaut pas pour une course', () => {
  const pace = new Pace('full');
  expect(new Set(drive(pace, 0.16, 1, 20))).toEqual(new Set(['full']));
  expect(pace.begin(4)).toBe('balanced');
  expect(pace.begin(1)).toBe('full');
});

test('quand le son manque malgré la mesure, il descend en quelques secondes', () => {
  // Chaud, ou déjà occupé : l'appareil va quatre fois moins vite qu'à la mesure.
  const seen = drive(new Pace('full'), 0.4, 4, 60, { known: 0.1 });
  expect(seen.indexOf('balanced')).toBeLessThan(6);
  expect(seen.slice(0, 15)).toContain('light');
  // Une seconde de retard isolée, elle, ne change rien.
  const pace = new Pace('full');
  pace.measured(0.1, 4);
  expect(Array.from({ length: 40 }, (_, s) => pace.tick(s % 10 === 5 ? 0.05 : 0, 4)).every((t) => t === 'full')).toBe(true);
});

test('il remonte après un long calme, et un essai manqué ne se refait que bien plus tard', () => {
  const pace = new Pace('full');
  pace.measured(0.1, 4);
  for (let s = 0; s < 8; s++) pace.tick(0.1, 4);
  expect(pace.tier).not.toBe('full');
  const calm = drive(pace, 0.1, 4, 120, { known: 0 });
  expect(calm.at(-1)).toBe('full');
  expect(climbs(calm)[0]).toBeGreaterThan(15);

  const hard = drive(new Pace('full'), 0.33, 4, 4000, { known: 0.1 }), at = climbs(hard);
  expect(at.length).toBeGreaterThan(2);
  expect(at.length).toBeLessThan(9);
  expect(at.at(-1)! - at.at(-2)!).toBeGreaterThan(600);
});

test('une seule réponse plus courte garde le niveau de l’écho', () => {
  const bore = boreOf(5, 6), energy = (x: Float32Array): number => x.reduce((a, v) => a + v * v, 0);
  for (const tier of ['balanced', 'light'] as const) {
    const { at, seconds } = PLANS[tier].echo;
    expect(at).toHaveLength(1);
    const short = echoOf(bore, at[0], 24000, seconds), long = echoOf(bore, at[0], 24000, TAIL);
    expect(Math.abs(10 * Math.log10(energy(short[0]) / energy(long[0])))).toBeLessThan(0.3);
  }
  for (const d of [5, 30, 120]) {
    const [all, none] = sends(bore, d, true);
    expect(none).toBe(0);
    expect(all).toBeCloseTo(Math.hypot(...sends(bore, d)), 6);
    expect(all ** 2).toBeCloseTo(0.04 * reverberant(bore, d), 6);
  }
  expect(Object.values(WEIGHT).every((w) => w > 0 && w <= 1)).toBe(true);
});
