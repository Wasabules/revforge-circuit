// Les plantes touchent la terre qu'on voit. Le terrain dessiné change de finesse avec la distance : une crête y perd son sommet, et l'arbre qu'elle porte
// resterait en l'air. Chaque plante est donc posée sur la terre dessinée de près, un peu enfoncée si celle de loin passe plus bas ; celle que la terre de
// loin laisserait flotter de plus d'un point d'écran, ou couvrirait, n'est pas dessinée.
import { SPECIES } from '../scene/foliage.ts';
import type { Plant } from '../scene/plants.ts';
import type { LandLayer } from './land.ts';

/** Ce qu'on enfonce une plante au plus (m, à l'échelle 1) : un fût nu le cache bien, une boule de feuilles moins. */
const SINK = { bare: 1.1, leafy: 0.3 };
/** La part de la hauteur d'une plante que la terre de loin peut couvrir. */
export const COVER = 0.3;
/** Ce qu'on laisse voir sous une plante (m) quand elle est à `d` m : un empan de près, un point d'écran (1440 lignes) au loin. */
export const floatAt = (d: number): number => Math.max(0.35, d / 1200);

/** `kept` : une plante dont le tronc arrête une voiture se dessine toujours. */
export function seatPlants(plants: readonly Plant[], land: LandLayer, reach: number, kept: (p: Plant) => boolean): Plant[] {
  const { from, tops } = land.seats(plants, reach);
  const out: Plant[] = [];
  plants.forEach((p, i) => {
    const shape = SPECIES[p.species], near = tops[0][i], size = Math.min(1, p.scale);
    // Rien n'est dessiné là : elle garde sa place si on peut la heurter.
    if (near < -1e8) {
      if (kept(p)) out.push(p);
      return;
    }
    // Ce que chaque finesse lui retire de sol, au-delà de ce qui ne se voit pas à cette distance.
    let sink = 0;
    for (let w = 1; w < from.length; w++) if (tops[w][i] > -1e8) sink = Math.max(sink, near - tops[w][i] - floatAt(from[w]));
    const most = (shape.bare ? SINK.bare : SINK.leafy) * size, z = near - Math.min(sink, most);
    let bad = sink > most;
    for (let w = 0; w < from.length; w++) if (tops[w][i] - z > COVER * shape.height * p.scale) bad = true;
    if (!bad || kept(p)) out.push({ ...p, z });
  });
  return out;
}

/** Les petites choses, qui ne se voient que de près : sur la terre de près. */
export function seatSmall<T extends { x: number; y: number; z: number }>(things: readonly T[], land: LandLayer): T[] {
  const near = land.seats(things, 1).tops[0];
  return things.map((t, i) => (near[i] > -1e8 && Math.abs(near[i] - t.z) < 6 ? { ...t, z: near[i] } : t));
}
