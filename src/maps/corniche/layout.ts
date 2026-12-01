// Le tracé de la Corniche, morceau par morceau : d'ouest en est, la mer à droite. La nouvelle route (9 km), et l'ancienne, qui contourne le cap
// qu'un tunnel traverse. Les hauteurs sont données par des sommets de profil, raccordés par des paraboles.
import { Turtle, align, cornersToPieces, type Alignment, type Corner } from '../kit/align.ts';

/** La nouvelle route. Les noms disent où l'on est ; les caps : 0 vers l'est, positifs vers la terre. */
export function mainTurtle(): Turtle {
  // La côte fait une grande baie : on y entre vers le nord-est, on en fait le fond, on en sort vers le sud-est.
  const t = new Turtle(48);
  // La pinède : de grandes courbes rapides.
  t.line(210, 0, 'Départ').to(72, 240, 0, { name: 'Pin', ease: 70 }).line(50).to(36, 210, 0, { name: 'Agaves', ease: 70 }).line(40).to(66, 290, 0, { name: 'Cabanon', ease: 80 }).line(70);
  // La calanque des Genêts : un gauche, deux droits autour du pont, un gauche.
  t.to(118, 76, 0, { name: 'Genêts 1', ease: 34 }).line(40).to(68, 44, 0, { name: 'Genêts 2', ease: 18 }).line(44, 0, 'Pont').to(-4, 42, 0, { name: 'Genêts 3', ease: 18 }).line(54).to(58, 92, 0, { name: 'Genêts 4', ease: 40 });
  // La première accélération.
  t.line(300, 0, 'Balcon').to(47, 900, 0, { name: 'Balcon 1', ease: 60 }).line(260).to(58, 900, 0, { name: 'Balcon 2', ease: 60 }).line(130);
  // La galerie à arcades, autour du cap Fauve.
  t.to(34, 260, 0, { name: 'Fauve 1', ease: 60 }).line(30).to(88, 265, 0, { name: 'Galerie', ease: 70 }).line(130, 0, 'Belvédère');
  // Le col de la Faille : un gauche qui monte, la cassure, la descente en lacets larges, la compression.
  t.to(116, 120, 0, { name: 'Faille 1', ease: 46 }).line(110, 0, 'Faille').to(60, 105, 0, { name: 'Faille 2', ease: 46 }).line(60).to(102, 100, 0, { name: 'Descente 1', ease: 44 }).line(44).to(36, 95, 0, { name: 'Descente 2', ease: 44 }).line(50).to(76, 130, 0, { name: 'Descente 3', ease: 50 }).line(130, 0, 'Creux');
  // Le grand viaduc.
  t.to(-30, 270, 0, { name: 'Viaduc', ease: 80 }).line(120);
  // Le village, au fond de la baie.
  t.to(4, 110, 0, { name: 'Port 1', ease: 40 }).line(70).to(-40, 62, 0, { name: 'Port 2', ease: 26 }).line(58, 0, 'Quai').to(2, 46, 0, { name: 'Place', ease: 20 }).line(74, 0, 'Grand-rue').to(26, 60, 0, { name: 'Lavoir', ease: 24 }).line(60);
  t.to(-28, 130, 0, { name: 'Sortie', ease: 46 }).line(120, 0, 'Fourche');
  // Le tunnel du cap.
  t.to(-18, 420, 0, { name: 'Tunnel', ease: 90 }).line(260, 0, 'Percée').to(-36, 500, 0, { name: 'Retour', ease: 80 });
  // La seconde accélération, sur une chaussée fatiguée.
  t.line(300, 0, 'Longue').to(-60, 800, 0, { name: 'Longue 1', ease: 80 }).line(330, 0, 'Fatiguée').to(-48, 600, 0, { name: 'Longue 2', ease: 80 }).line(90);
  // La calanque du Tamis : quatre virages serrés.
  t.to(12, 70, 0, { name: 'Tamis 1', ease: 30 }).line(40).to(-46, 40, 0, { name: 'Tamis 2', ease: 16 }).line(24).to(-122, 34, 0, { name: 'Tamis 3', ease: 16 }).line(50).to(-66, 60, 0, { name: 'Tamis 4', ease: 28 }).line(30).to(-32, 85, 0, { name: 'Tamis 5', ease: 36 });
  // Les grandes courbes du phare.
  t.line(70).to(-74, 280, 0, { name: 'Phare 1', ease: 90 }).line(50).to(-38, 260, 0, { name: 'Phare 2', ease: 80 }).line(50).to(-60, 320, 0, { name: 'Phare 3', ease: 90 }).line(380, 0, 'Arrivée');
  return t;
}
export const MAIN_START: readonly [number, number, number] = [-2000, -2350, 48];

