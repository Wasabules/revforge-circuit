// Ce que les parois d'un tunnel renvoient, calculé depuis ses dimensions : la voiture s'y voit dans chaque paroi comme dans un miroir, puis dans les
// miroirs de ces miroirs. Chaque image est une voiture de plus, plus loin, affaiblie par ses rebonds et par l'air ; leur somme est la réponse du tunnel,
// que le navigateur applique au moteur (`ConvolverNode`). Ni le trajet direct ni le rebond sur la chaussée n'y sont : la bibliothèque les fait déjà.
//
// Le niveau en découle aussi : dans un tunnel, le son renvoyé faiblit bien moins vite avec la distance que le son direct. C'est ce qui porte loin.

/** Une section de tunnel, ramenée au rectangle de même aire et de même tour (m). */
export interface Bore {
  width: number;
  height: number;
}
/** La voûte de largeur 2·`half` et de hauteur `rise` : une demi-ellipse, son aire et son tour (Ramanujan), et le rectangle qui a les deux. */
export function boreOf(half: number, rise: number): Bore {
  const h = ((half - rise) / (half + rise)) ** 2, arc = (Math.PI / 2) * (half + rise) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  const area = (Math.PI / 2) * half * rise, sum = (arc + 2 * half) / 2;
  const width = (sum + Math.sqrt(Math.max(0, sum * sum - 4 * area))) / 2;
  return { width, height: area / width };
}

const SOUND = 343;
/** Quatre bandes : leurs frontières (Hz), ce qu'y prend un rebond (béton brut, joints, gaines et luminaires), ce qu'y prend l'air (dB/km, ISO 9613-1, 20 °C
 *  et 70 % d'humidité), et l'ombre de la tête entre les deux oreilles (part de l'amplitude). */
const EDGES = [450, 1700, 5200];
const WALL = [0.05, 0.06, 0.08, 0.13];
const AIR = [1.1, 5, 15, 77];
const SHADE = [0.15, 0.35, 0.55, 0.7];
/** Plus bas (Hz), l'écho se tait. */
const LOWEST = 35;
/** La demi-largeur d'une tête, en temps (s). */
const EAR = 0.00032;
/** La part des rebonds que les arceaux brassent : elle suit le chemin parcouru, et non la seule direction de départ. Sans elle, deux parois face à face se
 *  renverraient le son sans fin, et un tunnel lisse porterait à l'infini. */
const MIXED = 0.5;

/** Les rebonds par mètre parcouru, en moyenne sur les directions. */
const perMetre = (b: Bore): number => (2 / Math.PI) * (1 / b.width + 1 / b.height);

/** L'énergie que renvoie le tunnel à `x` mètres de la voiture, face à ce qu'elle donne en champ libre à un mètre (bande de 450 à 1 700 Hz). */
export function reverberant(b: Bore, x: number): number {
  const wall = -Math.log(1 - WALL[1]) * perMetre(b), air = (AIR[1] / 1000) * Math.log(10) / 10;
  // Les images couvrent la section d'un réseau régulier : une par aire du tunnel. On somme des couronnes, de plus en plus larges.
  let sum = 0, from = Math.min(b.width, b.height) / 2;
  while (from < 2500) {
    const to = from * 1.05, rho = (from + to) / 2, r = Math.hypot(x, rho);
    sum += ((Math.PI * (to * to - from * from)) / (b.width * b.height) / (r * r)) * Math.exp(-wall * ((1 - MIXED) * rho + MIXED * r) - air * r);
    from = to;
  }
  return sum;
}

/** Un tirage reproductible, le même à chaque visite. */
function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Un passe-bas de Butterworth, ou un passe-haut, en place. */
export function lowpass(x: Float32Array, hz: number, rate: number, high = false): void {
  const w = Math.tan((Math.PI * hz) / rate), k = 1 / (1 + Math.SQRT2 * w + w * w), b = (high ? 1 : w * w) * k, twice = high ? -2 : 2, a1 = 2 * (w * w - 1) * k, a2 = (1 - Math.SQRT2 * w + w * w) * k;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b * (v + twice * x1 + x2) - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y;
  }
}

/**
 * La réponse du tunnel aux deux oreilles, `x` mètres devant la voiture, à partir de l'arrivée du son direct ; son énergie est ramenée à 1 dans la bande
 * médiane (`reverberant` donne la vraie).
 */
