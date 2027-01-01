// Une moto qu'on regarde accélérer : elle bascule autour de son pneu arrière comme un pendule à l'envers, et sa fourche travaille. La poussée la soulève,
// son poids la ramène ; le pilote dose les gaz pour tenir l'angle, puis repose la roue en les rendant peu à peu. Sert à l'image du tunnel ; en course,
// c'est la brique véhicule qui le fait.
const G = 9.81;

/** Ce qu'il faut savoir d'une moto et de son pilote : l'empattement, le centre de gravité (devant le pneu arrière, au-dessus du sol), et la course de
 *  chaque suspension depuis l'équilibre (avant, arrière ; m). */
export interface RideShape { wheelbase: number; ahead: number; height: number; bump: readonly [number, number]; rebound: readonly [number, number] }

/** Le rayon de giration en tangage (m), et l'angle qu'un pilote tient sans forcer (rad). */
const GYRATION = 0.52, FLOAT = 0.4;
/** La poussée d'une moto de sport au plus (m/s²), et la vitesse en plus de la route (m/s) où elle n'en a plus. */
const PUSH = 13, TOP = 55;
/** La poussée qu'il garde au plus pendant qu'elle redescend (m/s²). */
const EASE = 4.5;
/** Les suspensions : pulsation (rad/s) et amortissement, avant puis arrière. */
const SPRING = [13.5, 15] as const, DAMP = [0.34, 0.42] as const;

const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));

export class Ride {
  /** L'angle de la moto sur sa roue arrière (rad), et sa vitesse. */
  angle = 0;
  rate = 0;
  /** Le débattement de chaque suspension (m, positif en compression). */
  readonly travel: [number, number] = [0, 0];
  private readonly speed: [number, number] = [0, 0];
  /** La poussée du moment (m/s²) : une main tourne une poignée, elle ne saute pas. */
  private push = 0;
  private time = 0;

  constructor(private readonly s: RideShape) {}

  /** La poussée qui la tient en équilibre à cet angle : moins elle penche en arrière, plus il en faut. */
  private balance(): number {
    const { ahead, height } = this.s, t = Math.atan2(height, ahead) + this.angle;
    return (G * Math.cos(t)) / Math.sin(t);
  }

  /** Un pas d'une moto qui part sur sa roue (`on`), ou qui la repose ; `v`, ce qu'elle a de plus que la route ; `idle`, sa poussée une fois reposée. Rend
   *  son accélération. */
  lift(dt: number, on: boolean, v: number, idle: number): number {
    const { ahead, height, wheelbase } = this.s, arm = Math.hypot(ahead, height), t = Math.atan2(height, ahead) + this.angle;
    const inertia = (arm * arm + GYRATION * GYRATION) / (arm * Math.sin(t)), most = PUSH * Math.max(0, 1 - (v / TOP) ** 2);
    this.time += dt;
    let want = idle;
    if (on) {
      // Il vise un angle, jamais tout à fait le même.
      const aim = FLOAT + 0.035 * Math.sin(1.9 * this.time) + 0.02 * Math.sin(4.3 * this.time + 1);
      want = this.balance() + inertia * (9 * (aim - this.angle) - 5 * this.rate);
    } else if (this.angle > 0) want = this.balance() + inertia * 6 * (-(0.5 + 1.4 * this.angle) - this.rate);
    // Gaz rendus, il en garde un filet pour la retenir, pas plus : elle tombe de plus en plus vite.
    want = clamp(want, on || this.angle > 0 ? -3 : idle, on ? most : Math.min(most, EASE));
    this.push += (want - this.push) * (1 - Math.exp(-dt / 0.09));
    const turn = ((this.push - this.balance()) / inertia) * dt;
    if (this.angle > 0 || turn > 0) {
      this.rate += turn;
      this.angle += this.rate * dt;
      if (this.angle <= 0) {
        // La roue touche : c'est la fourche qui reçoit l'élan.
        this.speed[0] += -this.rate * wheelbase;
        this.angle = this.rate = 0;
      }
    } else this.rate = 0;
    return this.push;
  }

  /** Les suspensions, pour cette accélération : ce que l'avant perd de charge, l'arrière le prend. */
  settle(dt: number, a: number): void {
    const { ahead, height, wheelbase, bump, rebound } = this.s;
    const front = this.angle > 0 ? 0 : Math.max(0, 1 - (a * height) / (G * ahead)), rear = (a * height) / (G * (wheelbase - ahead));
    const target = [(front - 1) * (front < 1 ? rebound[0] : 0.5 * bump[0]), clamp(0.35 * rear * (rear < 0 ? rebound[1] : bump[1]), -rebound[1], bump[1])];
    for (const k of [0, 1] as const) {
      this.speed[k] += (SPRING[k] ** 2 * (target[k] - this.travel[k]) - 2 * DAMP[k] * SPRING[k] * this.speed[k]) * dt;
      const x = this.travel[k] + this.speed[k] * dt, held = clamp(x, -rebound[k], bump[k]);
      if (held !== x) this.speed[k] = 0;
      this.travel[k] = held;
    }
  }
}
