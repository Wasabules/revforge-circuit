// Ce que le son calcule en détail : trois modes, et le choix automatique entre eux. Le même moteur partout, jamais un enregistrement : un mode léger
// le calcule à demi-cadence (`setDetail` de Revforge), écoute moins de voitures et raccourcit l'écho.
import type { DetailName } from '#revforge';
import { AWAY, BETWEEN, NEAR, TAIL, type EchoPlan } from './echo.ts';

/** Du plus léger au plus complet. */
export const TIERS = ['light', 'balanced', 'full'] as const;
export type Tier = (typeof TIERS)[number];
export const SOUND_MODES = ['auto', 'full', 'balanced', 'light'] as const;
export type SoundMode = (typeof SOUND_MODES)[number];

export interface Plan {
  /** La voiture qu'on conduit, ou celle du tunnel de l'accueil. */
  own: DetailName;
  /** Les autres : combien, et jusqu'à quelle distance (m) elles se calculent en entier. */
  others: number;
  near: number;
  echo: EchoPlan;
}
export const PLANS: Record<Tier, Plan> = {
  full: { own: 'full', others: 3, near: 40, echo: { at: [NEAR, AWAY], seconds: TAIL } },
  balanced: { own: 'full', others: 3, near: 0, echo: { at: [BETWEEN], seconds: 2 } },
  light: { own: 'reduced', others: 2, near: 0, echo: { at: [BETWEEN], seconds: 1 } },
};
/** Une voiture entière le reste un peu plus loin : deux voitures côte à côte ne font pas changer le calcul à chaque image. */
const KEEP = 1.35;
export const otherDetail = (plan: Plan, distance: number, now: DetailName): DetailName => (distance < plan.near * (now === 'full' ? KEEP : 1) ? 'full' : 'distant');

/** Ce que coûte chaque détail, et une réponse d'écho de `s` secondes, en voix entières (mesuré hors temps réel, sur trois voitures, dans Chromium). */
export const WEIGHT: Record<DetailName, number> = { full: 1, reduced: 0.53, distant: 0.44 };
const ECHO = 0.15;
/** Le poids d'un mode pour tant de voitures, toutes proches et dans un tunnel : ce qu'il peut coûter de pire. */
export function weightOf(tier: Tier, cars: number): number {
  const p = PLANS[tier];
  return WEIGHT[p.own] + Math.min(p.others, Math.max(0, cars - 1)) * WEIGHT[p.near > 0 ? 'full' : 'distant'] + ECHO * p.echo.at.length * p.echo.seconds;
}

/** La part d'un cœur qu'un mode peut demander : le reste va au navigateur et aux à-coups. */
const ROOM = 0.6;
/** Le son perdu en une seconde (s) qui s'entend, et celui qui n'attend pas une seconde de plus. */
const LATE = 0.02, LOST = 0.2;
/** Après un changement, on laisse passer le temps qu'il coûte (s) ; puis le calme qu'il faut avant de remonter, quatre fois plus après un essai manqué. */
const SETTLE = 3, CALM = 20, PATIENCE = 1200, TRIAL = 40;

/**
 * Le choix automatique. Il ne devine pas l'appareil d'après son nom, et ne croit pas ce que le fil du son dit de son propre coût : son horloge compte en
 * millisecondes, et un processeur peu chargé ralentit. Il part de ce que coûte une voix, mesuré à part (bench.worker.ts), et descend dès que le son manque.
 */
export class Pace {
  /** Ce que coûte une voix entière, part d'un cœur ; 0, pas encore mesuré. */
  unit = 0;
  /** Le plus haut mode permis, depuis que le son a manqué. */
  private cap = TIERS.length - 1;
  private rest = SETTLE;
  private bad = 0;
  private good = 0;
  private wait = CALM;
  private since = Infinity;

  /** `start` : le mode tant que rien n'est mesuré. */
  constructor(private readonly start: Tier) {
    this.tier = start;
  }
  tier: Tier;

  /** Ce que coûte une voix sur cet appareil. */
  measured(unit: number, cars: number): Tier {
    this.unit = unit;
    return this.begin(cars);
  }
  /** Une partie commence avec tant de voitures : le meilleur mode qui doit tenir. */
  begin(cars: number): Tier {
    this.hold();
    return (this.tier = TIERS[Math.min(this.best(cars), this.cap)]);
  }
  /** Quelque chose vient de changer (une voix de plus, un passage) : ce qui suit ne dit rien de l'appareil. */
  hold(): void {
    this.rest = SETTLE;
    this.bad = this.good = 0;
  }

  /** Une seconde de plus ; `late` : le son que l'appareil n'a pas eu à temps (s). */
  tick(late: number, cars: number): Tier {
    this.since++;
    if (this.rest > 0) {
      this.rest--;
      return this.tier;
    }
    const at = TIERS.indexOf(this.tier);
    if (late > LATE) {
      this.good = 0;
      if ((++this.bad >= 2 || late > LOST) && at > 0) {
        // Un mode qu'on venait d'essayer : on y reviendra bien plus tard.
        if (this.since < TRIAL) this.wait = Math.min(4 * this.wait, PATIENCE);
        this.cap = at - 1;
        return this.begin(cars);
      }
      return this.tier;
    }
    this.bad = 0;
    if (++this.good >= this.wait && at === this.cap && at < this.best(cars)) {
      this.cap++;
      this.since = 0;
      return this.begin(cars);
    }
    return this.tier;
  }

  private best(cars: number): number {
    if (!this.unit) return TIERS.indexOf(this.start);
    for (let k = TIERS.length - 1; k > 0; k--) if (this.unit * weightOf(TIERS[k], cars) <= ROOM) return k;
    return 0;
  }
}
