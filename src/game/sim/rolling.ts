// La voiture du tunnel, à l'accueil, roule pour de bon : la brique véhicule de Revforge, sur du plat, conduite par quelques lignes. Ce qu'on entend est
// donc son moteur, sa boîte et ses pneus à cette allure, pas un son posé sur l'image. Sans DOM : le worker (rolling.worker.ts) et les essais s'en servent.
import type { Revforge, RevforgeVehicle, Terrain, VehicleOutput } from '#revforge';
import { vehicleOptions, type CarSetup } from '../physics/carHost.ts';
import { CRUISE, arrivalAt, arrivalTime, coasting } from './convoy.ts';
import { DEFAULT_SETTINGS } from './settings.ts';

/** Le temps qu'on lui laisse pour prendre son allure avant qu'on l'entende (s de simulation), et au pas de la mesure (s). */
const MOST = 16, DT = 0.004;
/** Au-delà de cette allure (m/s), on ne la lance pas : de si loin, on ne l'entend pas encore. */
const FASTEST = 36;

/** Comment elle est là : entrée depuis `age` secondes, `from` mètres derrière ; sans `from`, elle est déjà à sa place. `still` : la route est arrêtée
 *  (animations coupées), elle est au ralenti. */
export interface Entry { from?: number; age?: number; still?: boolean }

export class Rolling {
  readonly vehicle: RevforgeVehicle;
  private age = 0;
  private leaving = false;
  /** Un coup de gaz ; puis ce qu'elle a encore de trop face à la route (m/s). */
  private surging = false;
  private extra = 0;
  /** Ce que le pied tient à allure stable, trouvé petit à petit ; et la pédale. */
  private hold = 0.16;
  private pedal = 0;
  private out?: VehicleOutput;

  constructor(library: Revforge, private readonly terrain: Terrain, setup: CarSetup, private readonly entry: Entry = {}) {
    const v = this.vehicle = library.createVehicle(vehicleOptions(setup));
    v.aids = { ...DEFAULT_SETTINGS.aids };
    v.setShiftMode('sport');
    for (let t = 0; t < 1.2; t += DT) this.drive(DT, 0, 1);
    if (entry.still) return;
    this.age = entry.age ?? 0;
    const wanted = Math.min(this.wanted, FASTEST);
    for (let t = 0; t < MOST && this.speed < wanted; t += DT) this.drive(DT, 1, 0);
    // À son allure, la boîte choisit son rapport et le pied trouve sa place, avant qu'on l'entende.
    if (this.arriving) for (let t = 0; t < 0.6; t += DT) this.follow(DT, wanted);
    else for (let t = 0; t < 5; t += DT) this.follow(DT, wanted);
  }

  private get arriving(): boolean {
    return this.entry.from !== undefined && this.age < arrivalTime(this.entry.from);
  }
  /** L'allure qu'elle a à l'écran (m/s). */
  private get wanted(): number {
    return CRUISE + this.extra + (this.arriving ? arrivalAt(this.age, this.entry.from).v : 0);
  }

  /** La vitesse sur la route (m/s). Celle du compteur se lit dans l'axe de la caisse : une moto cabrée y perd 30 km/h, qu'elle semblait reprendre en
   *  retombant, et le pied freinait. */
  get speed(): number {
    const [x, y] = (this.out = this.vehicle.output(this.out)).body.velocity;
    return Math.hypot(x, y);
  }

  /** Elle s'en va, pied au plancher. */
  away(): void {
    this.leaving = true;
  }

  /** Un coup de gaz, tant qu'on le tient. */
  surge(on: boolean): void {
    if (this.surging && !on) this.extra = Math.max(0, this.speed - CRUISE);
    this.surging = on;
  }

  step(dt: number): void {
    this.age += dt;
    this.extra = Math.max(0, this.extra + coasting(this.extra) * dt);
    if (this.leaving || (this.surging && !this.entry.still)) this.drive(dt, Math.min(1, this.pedal + dt / 0.12), 0);
    else if (this.entry.still) this.drive(dt, 0, 1);
    else this.follow(dt, this.arriving ? Math.min(this.wanted, FASTEST) : this.wanted);
  }

  /** Le pied suit l'allure voulue : l'accélérateur, ou un frein léger quand lever le pied ne suffit pas. */
  private follow(dt: number, speed: number): void {
    const late = speed - this.speed;
    if (!this.arriving && this.extra < 0.5) this.hold = Math.max(0, Math.min(1, this.hold + late * 0.04 * dt));
    // Il réagit tout de suite et ne cherche sa place que lentement : plus vif à la chercher, un turbo qui tarde le faisait pomper sans fin.
    const pedal = Math.max(0, Math.min(1, this.hold + late * 0.2));
    // Après un coup de gaz, le pied se lève d'un coup : c'est là que l'échappement pétarade. Il revient un peu avant l'allure si le moteur freine trop.
    if (this.extra > 1 && !(this.extra < 4 && late > 0.5)) {
      this.drive(dt, Math.max(0, this.pedal - dt / 0.05), Math.max(0, Math.min(0.5, -0.09 * (late + 1.5))));
      return;
    }
    // Un pied, pas un interrupteur.
    this.drive(dt, this.pedal + Math.max(-dt / 0.15, Math.min(dt / 0.15, pedal - this.pedal)), Math.max(0, Math.min(0.5, -0.09 * (late + 0.6))));
  }

  private drive(dt: number, throttle: number, brake: number): void {
    this.pedal = throttle;
    this.vehicle.stepAlone(dt, { steeringWheelRad: 0, throttle, brake }, this.terrain);
  }

  destroy(): void {
    this.vehicle.destroy();
  }
}