/** Les sommets du profil : abscisse, hauteur, longueur de la parabole qui les raccorde. */
export interface Pvi {
  s: number;
  z: number;
  l: number;
}
/** Le profil par ses sommets : des pentes droites, et à chaque sommet une parabole. */
export function profileOf(p: readonly Pvi[]): (s: number) => number {
  const n = p.length;
  const grade = p.slice(1).map((b, i) => (b.z - p[i].z) / (b.s - p[i].s));
  return (s) => {
    let i = 0;
    while (i < n - 2 && s > p[i + 1].s) i++;
    let z = p[i].z + grade[i] * (s - p[i].s);
    // La parabole de l'un ou l'autre bout.
    for (const k of [i, i + 1]) {
      if (k <= 0 || k >= n - 1) continue;
      const q = p[k], x = s - q.s;
      if (x > -q.l / 2 && x < q.l / 2) {
        const d = grade[k] - grade[k - 1];
        z = q.z + grade[k - 1] * x + (d * (x + q.l / 2) ** 2) / (2 * q.l);
      }
    }
    return z;
  };
}

export const turnsOf = (a: Alignment): Record<string, Alignment['turns'][number]> => Object.fromEntries(a.turns.filter((t) => t.name).map((t) => [t.name, t]));
export const straightsOf = (a: Alignment): Record<string, Alignment['straights'][number]> => Object.fromEntries(a.straights.filter((t) => t.name).map((t) => [t.name, t]));

export const mainAlign = (): Alignment => align(mainTurtle().pieces, { closed: false, start: MAIN_START, step: 1 });

/** Où sont les ouvrages de la nouvelle route (abscisses). */
export const WORKS = {
  bridge: [1181, 1211],
  gallery: [2868, 3082],
  belvedere: [3172, 3272],
  crest: 3446,
  viaduct: [4432, 4838],
  village: [5282, 5500],
  tunnel: [6048, 6468],
  /** La chaussée refaite : joints et rustines ; la chaussée fatiguée : bosses, bord affaissé. */
  patched: [1620, 2240],
  tired: [7090, 7600],
} as const satisfies Record<string, readonly [number, number] | number>;
/** Les deux ralentisseurs du village. */
export const HUMPS = [5322, 5462] as const;

export const MAIN_PROFILE: readonly Pvi[] = [
  { s: -50, z: 33, l: 0 }, { s: 430, z: 46, l: 160 }, { s: 830, z: 68, l: 160 }, { s: 1010, z: 65, l: 70 }, { s: 1190, z: 55, l: 80 }, { s: 1330, z: 56, l: 50 }, { s: 1480, z: 63, l: 60 },
  { s: 2300, z: 92, l: 240 }, { s: 2700, z: 97, l: 160 }, { s: 3250, z: 103, l: 120 }, { s: WORKS.crest, z: 114.4, l: 23 }, { s: 3700, z: 98, l: 70 }, { s: 4304, z: 53, l: 22 },
  { s: 4860, z: 43, l: 110 }, { s: 5236, z: 16.4, l: 70 }, { s: 5480, z: 16.4, l: 50 }, { s: 5790, z: 31, l: 90 }, { s: 6060, z: 41, l: 120 }, { s: 6420, z: 52, l: 120 }, { s: 6819, z: 66, l: 180 },
  { s: 7234, z: 80, l: 160 }, { s: 7564, z: 84, l: 160 }, { s: 7860, z: 70, l: 120 }, { s: 8114, z: 52, l: 60 }, { s: 8300, z: 50, l: 70 }, { s: 8615, z: 66, l: 150 }, { s: 8935, z: 60, l: 160 },
  { s: 9213, z: 48, l: 130 }, { s: 9420, z: 42, l: 100 }, { s: 9760, z: 40, l: 0 },
];

/** L'ancienne route du cap : elle quitte la nouvelle dans sa droite, fait le tour du cap et la rejoint. Ses bouts sont sur l'axe de la nouvelle. */
export function capeAlign(main: Alignment): { align: Alignment; leave: number; join: number } {
  const leave = 5772, join = 6706;
  const on = (s: number): readonly [number, number] => [main.x[Math.round(s / main.ds)], main.y[Math.round(s / main.ds)]];
  const corners: Corner[] = [
    [...on(leave), 0],
    [...on(5858), 62, 28, 'Cap 1'], [1262, 1010, 40, 18, 'Cap 2'], [1352, 946, 36, 16, 'Cap 3'], [1370, 806, 60, 24, 'Cap 4'], [1462, 690, 42, 18, 'Cap 5'],
    [1596, 640, 48, 20, 'Pointe'], [1704, 704, 32, 14, 'Cap 6'], [1712, 786, 28, 12, 'Cap 7'], [1806, 792, 34, 14, 'Cap 8'],
    [...on(6606), 46, 20, 'Cap 9'],
    [...on(join), 0],
  ];
  const p = cornersToPieces(corners, { closed: false });
  return { align: align(p.pieces, { closed: false, start: p.start, step: 1 }), leave, join };
}
