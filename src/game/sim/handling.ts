// La conduite du jeu : ce qui s'ajoute à la physique de Revforge pour qu'on s'amuse. Trois styles. « Simulation » n'ajoute rien : c'est la voiture
// telle que Revforge la calcule. « Sport » et « Arcade » donnent plus d'adhérence, un appui qui plaque la voiture à mesure qu'elle va vite, une
// touche plus vive, et une pédale qui laisse toujours aux pneus de quoi tourner. Ici aussi, les pneus du jeu : ceux de Revforge, et ceux de la terre,
// de la neige et de la glace. Rien que des nombres : ni DOM, ni three.js.
import type { GroundName, TyreName } from '#revforge';
import type { MapId } from '../../maps/types.ts';
import { clamp } from '../physics/linear.ts';

export const HANDLINGS = ['arcade', 'sport', 'real'] as const;
export type Handling = (typeof HANDLINGS)[number];

export interface HandlingSpec {
  /** Ce que l'adhérence de chaque sol est multipliée, route puis hors de la route (terre, herbe, neige). */
  road: number;
  loose: number;
  /**
   * Ce que la vitesse ajoute, à 200 km/h, avec le carré de la vitesse et au plus le double : l'appui sur la caisse (part du poids), et l'adhérence
   * (part de la sienne). L'appui seul écraserait les suspensions d'une voiture de route sur leurs butées bien avant de la tenir.
   */
  downforce: number;
  fast: number;
  /** Le temps (s) qu'une touche met à demander tout ce que tiennent les pneus, à basse et à grande vitesse (`FAST`) ; 0, celui de Revforge. */
  keyS: number;
  keyFastS: number;
  /** La part de l'adhérence qu'un virage demandé à fond garde pour lui, au freinage et à l'accélération ; 0, les pédales passent telles quelles. */
  keep: number;
  /** La part du roulis que le jeu reprend à la voiture : elle reste à plat, ses quatre pneus travaillent, et une voiture haute ne se couche pas. */
  level: number;
  /** Le rappel en lacet, contrôle de stabilité en marche : l'accélération (rad/s²) par radian de dérive au-delà de `DRIFT`. */
  catchYaw: number;
  /** La glisse voulue (slide.ts) : l'angle que l'arrière tient à fond (rad), ce qu'il garde d'adhérence, et la raideur (1/s²) qui le tient. 0 : aucune. */
  slide: { angle: number; rear: number; hold: number };
}

export const HANDLING: Readonly<Record<Handling, HandlingSpec>> = {
  arcade: { road: 1.6, loose: 1.75, downforce: 0.18, fast: 0.25, keyS: 0.16, keyFastS: 0.3, keep: 0.9, level: 0.6, catchYaw: 34, slide: { angle: 0.62, rear: 0.72, hold: 16 } },
  sport: { road: 1.3, loose: 1.45, downforce: 0.14, fast: 0.15, keyS: 0.2, keyFastS: 0.4, keep: 0.85, level: 0.35, catchYaw: 20, slide: { angle: 0.5, rear: 0.8, hold: 12 } },
  real: { road: 1, loose: 1, downforce: 0, fast: 0, keyS: 0, keyFastS: 0, keep: 0, level: 0, catchYaw: 0, slide: { angle: 0, rear: 1, hold: 0 } },
};
/** Le glissement de l'arrière (rad) au-delà duquel il part : 7°. Un virage à la limite en fait 3 à 5. */
export const DRIFT = 0.122;
/** La vitesse (m/s) où une touche met `keyFastS`. */
const FAST = 70;
/** Au pas, le volant tourne de butée en butée : une touche y met plus longtemps (s), jusqu'à `SLOW` (m/s). */
const SLOW_S = 0.3;
const SLOW = 14;
/** La vitesse de référence de l'appui (m/s) : 200 km/h. */
const FULL_AT = 200 / 3.6;

// ── Les pneus ──
export const GAME_TYRES = ['auto', 'body', 'touring', 'summer', 'sport', 'semislick', 'drag', 'rally', 'winter', 'studded'] as const;
export type GameTyre = (typeof GAME_TYRES)[number];
export type RealTyre = Exclude<GameTyre, 'auto'>;

