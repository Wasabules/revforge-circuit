// Une voiture à l'écran : `CarModel`, à la pose interpolée de la physique, ses roues, ses disques qui chauffent, ses feux.
import * as THREE from 'three';
import type { Lod } from '../../cars/body/kit.ts';
import { CarModel } from '../../cars/car.ts';
import { DESIGNS } from '../../cars/designs/index.ts';
import type { PaintSpec } from '../../cars/materials.ts';
import { bikeFrame } from '../../cars/open/bike.ts';
import { seated, type Perch } from '../../cars/open/rider.ts';
import type { CarPhysics } from '../../cars/physics.ts';
import { clamp } from '../physics/linear.ts';
import { heatDiscs } from '../../cars/state.ts';
import { CAR, WHEEL, carAt, wheelAt } from '../sim/protocol.ts';
import type { GameGarage } from './garage.ts';
import type { Ragdoll } from './ragdoll.ts';

/** La hauteur à l'écran (pixels) qui demande chaque niveau, comme `CarModel.selectLod`. */
const BOUNDS = [210, 85, 30];

export class CarView {
  readonly model: CarModel;
  /** Une caméra de près demande le niveau fin quelle que soit la taille à l'écran. */
  fine = false;
  /** La voiture qu'on suit : un seul niveau, quelle que soit sa taille à l'écran. */
  near = false;
  /** Le modèle le plus fin, pour la voiture qu'on suit ; sinon l'allégé. */
  heavy = true;
  lights = false;
  private readonly position = [0, 0, 0];
  private readonly orientation = [1, 0, 0, 0];
  /** Le pilote d'une moto une fois tombé, et ce qu'elle faisait juste avant : c'est de là qu'il part. */
  ragdoll: Ragdoll | null = null;
  private readonly perch: Perch | null;
  private readonly before = { velocity: [0, 0, 0], angular: [0, 0, 0] };

  constructor(
    readonly physics: CarPhysics,
    private readonly garage: GameGarage,
    paint: PaintSpec,
    private readonly best: Lod,
    lod: Lod = 2,
  ) {
    this.model = new CarModel(physics, garage, { paint, lod });
    this.perch = physics.body === 'motorcycle' ? bikeFrame(physics).perch : null;
  }

  /** Les niveaux dont une voiture a besoin pour paraître (le 2 porte son ombre), puis les autres. */
  static async prepare(garage: GameGarage, physics: CarPhysics, best: Lod, priority: number): Promise<void> {
    await garage.load(physics, 2, priority + 2);
    if (best <= 1) await garage.load(physics, 1, priority + 1);
    void garage.load(physics, 3, priority);
    if (best === 0) void garage.load(physics, 0, priority - 1);
  }

  paints(): readonly PaintSpec[] {
    return DESIGNS[this.physics.body].paints;
  }

  update(a: Float64Array, k: number, dt: number): void {
    const o = carAt(k), p = this.physics, s = this.model.state;
    for (let i = 0; i < 3; i++) this.position[i] = a[o + CAR.position + i];
    for (let i = 0; i < 4; i++) this.orientation[i] = a[o + CAR.orientation + i];
    for (let i = 0; i < 4; i++) {
      const w = s.wheels[i], q = wheelAt(k, i);
      w.center[0] = a[q + WHEEL.center] + p.offset[0];
      w.center[1] = a[q + WHEEL.center + 1] + p.offset[1];
      w.center[2] = a[q + WHEEL.center + 2] + p.offset[2];
      w.steer = a[q + WHEEL.steer];
      w.camber = a[q + WHEEL.camber];
      w.spin = a[q + WHEEL.spin];
      w.omega = a[q + WHEEL.omega];
      w.travel = a[q + WHEEL.travel];
      w.load = a[q + WHEEL.load];
      w.brake = a[q + WHEEL.brake];
      w.brakeNm = a[q + WHEEL.brakeNm];
      w.driveNm = a[q + WHEEL.driveNm];
      w.contact = a[q + WHEEL.contact] > 0;
    }
    s.steeringWheel = a[o + CAR.steeringWheel];
    s.throttle = a[o + CAR.throttle];
    s.brake = Math.max(a[o + CAR.brake], 0);
    s.reverse = a[o + CAR.reversing] > 0;
    s.lights = this.lights;
    if (this.perch) this.ride(a, o, dt);
    heatDiscs(s, dt);
    this.model.setPose(this.position, this.orientation);
  }

