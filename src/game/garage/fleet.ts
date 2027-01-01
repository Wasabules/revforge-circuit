// Le parc : chaque véhicule du jeu est un préréglage de Revforge, avec son nom, sa famille, la voiture dont il s'inspire et sa fiche d'origine.
import presets from '#revforge/presets.json' with { type: 'json' };
import { CAR_ENGINES, presetOf } from '../../cars/library.ts';
import { BODY_IDS, ownStyle, type BodyId, type CarPhysics } from '../../cars/physics.ts';
import drawn from './drawn.json' with { type: 'json' };
import type { Figures } from './measure.ts';
import stock from './stock.json' with { type: 'json' };

/** Les familles, dans l'ordre de la galerie de Revforge. */
export const FAMILIES = ['everyday', 'hot', 'coupe', 'supercar', 'classic', 'two_wheels', 'race'] as const;
export type Family = (typeof FAMILIES)[number];

export interface Vehicle {
  /** L'identifiant de son préréglage. */
  id: string;
  body: BodyId;
  family: Family;
  /** La ou les voitures connues dont il s'inspire, s'il en cite. */
  like?: string;
  rimInch: number;
  /** Mesurée d'avance (`tests/parc.test.ts` la refait) : de quoi comparer sans rien calculer dans la page. */
  stock: Figures;
  /** La teinte qu'il porte tant qu'on n'en choisit pas une : deux véhicules de la même carrosserie ne se ressemblent pas. */
  paint: number;
}

interface Listed { id: string; name: string; category: Family; inspiredBy?: string; rimInch: number }
const LISTED = new Map((presets as unknown as Listed[]).map((p) => [p.id, p]));
/** Un rapport qu'on n'a pas passé ne se mesure pas : le JSON l'écrit `null`. */
export const STOCK: Readonly<Record<string, Figures>> = Object.fromEntries(Object.entries(stock as unknown as Record<string, Omit<Figures, 'overall'> & { overall: (number | null)[] }>)
  .map(([id, f]) => [id, { ...f, overall: f.overall.map((r) => r ?? NaN) }]));

/** Le montage d'origine d'un véhicule, lu d'avance (le même essai le refait) : construire la voiture pour le lire figerait la page. */
const DRAWN = drawn as unknown as Partial<Record<string, Omit<CarPhysics, 'preset'>>>;
export const drawnStock = (id: string): CarPhysics | undefined => DRAWN[id] && { ...DRAWN[id], preset: presetOf(id) };

export const VEHICLES: readonly Vehicle[] = BODY_IDS.flatMap((body) => CAR_ENGINES[body].map((id, k) => {
  const p = LISTED.get(id)!;
  return { id, body, family: p.category, like: p.inspiredBy, rimInch: p.rimInch, stock: STOCK[id], paint: ownStyle(id) === undefined ? k : 0 };
})).sort((a, b) => FAMILIES.indexOf(a.family) - FAMILIES.indexOf(b.family));

export function vehicleOf(id: string): Vehicle {
  const v = VEHICLES.find((x) => x.id === id);
  if (!v) throw new Error(`véhicule inconnu : ${id}`);
  return v;
}

/** Les noms français ; les anglais sont dans les préréglages. */
const FRENCH: Readonly<Record<string, string>> = {
  city_14: 'Citadine 1.4',
  four_cyl_sport: '4 cylindres sportif',
  three_cyl_turbo: '3 cylindres turbo',
  hot_hatch_turbo: 'Compacte 2.0 turbo',
  hot_hatch_na: 'Compacte 2.0 atmosphérique',
  five_cyl_turbo: '5 cylindres turbo',
  inline_six: '6 en ligne atmosphérique',
  iron_six_biturbo: '6 en ligne fonte biturbo',
  iron_six_warhorse: '6 en ligne fonte, 2 000 ch',
  v6_gt: 'V6 GT',
  flat_six: 'Flat-6 atmosphérique',
  boxer_four_turbo: 'Boxer 4 turbo',
  v8_cross_plane: 'V8 cross-plane',
  v10_open: 'V10 ligne libre',
  v12: 'V12 atmosphérique',
  diesel_four: 'Diesel 4 cylindres',
  retro_coupe: 'Coupé années 80, 2.5 six',
  v8_supercharged: 'V8 à compresseur',
  carb_twin_cam: 'Double arbre, un carburateur par cylindre',
  twin_rotor_13: 'Birotor 1.3',
  vr6_golf: 'VR6 2.8, Golf III',
  w12_continental: 'W12 biturbo GT',
  w16_hypercar: 'W16 quatre turbos',
  v16_cadillac: 'V16 7,4, Cadillac 1930',
  two_stroke_triple: 'Trois cylindres deux-temps 841',
  bike_four: 'Superbike 1000, quatre en ligne',
  bike_crossplane: 'Superbike 1000, manetons croisés',
  bike_supercharged: '1000 à compresseur',
  formula_v6: 'Formule 1 V6 turbo',
  formula_v10: 'Formule 1 V10',
  scooter_50: 'Scooter 50 deux temps',
  sedan_16v: 'Berline 2.0 16V des années 90',
  sedan_record: 'Berline de record, 500 km/h',
};
export const vehicleName = (id: string, lang: 'en' | 'fr'): string => (lang === 'fr' ? FRENCH[id] : undefined) ?? LISTED.get(id)?.name ?? id;