interface TyreSpec {
  /** Le pneu de Revforge dessous : son niveau sur l'enrobé sec. */
  base: TyreName;
  /**
   * Ce que ce pneu ajoute ou perd face à lui, selon le sol. La neige et la glace se rapportent à l'adhérence de la carte, celle d'un pneu d'hiver à
   * petits clous (src/maps/lac/map.ts). Les pneus de route : supposé, d'après leur gomme et leurs sculptures. Le pneu d'hiver, le clouté : Svendenius
   * (Lund, 2007 : neige 0,40 et 0,51 ; glace 0,09 et 0,16) ; ici un clouté de rallye, aux clous plus longs (supposé). Le pneu terre : supposé.
   */
  road: number;
  loose: number;
  grass: number;
  snow: number;
  ice: number;
}
export const TYRES: Readonly<Record<RealTyre, TyreSpec>> = {
  body: { base: 'body', road: 1, loose: 0.95, grass: 0.95, snow: 0.55, ice: 0.6 },
  touring: { base: 'touring', road: 1, loose: 1, grass: 1, snow: 0.62, ice: 0.65 },
  summer: { base: 'summer', road: 1, loose: 0.88, grass: 0.88, snow: 0.45, ice: 0.5 },
  sport: { base: 'sport', road: 1, loose: 0.82, grass: 0.8, snow: 0.38, ice: 0.45 },
  semislick: { base: 'semislick', road: 1, loose: 0.7, grass: 0.62, snow: 0.3, ice: 0.38 },
  drag: { base: 'drag', road: 1, loose: 0.65, grass: 0.55, snow: 0.28, ice: 0.35 },
  rally: { base: 'touring', road: 1.02, loose: 1.3, grass: 1.45, snow: 1, ice: 0.75 },
  winter: { base: 'touring', road: 0.94, loose: 1.08, grass: 1.12, snow: 1.1, ice: 1.1 },
  studded: { base: 'touring', road: 0.88, loose: 1.15, grass: 1.25, snow: 1.55, ice: 3 },
};
/** Les pneus que « automatique » monte : ceux du terrain ; ailleurs, ceux de la voiture. */
const MAP_TYRES: Partial<Record<MapId, RealTyre>> = { lac: 'studded', foret: 'rally', carriere: 'rally' };
export const tyreFor = (tyre: GameTyre, map: MapId | 'secours'): RealTyre => (tyre === 'auto' ? MAP_TYRES[map as MapId] ?? 'body' : tyre);
export const baseTyre = (tyre: RealTyre): TyreName => TYRES[tyre].base;

const LOOSE: ReadonlySet<GroundName> = new Set<GroundName>(['gravel', 'gravelTrap']);

/** L'adhérence qu'ajoutent ces pneus et ce style sur ce sol ; `snow` et `ice`, la part de neige et de glace sous la roue (0 à 1). */
export function gripFactor(tyre: RealTyre, handling: Handling, surface: GroundName, snow = 0, ice = 0): number {
  const t = TYRES[tyre], h = HANDLING[handling];
  if (snow > 0) return h.loose * (t.snow + (t.ice - t.snow) * ice);
  if (surface === 'grass') return h.loose * t.grass;
  if (LOOSE.has(surface)) return h.loose * t.loose;
  return h.road * t.road;
}

/** Ce que la vitesse (m/s) fait gagner : de 0 à l'arrêt à 1 à 200 km/h, et 2 au plus. */
export const speedShare = (speed: number): number => Math.min((speed / FULL_AT) ** 2, 2);

/** Une touche qui devient un stick : de rien à fond en `keyS` à basse vitesse, moins vite à grande vitesse ; lâchée ou inversée, elle repart de zéro. */
export function keyStick(stick: number, key: number, speed: number, handling: Handling, dt: number): number {
  const h = HANDLING[handling];
  if (key === 0) return 0;
  const from = stick * key < 0 ? 0 : stick;
  const v = Math.abs(speed), time = h.keyS + (h.keyFastS - h.keyS) * clamp(v / FAST, 0, 1) + SLOW_S * clamp(1 - v / SLOW, 0, 1);
  return clamp(from + (key * dt) / Math.max(time, 1e-3), -1, 1);
}

/** Ce que lit le partage de l'adhérence sur une roue (une part de VehicleOutput). */
export interface SharedWheel {
  contact: boolean;
  tyreForceX: number;
  peakForceX: number;
  brakeNm: number;
  brakePressure: number;
}

/**
 * Tourner et freiner à la fois : les pneus n'ont qu'une adhérence, et un frein de clavier la prend toute. Le pied laisse au virage la part qu'il
 * demande, comme un pilote qui relâche le frein en braquant. `turn` : la part de la limite que demande la direction (0 à 1). Rend la plus forte
 * pression (0 à 1) qui la lui laisse.
 */
export function brakeLimit(handling: Handling, turn: number, wheels: readonly SharedWheel[], radius: number): number {
  const keep = HANDLING[handling].keep * clamp(turn, 0, 1);
  if (keep <= 0.05) return 1;
  let holds = 0, gives = 0;
  for (let i = 0; i < 2; i++) {
    const w = wheels[i];
    if (!w.contact || w.brakePressure < 0.02) continue;
    holds += w.peakForceX * radius;
    gives += w.brakeNm / w.brakePressure;
  }
  // Le frein n'a encore rien donné : la moitié de la pédale dit déjà combien il donne.
  if (gives <= 0) return 0.5;
  return clamp((Math.sqrt(1 - keep * keep) * holds) / gives, 0.05, 1);
}

/** La part de l'adhérence en long que les roues qui tirent peuvent prendre dans ce virage. */
export function driveShare(handling: Handling, turn: number): number {
  const keep = HANDLING[handling].keep * clamp(turn, 0, 1);
  return keep <= 0.05 ? Infinity : Math.max(Math.sqrt(1 - keep * keep), 0.3);
}