  /** Le pilote d'une moto : ce que la physique dit de lui ; tombé, un pantin. */
  private ride(a: Float64Array, o: number, dt: number): void {
    const r = this.model.state.rider!, foot = a[o + CAR.foot], fallen = a[o + CAR.fallen] > 0;
    r.lean = a[o + CAR.lean];
    r.pitch = a[o + CAR.pitch];
    r.lateral = a[o + CAR.lateral];
    r.forward = a[o + CAR.forward];
    r.tuck = a[o + CAR.tuck];
    r.shift = a[o + CAR.shift];
    // Le pied quitte son repose-pied en un quart de seconde, et le retrouve.
    for (const k of [0, 1]) r.feet[k] += clamp((foot * (k ? -1 : 1) > 0 ? 1 : 0) - r.feet[k], -4 * dt, 4 * dt);
    const doll = this.ragdoll;
    if (!doll) return;
    const offset = this.physics.offset;
    if (fallen && !doll.active) doll.launch(seated(this.perch!, { ...r, lean: 0, pitch: 0 }, a[o + CAR.barAngle]), this.position, this.orientation, offset, this.before.velocity, this.before.angular);
    else if (!fallen) {
      doll.stop();
      for (let i = 0; i < 3; i++) {
        this.before.velocity[i] = a[o + CAR.velocity + i];
        this.before.angular[i] = a[o + CAR.angular + i];
      }
    }
    if (doll.active) doll.update(dt, this.position, this.orientation, offset);
    r.joints = doll.active ? doll.joints : null;
  }

  /** Les yeux du pilote d'une moto (repère de la voiture). */
  eye(): readonly number[] | null {
    return this.perch ? seated(this.perch, this.model.state.rider!, 0).head : null;
  }

  /** Le niveau de détail : celui que la taille à l'écran demande, parmi ceux qui sont arrivés. */
  detail(camera: THREE.PerspectiveCamera, height: number): void {
    const m = this.model;
    const d = Math.max(0.5, camera.position.distanceTo(m.root.position));
    const pixels = (this.physics.height * height) / (2 * d * Math.tan((camera.fov * Math.PI) / 360));
    let want = this.fine ? 0 : this.near ? (this.heavy ? 0 : 1) : BOUNDS.findIndex((b) => pixels > b);
    if (want < 0) want = 3;
    want = Math.max(want, this.best);
    // Le plus proche niveau présent, plus simple d'abord.
    while (want < 3 && !this.garage.has(this.physics, want as Lod)) want++;
    while (want > 0 && !this.garage.has(this.physics, want as Lod)) want--;
    if (want !== m.lod) {
      const edge = BOUNDS[Math.min(want, m.lod)];
      if (this.fine || this.near || Math.abs(pixels - edge) > edge * 0.08) {
        m.setLod(want as Lod);
        // Un niveau construit pendant qu'on est à l'intérieur a ses vitres, lui aussi.
        const clear = this.clear;
        this.clear = !clear;
        this.clearGlass(clear);
      }
    }
    m.update(m.state);
  }

  private clear = false;
  /** De l'intérieur, les vitres ne se dessinent pas : elles sont teintées pour qui regarde de dehors. */
  clearGlass(clear: boolean): void {
    if (clear === this.clear) return;
    this.clear = clear;
    this.model.root.traverse((o) => {
      if (o.name.includes('_glass_')) o.visible = !clear;
      // La tôle se voit aussi de l'intérieur : montants, dessous du capot.
      if (o instanceof THREE.Mesh && (o.name.includes('_paint_lod') || o.name.includes('_accent_lod') || o.name.includes('_trim_lod'))) {
        const m = o.material as THREE.Material;
        const side = clear ? THREE.DoubleSide : THREE.FrontSide;
        if (m.side !== side) {
          m.side = side;
          m.needsUpdate = true;
        }
      }
    });
  }

  dispose(): void {
    this.model.dispose();
  }
}
