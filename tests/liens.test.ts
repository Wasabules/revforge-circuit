// Le lien de partage du simulateur, monté dans le jeu. `liens.json` est écrit et relu par le simulateur lui-même : le lien de chaque préréglage, et soixante
// voitures réglées au hasard avec ce que le simulateur en relit.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { CAR_ENGINES, carSource, presetOf } from '../src/cars/library.ts';
import { CODES, carries, readLink, type Linked } from '../src/cars/link.ts';
import { BODY_IDS, type BodyId } from '../src/cars/physics.ts';
import { CONFIG_KEYS, DEFAULTS, carJson, cleaned, configOf, hasPulleys, ratiosOf, type CarConfig } from '../src/cars/tuning.ts';
import { library } from './jeu-outils.ts';
import links from './liens.json' with { type: 'json' };

type Site = Omit<CarConfig, 'tyre'> & { body: BodyId; tyre: string };
const site = links.defaults as unknown as Site, cars = links.cars as unknown as [string, Partial<Site>][];
const wear = (link: string): Linked => {
  const car = readLink(link);
  if (typeof car === 'string') throw new Error(`${car} : ${link}`);
  return car;
};
const CITY = links.stock.city_14;

test('le lien d’un préréglage rend ce préréglage, tel quel', () => {
  for (const [id, link] of Object.entries(links.stock)) {
    if (id === 'electric') expect(readLink(link)).toBe('electric');
    else expect(readLink(link), id).toEqual({ body: presetOf(id).body, engine: id, changes: {} });
  }
});

test('une voiture réglée arrive avec tous ses réglages', () => {
  expect(cars.length).toBeGreaterThan(50);
  const bodies = new Set<string>();
  for (const [link, own] of cars) {
    const { body, engine, changes } = wear(link), sent = { ...site, ...own }, { body: shell, startTemp, tyre, ...rest } = sent, got = configOf(presetOf(engine), changes);
    bodies.add(body);
    expect(body, link).toBe(shell);
    expect(CAR_ENGINES[body]).toContain(engine);
    // Ce que le lien ne dit pas : un moteur froid, le départ ordinaire du site, part chaud dans le jeu ; les pneus toutes saisons sont ceux de la carrosserie.
    // Une boîte sur mesure a autant de rapports qu'il y en a d'écrits.
    const gears = rest.boxFamily === 'custom' && !hasPulleys(rest) ? ratiosOf(rest).length : rest.boxGears;
    expect(got, link).toEqual({ ...rest, boxGears: gears, startTemp: startTemp === 'cold' ? 'warm' : startTemp, tyre: tyre === 'touring' ? 'body' : tyre });
    expect(cleaned(presetOf(engine), changes), link).toEqual(changes);
  }
  expect(bodies.size).toBeGreaterThan(6);
});

test('un lien se lit entier, par sa fin, ou seul, et un vieux lien aussi', () => {
  for (const text of [`https://wasabules.github.io/revforge/#m=${CITY}`, `http://127.0.0.1:4173/?lang=fr#m=${encodeURIComponent(CITY)}`, `#m=${CITY}`, CITY, `  ${CITY}\n`]) expect(wear(text).engine, text).toBe('city_14');
  // Ni voiture, ni boîte, ni réglages : la citadine du site. Un multiplicateur de régime à virgule ne décale rien.
  const old = wear('6.inline.2979.87.7200.sport.turbo.petrol.1.5.light.flutter');
  expect(old.body).toBe('city');
  expect(configOf(presetOf(old.engine), old.changes)).toMatchObject({ cylinders: 6, displacementCc: 2979, redlineRpm: 7200, exhaust: 'sport', aspiration: 'turbo', pops: 'light', turboRelease: 'flutter', massKg: 1100, rimInch: 15 });
  expect(carries(`#m=${CITY}`)).toBe(true);
  expect(carries('#')).toBe(false);
});

test('un lien abîmé se refuse, et ce qu’on n’y reconnaît pas s’ignore', () => {
  for (const text of ['', 'bonjour', 'https://example.org/', '#m=', '#m=%E0%A4%A', '4.inline', 'x.inline.1360.75.6200.stock.natural.petrol.0.off.dump_valve', CITY.replace('city.', 'bateau.')]) expect(readLink(text), text).toBe('unreadable');
  const odd = wear(`${CITY.replace('1100', '1e9').replace('.stock.', '.trompette.')}~synchro,99,matched,,helical,,,,single,~amb=999,inconnu=3,flat=oui,cr=,nos=-4,__proto__=1`);
  expect(odd).toEqual({ body: 'city', engine: 'city_14', changes: { massKg: 3000, boxGears: 8, ambientC: 50 } });
  let seed = 5;
  const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  // Un lien rogné, mélangé : jamais une erreur, et toujours une voiture qui existe.
  for (let k = 0; k < 400; k++) {
    const [link] = cars[Math.floor(random() * cars.length)], cut = Math.floor(random() * link.length), by = 1 + Math.floor(random() * 6);
    const car = readLink(link.slice(0, cut) + (random() < 0.5 ? '' : '~,=._9x'[Math.floor(random() * 7)]) + link.slice(cut + by));
    if (typeof car !== 'string') expect(cleaned(presetOf(car.engine), car.changes)).toEqual(car.changes);
  }
});

test('chaque voiture d’un lien se construit', async () => {
  const rf = await library();
  for (const [link] of cars) {
    const { engine, changes } = wear(link);
    expect(() => rf.createVehicle(carSource(engine, changes)).destroy(), link).not.toThrow();
  }
});

test('sans pneus à elle, une voiture réglée garde ceux de sa carrosserie', () => {
  expect(Object.hasOwn(carJson(presetOf('city_14'), { massKg: 1200 }), 'tyre')).toBe(false);
  expect(carJson(presetOf('city_14'), { tyre: 'touring' }).tyre).toBe('touring');
  expect(carJson(presetOf('bike_four'), { massKg: 300 }).tyre).toBe('sport');
  expect(Object.hasOwn(carJson(presetOf('bike_four'), { tyre: 'body' }), 'tyre')).toBe(false);
});

// Le dépôt du simulateur, à côté : ses codes ne changent jamais, mais il s'en ajoute.
const repo = process.env.REVFORGE ?? fileURLToPath(new URL('../../revforge', import.meta.url)), config = `${repo}/web/src/lib/config.ts`;
test.runIf(existsSync(config))('les codes du lien et les carrosseries sont ceux du simulateur', () => {
  const text = readFileSync(config, 'utf8'), fields = /export const TUNING_FIELDS[^\n]*\[\n([\s\S]*?)\n\];/.exec(text)![1];
  expect(Object.fromEntries([...fields.matchAll(/key: '(\w+)', code: '(\w+)'/g)].map((m) => [m[2], m[1]]))).toEqual(CODES);
  const bodies = /export const BODIES:[^\n]*= \[\n([\s\S]*?)\n\];/.exec(text)![1];
  expect([...bodies.matchAll(/value: '(\w+)'/g)].map((m) => m[1]).sort()).toEqual([...BODY_IDS].sort());
  expect(CONFIG_KEYS).toContain('dragArea');
  expect(Object.keys(DEFAULTS).filter((k) => !(k in site))).toEqual([]);
});
