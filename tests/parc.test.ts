// Le parc du jeu : chaque véhicule a son nom, sa famille, son modèle d'inspiration, sa silhouette à sa taille, et la fiche que mesure le banc.
// Après un changement de la bibliothèque : FICHES=1 npx vitest run tests/parc.test.ts refait src/game/garage/stock.json et drawn.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { BODY_IDS, CAR_ENGINES, readPhysics } from '../src/cars/index.ts';
import { carSource } from '../src/cars/library.ts';
import { FAMILIES, VEHICLES, drawnStock, vehicleName } from '../src/game/garage/fleet.ts';
import { measure, type Figures } from '../src/game/garage/measure.ts';
import { glyph } from '../src/game/ui/glyph.ts';
import { SHAPES } from '../src/game/ui/shapes.ts';
import { library } from './jeu-outils.ts';

const FILE = new URL('../src/game/garage/stock.json', import.meta.url);
const DRAWN = new URL('../src/game/garage/drawn.json', import.meta.url);
const ENGINES = BODY_IDS.flatMap((b) => CAR_ENGINES[b]);
/** De quoi lire, sans la poussière des décimales. */
const short = (f: Figures): Figures => JSON.parse(JSON.stringify(f, (_, v: unknown) => (typeof v === 'number' ? Number(v.toPrecision(5)) : v))) as Figures;

test('la fiche d’origine de chaque véhicule est celle que mesure le banc', async () => {
  const rf = await library(), terrain = rf.createFlatTerrain();
  const now = Object.fromEntries(ENGINES.map((id) => [id, short(measure(rf, carSource(id), terrain))]));
  if (process.env.FICHES) writeFileSync(FILE, `{\n${Object.entries(now).map(([id, f]) => `  ${JSON.stringify(id)}: ${JSON.stringify(f)}`).join(',\n')}\n}\n`);
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(now);
}, 60_000);

test('le montage d’origine de chaque véhicule, lu d’avance, est celui de la bibliothèque', async () => {
  const rf = await library();
  const now = Object.fromEntries(VEHICLES.map(({ id, body }) => {
    const { physics: { preset, ...drawn }, vehicle } = readPhysics(rf, body, id);
    vehicle.destroy();
    expect(preset).toEqual(drawnStock(id)?.preset ?? preset);
    return [id, drawn];
  }));
  if (process.env.FICHES) writeFileSync(DRAWN, `{\n${Object.entries(now).map(([id, p]) => `  ${JSON.stringify(id)}: ${JSON.stringify(p)}`).join(',\n')}\n}\n`);
  expect(JSON.parse(readFileSync(DRAWN, 'utf8'))).toEqual(now);
}, 60_000);

test('chaque véhicule est dans une famille, nommé dans les deux langues, et ce dont il s’inspire tient dans une phrase', () => {
  expect(VEHICLES.map((v) => v.id).sort()).toEqual([...ENGINES].sort());
  for (const v of VEHICLES) {
    expect(FAMILIES, v.id).toContain(v.family);
    // Un véhicule peut ne citer personne : sa fiche n'a alors pas cette ligne.
    if (v.like !== undefined) expect(v.like.length, v.id).toBeGreaterThan(3);
    for (const lang of ['en', 'fr'] as const) expect(vehicleName(v.id, lang), v.id).not.toBe(v.id);
  }
  for (const lang of ['en', 'fr'] as const) expect(new Set(VEHICLES.map((v) => vehicleName(v.id, lang))).size).toBe(VEHICLES.length);
});

test('une silhouette a la longueur et l’empattement de sa voiture, et se dessine sans trou de calcul', async () => {
  const rf = await library();
  for (const body of BODY_IDS) {
    const { physics, vehicle } = readPhysics(rf, body);
    vehicle.destroy();
    expect(Math.abs(SHAPES[body].wheelbase - (physics.axleX[0] - physics.axleX[1])), body).toBeLessThan(0.03);
    expect(Math.abs(SHAPES[body].length / physics.length - 1), body).toBeLessThan(0.06);
    expect(glyph(body, 17)).not.toMatch(/NaN|undefined/);
  }
});
