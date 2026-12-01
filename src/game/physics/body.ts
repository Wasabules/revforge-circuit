// Un solide pour les chocs : sa pose, ses vitesses, sa masse et son inertie (diagonale, repère de la caisse), l'inverse de son inertie dans le
// monde, et les vitesses « fantômes » qui le sortent de ce qu'il pénètre sans toucher à son énergie.
import { axesOf, type Vec } from './linear.ts';

export class Body {
  readonly position: Vec = [0, 0, 0];
  readonly orientation: number[] = [1, 0, 0, 0];
  readonly velocity: Vec = [0, 0, 0];
  readonly angular: Vec = [0, 0, 0];
  /** Les axes de la caisse dans le monde (colonnes). */
  readonly axes = new Float64Array(9);
  invMass = 0;
  readonly invInertia: Vec = [0, 0, 0];
  /** L'inverse de l'inertie dans le monde (symétrique, 9 termes). */
  readonly invWorld = new Float64Array(9);
  readonly push: Vec = [0, 0, 0];
  readonly turn: Vec = [0, 0, 0];
  /** Le rayon de la sphère qui l'enferme. */
  radius = 1;
  asleep = false;
  /** Ce que les chocs de ce pas lui ont fait (variation de vitesse, m/s) : pour la caméra et la poussière. */
  impact = 0;

  refresh(): void {
    const a = axesOf(this.axes, this.orientation);
    const i = this.invInertia, w = this.invWorld;
    for (let r = 0; r < 3; r++) {
      for (let c = r; c < 3; c++) {
        const v = a[r] * a[c] * i[0] + a[3 + r] * a[3 + c] * i[1] + a[6 + r] * a[6 + c] * i[2];
        w[3 * r + c] = v;
        w[3 * c + r] = v;
      }
    }
  }
}

export const NO_BODY = new Body();
