import { expect, test } from 'vitest';
import { BODY_IDS } from '../src/cars/physics.ts';
import { GROUNDS } from '#revforge';
import { TEXTS, lapTime, signed } from '../src/game/ui/i18n.ts';

test('les deux langues du jeu ont les mêmes clés, et aucun texte vide', () => {
  expect(Object.keys(TEXTS.fr).sort()).toEqual(Object.keys(TEXTS.en).sort());
  for (const l of Object.values(TEXTS)) for (const [k, v] of Object.entries(l)) expect(v.length, k).toBeGreaterThan(0);
});

test('chaque carte, voiture et revêtement a son nom', () => {
  for (const m of ['circuit', 'col', 'aerodrome', 'essais', 'foret', 'ville', 'port', 'lac', 'corniche', 'carriere', 'secours']) expect(TEXTS.en).toHaveProperty([`map.${m}`]);
  for (const b of BODY_IDS) for (const p of ['car', 'engine']) expect(TEXTS.en).toHaveProperty([`${p}.${b}`]);
  for (const g of GROUNDS) expect(TEXTS.en).toHaveProperty([`ground.${g}`]);
});

test('les temps se lisent au millième', () => {
  expect(lapTime(83.4567)).toBe('1:23.457');
  expect(lapTime(5.2, 1)).toBe('0:05.2');
  expect(lapTime(0)).toBe('–');
  expect(signed(-0.25, 2)).toBe('−0.25');
});
