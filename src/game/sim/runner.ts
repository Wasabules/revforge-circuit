// Ce qui fait tourner une partie : l'horloge à pas fixe, les messages, les instantanés et les trames du son. Le même code dans le worker et dans
// la page.
import { loadRevforge, type Revforge } from '#revforge';
import type { GameMap } from '../../maps/types.ts';
import { mapEntry, type MapKey } from '../maps.ts';
import { describe } from './describe.ts';
import { STEP } from '../physics/world.ts';
import { Simulation } from './simulation.ts';
import { HEAD, SNAPSHOT_SIZE, type FromSim, type ToSim } from './protocol.ts';

/** Un instantané, et une trame du son, tous les deux pas : 120 fois par seconde. */
const EVERY = 2;
/** Un retard plus grand est abandonné (s) : la partie ralentit au lieu de courir après le temps perdu. */
const MAX_LAG = 0.12;

export const epoch = (): number => performance.timeOrigin + performance.now();

interface Voice {
  port: MessagePort | null;
  car: number;
  generation: number;
  lift: boolean;
}

export class Runner {
  sim: Simulation | null = null;
  private library: Revforge | null = null;
  /** Les sols en réserve : la carte choisie à l'accueil est déjà là au départ. */
  private readonly maps = new Map<string, Promise<GameMap>>();
  private paused = false;
  private scale = 1;
  private due = 0;
  private last = 0;
  private lost = 0;
  /** Le plus long silence de la physique depuis le dernier instantané (ms). */
  private gap = 0;
  private count = 0;
  private readonly voices: Voice[] = [];
  private readonly pool: ArrayBuffer[] = [];

  constructor(private readonly send: (message: FromSim, transfer?: Transferable[]) => void) {}

  async receive(m: ToSim): Promise<void> {
    switch (m.type) {
      case 'init': await this.init(m); break;
      case 'input': if (this.sim) Object.assign(this.sim.input, m.input); break;
      case 'settings': this.sim?.applySettings(m.settings); break;
      case 'command': this.sim?.command(m.command); break;
      case 'scale': this.scale = m.scale; break;
      case 'pause':
        this.paused = m.paused;
        this.last = epoch();
        this.due = 0;
        break;
      case 'sound': {
        const v = (this.voices[m.slot] ??= { port: null, car: -1, generation: -1, lift: false });
        if (m.port) v.port = m.port;
        v.car = m.car;
        v.generation = -1;
        break;
      }
      case 'recycle': if (this.pool.length < 16) this.pool.push(m.buffer); break;
      case 'describe': {
        try {
          const t0 = performance.now();
          const info = describe(await this.ground(m.map));
          info.ms = performance.now() - t0;
          this.send({ type: 'described', map: m.map, info });
        } catch (error) {
          this.send({ type: 'described', map: m.map, info: null, message: error instanceof Error ? error.message : String(error) });
        }
        break;
      }
      case 'prepare': void this.ground(m.map).catch(() => undefined); break;
      case 'stop': this.stop(); break;
    }
  }

  private ground(key: MapKey): Promise<GameMap> {
    let g = this.maps.get(key);
    if (!g) {
      g = mapEntry(key).load();
      g.catch(() => this.maps.delete(key));
      // Trois sols au plus ; la carte la plus ancienne s'en va.
      if (this.maps.size >= 3) this.maps.delete(this.maps.keys().next().value!);
    } else this.maps.delete(key);
    this.maps.set(key, g);
    return g;
  }

  stop(): void {
    this.sim?.destroy();
    this.sim = null;
    for (const v of this.voices) if (v) v.car = -1;
  }

  private async init(m: Extract<ToSim, { type: 'init' }>): Promise<void> {
    const t0 = performance.now();
    try {
      this.library ??= await loadRevforge(m.wasm ?? undefined);
      const map = await this.ground(m.map);
      this.stop();
      this.sim = new Simulation(this.library, map, { cars: m.cars, settings: m.settings, best: m.best, skill: m.skill });
      this.paused = true;
      this.scale = 1;
      this.count = 0;
      this.last = epoch();
      this.due = 0;
      this.send({ type: 'ready', cars: this.sim.seats.length, ms: performance.now() - t0 });
      this.post();
    } catch (error) {
      this.send({ type: 'error', message: error instanceof Error ? error.message : String(error) });
    }
  }

  /** Avance jusqu'à maintenant : à appeler aussi souvent que possible. */
  tick(): void {
    const now = epoch();
    const sim = this.sim;
    if (!sim || this.paused) {
      this.last = now;
      return;
    }
    this.gap = Math.max(this.gap, now - this.last);
    this.due += ((now - this.last) / 1000) * this.scale;
    this.last = now;
    if (this.due > MAX_LAG) {
      this.lost += this.due - MAX_LAG;
      this.due = MAX_LAG;
    }
    // Au ralenti, des pas plus courts à la même cadence : l'image et le son restent lisses.
    const dt = STEP * this.scale;
    while (this.due >= dt) {
      sim.step(dt);
      this.due -= dt;
      if (++this.count % EVERY === 0) {
        this.sound();
        this.post();
      }
    }
    const c = sim.chrono;
    if (c?.finished) {
      const best = c.finished;
      c.finished = null;
      this.send({ type: 'best', route: sim.route, best: { seconds: best.seconds, gates: best.gates.slice(), trace: best.trace.slice() } });
    }
  }

  /** L'état du son de chaque voiture écoutée, droit à son worklet. */
  private sound(): void {
    const seats = this.sim!.seats;
    for (let k = 0; k < this.voices.length; k++) {
      const v = this.voices[k];
      const seat = v && v.car >= 0 ? seats[v.car] : undefined;
      if (!v?.port || !seat) continue;
      const vehicle = seat.car.vehicle;
      const generation = vehicle.generation;
      if (generation !== v.generation) {
        const setup = vehicle.soundSetup();
        v.port.postMessage({ type: 'setup', bytes: setup.buffer }, [setup.buffer as ArrayBuffer]);
        v.generation = generation;
      }
      const frame = vehicle.soundFrame();
      v.port.postMessage({ type: 'frame', bytes: frame.buffer }, [frame.buffer as ArrayBuffer]);
      // Le pied levé, en prise et assez haut en régime : là où le son peut détoner.
      const state = vehicle.carState();
      const lift = state.throttle < 0.04 && state.rpm > 1700 && state.running;
      if (lift !== v.lift) {
        v.lift = lift;
        v.port.postMessage({ type: 'lift', on: lift });
      }
    }
  }

  private post(): void {
    const buffer = this.pool.pop() ?? new ArrayBuffer(SNAPSHOT_SIZE * 8);
    const a = new Float64Array(buffer);
    this.sim!.snapshot(a);
    // L'instant du mur où cet état est dû : la file d'attente comprise.
    a[HEAD.wall] = this.last - (this.due * 1000) / this.scale;
    a[HEAD.scale] = this.paused ? 0 : this.scale;
    a[HEAD.behind] = this.lost;
    a[HEAD.gapMs] = this.gap;
    this.gap = 0;
    this.send({ type: 'snapshot', buffer }, [buffer]);
  }
}
