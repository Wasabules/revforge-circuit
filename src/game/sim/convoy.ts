// Le mouvement des voitures du tunnel, le même pour l'image et pour le moteur qu'on entend. Une seule voie, et des allures de route : celle qui arrive
// roule plus vite que l'autre et la rejoint en levant le pied ; celle qui part accélère comme elle le peut. Distances face à la place de la voiture (m).

/** La voûte du tunnel (m) : la moitié de sa largeur et sa hauteur, pour ce qu'on en voit et pour ce que ses parois renvoient. */
export const VAULT = { half: 7.4, rise: 5.5 };

/** L'allure de croisière (m/s) : celle de la route à l'écran. */
export const CRUISE = 23;
/** D'où vient une voiture (m derrière) : du fond de la brume, où l'on ne voit que ses phares ; et en combien de temps elle prend sa place (s). */
export const FROM = 150, ARRIVAL = 7;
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

/** Un coup de gaz dure au moins cela (s), même d'une simple pression. */
export const TAP = 1.1;
/** Les gaz relâchés, elle revient à l'allure de la route au frein moteur : ce qu'elle perd (m/s²) quand elle a `v` de trop, sans à-coup à la fin. */
export const coasting = (v: number): number => -4.2 * Math.max(0, Math.min(1, v / 2.5));
