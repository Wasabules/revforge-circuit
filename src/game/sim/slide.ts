// La glisse voulue. Les aides rattrapent un arrière qui part ; quand c'est le joueur qui le fait partir, elles se battent contre lui. Deux gestes le
// disent, ceux d'une vraie voiture : tirer le frein à main en braquant, ou tomber un rapport et remettre les gaz sur une voiture qui en a sous
// le pied. Les aides s'écartent alors, l'arrière tient moins, et le rappel en lacet du style, au lieu de remettre la voiture droite, la tient à
// l'angle que demandent le volant et les gaz. Lâcher le volant ou les gaz la remet en ligne. Rien que des nombres.
import { clamp } from '../physics/linear.ts';
import { HANDLING, type Handling } from './handling.ts';

/** Après un rétrogradage, le temps (s) où des gaz francs valent une demande de patinage. */
const ARMED_S = 2;
/** Le geste a cessé depuis ce temps (s) : la glisse finit. Changer de côté passe par un volant au milieu. */
const LOST_S = 0.3;
/** La part de son adhérence qu'une roue arrière doit déjà mettre à pousser : une voiture sans puissance ne part pas ainsi. */
const PUSHING = 0.5;
/** En dessous de cette vitesse (m/s), il n'y a plus rien à faire glisser ; au-delà de `CALM`, l'angle se réduit, jusqu'à `FLAT_OUT`. */
const SLOWEST = 4;
const CALM = 25;
const FLAT_OUT = 60;

export interface SlideInput {
  /** Le volant demandé (−1 à 1, positif à gauche), les pédales et le frein à main (0 à 1). */
  steer: number;
  throttle: number;
  brake: number;
  handbrake: number;
  /** La vitesse en avant (m/s), la part de l'adhérence que prend la poussée d'une roue arrière (0 sur une traction), et ce que l'arrière glisse déjà (rad). */
  speed: number;
  push: number;
  rearSlip: number;
}

export class Slide {
  /** De 0 (les aides) à 1 (la glisse). */
  share = 0;
  /** Le glissement de l'arrière que tient le style (rad), du signe de `CarHost.rearSlip`. */
  target = 0;
  private on = false;
  private armed = 0;
  private lost = 0;

  /** Un rapport vient de tomber. */
  arm(): void {
    this.armed = ARMED_S;
  }
  reset(): void {
    this.share = this.target = this.armed = this.lost = 0;
    this.on = false;
  }
  /** Les aides s'écartent : la voiture glisse, ou le joueur demande qu'elle patine. */
  get free(): boolean {
    return this.on || this.armed > 0;
  }

  step(handling: Handling, i: SlideInput, dt: number): void {
    const { angle } = HANDLING[handling].slide;
    if (angle === 0) return this.reset();
    this.armed = i.throttle > 0.3 || this.armed > ARMED_S - 0.8 ? Math.max(this.armed - dt, 0) : 0;
    const turning = Math.abs(i.steer) > 0.2 && i.speed > SLOWEST;
    if (!this.on && turning && (i.handbrake > 0.4 || (this.armed > 0 && i.throttle > 0.6 && i.push > PUSHING))) {
      this.on = true;
      this.lost = 0;
    }
    if (this.on) {
      const held = turning && i.brake < 0.3 && (i.throttle > 0.25 || i.handbrake > 0.4) && Math.abs(i.rearSlip) < 1.3;
      this.lost = held ? 0 : this.lost + dt;
      if (this.lost > LOST_S) {
        this.on = false;
        this.armed = 0;
      }
    }
    this.share = clamp(this.share + (this.on ? 8 : -2.5) * dt, 0, 1);
    const fast = clamp(1 - (i.speed - CALM) / (FLAT_OUT - CALM), 0.25, 1);
    const wanted = this.on ? -angle * clamp(i.steer, -1, 1) * (0.55 + 0.45 * Math.max(i.throttle, i.handbrake)) * fast : 0;
    this.target += clamp(wanted - this.target, -2.2 * dt, 2.2 * dt);
  }
}
