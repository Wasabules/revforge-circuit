// La fiche d'une voiture, mesurée : la bibliothèque ne donne ni puissance ni couple, alors on lance la voiture du jeu à fond sur du plat et on lit ses
// jauges. Le châssis de référence de la brique véhicule tient la caisse. Sans DOM ; une centaine de millisecondes par voiture.
import type { CarState, Revforge, Terrain, VehicleOptions } from '#revforge';
import { DEFAULT_SETTINGS } from '../sim/settings.ts';

export interface Figures {
  massKg: number;
  gears: number;
  /** Le moteur ne tient pas son ralenti : trop froid pour son huile, le plus souvent. */
  dead: boolean;
  /** Les plus hauts atteints pied au plancher, et à quel régime. */
  powerKw: number;
  powerRpm: number;
  torqueNm: number;
  torqueRpm: number;
  /** De 0 à 100 km/h (s) ; nul si elle n'y arrive pas dans la minute. */
  hundredS: number | null;
  /** La démultiplication totale de chaque rapport passé, mesurée embrayage fermé. */
  overall: number[];
}

const DT = 0.004;
/** L'état se lit toutes les vingt millisecondes. */
const EVERY = 5;
/** Au ralenti d'abord, frein tenu (s) ; puis à fond, au moins ce temps, et un peu après 100 km/h ; jamais plus d'une minute. */
const IDLE = 1.2, LEAST = 11, MOST = 60;

const median = (a: number[]): number => a.sort((x, y) => x - y)[a.length >> 1];

export function measure(library: Revforge, options: VehicleOptions, terrain: Terrain): Figures {
  const v = library.createVehicle(options);
  try {
    v.aids = { ...DEFAULT_SETTINGS.aids };
    const out: Figures = { massKg: v.mount.massKg, gears: v.mount.gears, dead: false, powerKw: 0, powerRpm: 0, torqueNm: 0, torqueRpm: 0, hundredS: null, overall: [] };
    const still = { steeringWheelRad: 0, throttle: 0, brake: 1 }, flat = { steeringWheelRad: 0, throttle: 1, brake: 0 };
    for (let t = 0; t < IDLE; t += DT) v.stepAlone(DT, still, terrain);
    if (!v.carState().running) return { ...out, dead: true };
    const ratios: number[][] = [];
    let last: CarState | null = null;
    for (let k = 1; k * DT < MOST; k++) {
      v.stepAlone(DT, flat, terrain);
      if (k % EVERY) continue;
      const s = v.carState(), t = k * DT;
      if (last && last.gear === s.gear) {
        // Deux lectures d'affilée : une pointe d'un instant, au passage d'un rapport, ne compte pas.
        const kw = Math.min(s.powerKw, last.powerKw), nm = Math.min(s.torqueNm, last.torqueNm);
        if (kw > out.powerKw) Object.assign(out, { powerKw: kw, powerRpm: s.rpm });
        if (nm > out.torqueNm) Object.assign(out, { torqueNm: nm, torqueRpm: s.rpm });
        if (s.gear > 0 && s.wheelRpm > 60 && s.clutchSlipKw < 0.05) (ratios[s.gear - 1] ??= []).push(s.rpm / s.wheelRpm);
      }
      last = s;
      if (out.hundredS === null && s.speedMs >= 100 / 3.6) out.hundredS = t;
      if (!s.running) break;
      if (out.hundredS !== null && t > Math.max(LEAST, 1.4 * out.hundredS + 2)) break;
    }
    out.overall = Array.from(ratios, (r) => (r && r.length > 3 ? median(r) : NaN));
    return out;
  } finally {
    v.destroy();
  }
}

/** Le rapport de pont, tiré de ce qu'on a mesuré et des rapports de la boîte. */
export function finalDriveOf(f: Pick<Figures, 'overall'>, ratios: readonly number[]): number | undefined {
  const shares = f.overall.map((o, k) => o / ratios[k]).filter(Number.isFinite);
  return shares.length ? median(shares) : undefined;
}
