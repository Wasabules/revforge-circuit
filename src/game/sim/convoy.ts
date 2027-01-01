// Le mouvement des voitures du tunnel, le même pour l'image et pour le moteur qu'on entend. Une seule voie, et des allures de route : celle qui arrive
// roule plus vite que l'autre et la rejoint en levant le pied ; celle qui part accélère comme elle le peut. Distances face à la place de la voiture (m).

import { BEAT } from '../audio/score.ts';

/** La voûte du tunnel (m) : la moitié de sa largeur et sa hauteur, pour ce qu'on en voit et pour ce que ses parois renvoient. */
export const VAULT = { half: 7.4, rise: 5.5 };

/** Un arceau de lumière tous les neuf mètres : à l'allure de croisière, moins de trois passages par seconde (au-delà, un clignotement peut gêner). */
export const ARCH = 9;
/** L'allure de croisière (m/s) : celle de la route à l'écran, un arceau par temps de la musique (172 à la minute, d'où 93 km/h). */
export const CRUISE = ARCH / BEAT;
/** D'où vient une voiture (m derrière) : du fond de la brume, où l'on ne voit que ses phares ; et en combien de temps elle prend sa place (s). */
export const FROM = 150, ARRIVAL = 7;
/** Encore plus loin que cela (m), une voiture n'est que deux lueurs : elle ne traverse pas l'image pour s'en aller, la suivante prend sa place. */
export const FAR = -95;
/** L'écart que garde celle qui en suit une autre (m, d'un milieu à l'autre). */
export const GAP = 13;
/** L'allongement de la fin : la distance fond en (temps qui reste)^2,5, et le freinage s'efface avant l'arrêt au lieu de cesser d'un coup. */
const EASE = 2.5;

/** De plus loin, plus de temps : les derniers mètres sont les mêmes. */
export const arrivalTime = (from = FROM): number => ARRIVAL * (from / FROM) ** (1 / EASE);

/** Où en est celle qui arrive, `age` secondes après être entrée `from` mètres derrière, et de combien elle roule plus vite que la route (m/s). */
export function arrivalAt(age: number, from = FROM): { x: number; v: number } {
  const time = arrivalTime(from), left = Math.max(0, 1 - age / time);
  return { x: -from * left ** EASE, v: ((EASE * from) / time) * left ** (EASE - 1) };
}

/** L'accélération d'un départ (m/s²) : franche ou molle selon la voiture, d'après son 0 à 100 (s). */
export const pullOf = (hundredS: number | null | undefined): number => (hundredS ? Math.max(4.5, Math.min(8.5, 38 / hundredS)) : 4.5);

/** Ce qu'elle gagne encore, `age` secondes après être partie, quand elle a déjà `v` (m/s) de plus que la route : le couple monte en une fraction de
 *  seconde, puis l'air la retient de plus en plus. */
export function departure(age: number, v: number, pull: number): number {
  const k = Math.min(age / 0.45, 1);
  return k * k * (3 - 2 * k) * pull * Math.max(0, 1 - (v / 48) ** 2);
}

/** Ce que la caméra a pris avec la voiture qu'elle suit, pendant un coup de gaz : depuis quand il agit (s ; négatif, plus), leur vitesse en plus de la route
 *  (m/s), et l'avance de la voiture sur la caméra (m), avec sa vitesse. */
export interface Rush { age: number; v: number; lead: number; leadV: number }

/**
 * Elle quitte sa place. Tant qu'on la suivait, son élan était celui de la caméra : il devient le sien, et elle continue de pousser là où elle en était,
 * pendant que la caméra revient seule à l'allure de la route. Sans cela elle repartait de l'allure, reculait, et celle qui arrive la traversait.
 */
export function partWays(car: { age: number; x: number; v: number }, rush: Rush): void {
  car.age = Math.max(0, rush.age);
  car.x += rush.lead;
  car.v += rush.v + rush.leadV;
  rush.age = -1;
  rush.lead = rush.leadV = 0;
}

/** Une voiture sur la voie : où elle en est (m), et de combien elle roule plus vite que la route (m/s). */
export interface OnRoad { x: number; v: number }

/** La voie est libre pour repartir : celle de devant est assez loin, et va au moins aussi vite. Sinon on finit d'arriver, comme prévu. */
export const clear = (car: OnRoad, ahead: OnRoad): boolean => ahead.x - car.x >= GAP && car.v <= ahead.v;

/** Repartie derrière une plus lente, elle la suit au lieu de la rattraper : au plus cette accélération (m/s²). */
export const behind = (car: OnRoad, ahead: OnRoad): number => 1.5 * (ahead.v - car.v) + 0.5 * (ahead.x - car.x - GAP);

/** Un coup de gaz dure au moins cela (s), même d'une simple pression. */
export const TAP = 1.1;
/** Les gaz relâchés, elle revient à l'allure de la route au frein moteur : ce qu'elle perd (m/s²) quand elle a `v` de trop, sans à-coup à la fin. */
export const coasting = (v: number): number => -4.2 * Math.max(0, Math.min(1, v / 2.5));
