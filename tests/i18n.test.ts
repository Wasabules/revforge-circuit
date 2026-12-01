import { expect, test } from 'vitest';
import { TEXTS } from '../src/showroom/i18n.ts';

test('les deux langues ont les mêmes clés, et aucun texte vide', () => {
  expect(Object.keys(TEXTS.en).sort()).toEqual(Object.keys(TEXTS.fr).sort());
  for (const l of Object.values(TEXTS)) for (const [k, v] of Object.entries(l)) expect(v.length, k).toBeGreaterThan(0);
});