export function echoOf(b: Bore, x: number, rate: number, seconds: number): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const n = Math.round(seconds * rate), bands = WALL.map(() => [new Float32Array(n), new Float32Array(n)]), random = dice(20270101);
  const mean = perMetre(b), loss = WALL.map((a) => -Math.log(1 - a) / 2), air = AIR.map((a) => ((a / 1000) * Math.log(10)) / 20);
  // La voiture et l'oreille, chacune un peu de côté : au milieu, les deux parois répondraient ensemble.
  const sy = b.width * 0.47, sz = 0.5, ly = b.width * 0.72, lz = 1.3;
  const reach = seconds * SOUND + x, edge = Math.sqrt(reach * reach - x * x);
  const across = Math.ceil(edge / b.width) + 1, upward = Math.ceil(edge / b.height) + 1, gain = 1 / Math.sqrt(reverberant(b, x));
  for (let i = -across; i <= across; i++) {
    const dy = i * b.width + (i & 1 ? b.width - sy : sy) - ly;
    for (let j = -upward; j <= upward; j++) {
      if (i === 0 && (j === 0 || j === -1)) continue;
      const dz = j * b.height + (j & 1 ? b.height - sz : sz) - lz, rho = Math.hypot(dy, dz), bounces = Math.abs(i) + Math.abs(j);
      // Les parois ne sont pas des miroirs : chaque rebond décale un peu le suivant, et la réponse devient un souffle au lieu d'une crécelle.
      const r = Math.hypot(x, rho) + (random() - 0.5) * Math.min(3, 0.3 * (bounces - 1)), at = ((r - x) / SOUND) * rate;
      if (at < 0 || at > n - 64) continue;
      const hits = (1 - MIXED) * bounces + MIXED * mean * r, side = dy / r;
      for (let ear = 0; ear < 2; ear++) {
        const s = ear ? side : -side, t = at - s * EAR * rate, k = Math.max(0, Math.floor(t)), f = t < 0 ? 0 : t - k;
        for (let q = 0; q < WALL.length; q++) {
          const a = (gain / r) * Math.exp(-loss[q] * hits - air[q] * r) * (1 + SHADE[q] * s), to = bands[q][ear];
          to[k] += a * (1 - f);
          to[k + 1] += a * f;
        }
      }
    }
  }
  const ears = [0, 1].map((ear) => {
    // Chaque bande prend la réponse calculée pour elle : des passe-bas emboîtés, dont la somme rend le signal entier.
    const out = bands[WALL.length - 1][ear].slice();
    EDGES.forEach((hz, q) => {
      const d = bands[q][ear].map((v, i) => v - bands[q + 1][ear][i]);
      lowpass(d, hz, rate);
      for (let i = 0; i < n; i++) out[i] += d[i];
    });
    // Dans l'infrason, tous ces échos s'ajoutent au lieu de se brouiller : une poussée qu'aucune enceinte ne rend, et qui mangerait le niveau.
    for (let k = 0; k < 2; k++) lowpass(out, LOWEST, rate, true);
    // La fin s'éteint : rien ne s'entend s'arrêter.
    const tail = Math.round(n * 0.25);
    for (let i = 0; i < tail; i++) out[n - 1 - i] *= Math.sin((Math.PI / 2) * (i / tail)) ** 2;
    return out;
  });
  return [ears[0], ears[1]];
}

/** Les deux distances dont on calcule la réponse (m) : entre elles, on passe de l'une à l'autre. Et celle qui les remplace, quand on n'en calcule qu'une. */
export const NEAR = 8, AWAY = 90, BETWEEN = 27;
/** La durée gardée (s). */
export const TAIL = 3.4;
/** Ce qu'on calcule d'un tunnel : une ou deux distances, et la durée gardée. Chacune coûte ce que dure sa réponse. */
export interface EchoPlan {
  at: readonly number[];
  seconds: number;
}
/** La part du son renvoyé qu'on garde : tout entier, il couvrirait le moteur et ses détonations, comme dans un vrai tunnel où l'on ne s'entend plus. */
const SHARE = 0.2;

/** Combien envoyer à chacune des deux réponses de ce que la voiture rayonne tout autour d'elle (à 1 m) : son niveau ne dépend que du tunnel. `single` :
 *  une seule réponse, qui prend tout. */
export function sends(b: Bore, distance: number, single = false): [number, number] {
  const d = Math.max(distance, 2), w = Math.max(0, Math.min(1, Math.log(d / NEAR) / Math.log(AWAY / NEAR)));
  const level = SHARE * Math.sqrt(reverberant(b, d));
  if (single) return [level, 0];
  return [level * Math.sqrt(1 - w), level * Math.sqrt(w)];
}
