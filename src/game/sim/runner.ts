// Ce qui fait tourner une partie : l'horloge à pas fixe, les messages, les instantanés et les trames du son. Le même code dans le worker et dans
// la page.
import { loadRevforge, type Revforge } from '#revforge';
import type { GameMap } from '../../maps/types.ts';
import { mapEntry } from '../maps.ts';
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
  generation: number;
  cut: boolean;
}

export class Runner {
  sim: Simulation | null = null;
  private library: Revforge | null = null;
  private map: GameMap | null = null;
  private mapKey = '';
  private paused = false;
  private scale = 1;
  private due = 0;
  private last = 0;
  private lost = 0;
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
      case 'sound': this.voices[m.car] = { port: m.port, generation: -1, cut: false }; break;
      case 'recycle': if (this.pool.length < 16) this.pool.push(m.buffer); break;
      case 'stop': this.stop(); break;
    }
  }

  stop(): void {
    this.sim?.destroy();
    this.sim = null;
    this.voices.length = 0;
  }

  private async init(m: Extract<ToSim, { type: 'init' }>): Promise<void> {
    const t0 = performance.now();
    try {
      this.library ??= await loadRevforge(m.wasm ?? undefined);
      if (this.mapKey !== m.map || !this.map) {
        this.map = await mapEntry(m.map).load();
        this.mapKey = m.map;
      }
      this.stop();
      this.sim = new Simulation(this.library, this.map, { cars: m.cars, settings: m.settings, best: m.best, skill: m.skill });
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
      this.send({ type: 'best', best: { seconds: best.seconds, gates: best.gates.slice(), trace: best.trace.slice() } });
    }
  }

  /** L'état du son de chaque voiture écoutée, droit à son worklet. */
  private sound(): void {
    const seats = this.sim!.seats;
    for (let k = 0; k < this.voices.length; k++) {
      const v = this.voices[k];
      if (!v?.port || !seats[k]) continue;
      const vehicle = seats[k].car.vehicle;
      const generation = vehicle.generation;
      if (generation !== v.generation) {
        const setup = vehicle.soundSetup();
        v.port.postMessage({ type: 'setup', bytes: setup.buffer }, [setup.buffer as ArrayBuffer]);
        v.generation = generation;
      }
      const frame = vehicle.soundFrame();
      v.port.postMessage({ type: 'frame', bytes: frame.buffer }, [frame.buffer as ArrayBuffer]);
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
    this.send({ type: 'snapshot', buffer }, [buffer]);
  }
}
