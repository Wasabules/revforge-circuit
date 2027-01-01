// Le côté page du banc (bench.worker.ts) : la voiture demandée en dernier passe devant, et ce qui est mesuré le reste.
import type { Revforge } from '#revforge';
import type { BodyId, CarPhysics } from '../../cars/physics.ts';
import { carKey, type Changes } from '../../cars/tuning.ts';
import { STOCK } from './fleet.ts';
import type { Figures } from './measure.ts';

export interface BenchRequest {
  key: string;
  body: BodyId;
  engine: string;
  tuning: Changes;
}
export interface BenchAnswer {
  key: string;
  physics?: CarPhysics;
  figures?: Figures;
  error?: string;
}

export class Bench {
  private worker: Worker | null = null;
  /** Les voitures d'origine sont mesurées d'avance. */
  private readonly known = new Map<string, Figures>(Object.entries(STOCK).map(([id, f]) => [carKey(id), f]));
  private asked: BenchRequest | null = null;
  private busy = false;
  /** La dernière demande, tant que le banc est pris. */
  private waiting: BenchRequest | null = null;

  constructor(
    private readonly library: Revforge,
    /** Une réponse : la physique d'abord, la fiche ensuite, ou une erreur. */
    private readonly answer: (request: BenchRequest, a: BenchAnswer) => void,
  ) {}

  figures(engine: string, tuning?: Changes): Figures | undefined {
    return this.known.get(carKey(engine, tuning));
  }

  /** Mesure cette voiture, si ce n'est pas déjà fait. */
  ask(body: BodyId, engine: string, tuning: Changes = {}): void {
    const key = carKey(engine, tuning);
    if (this.known.has(key) || this.asked?.key === key) {
      this.waiting = null;
      return;
    }
    const request: BenchRequest = { key, body, engine, tuning: { ...tuning } };
    if (this.busy) this.waiting = request;
    else this.run(request);
  }

  private run(request: BenchRequest): void {
    if (!this.worker) {
      this.worker = new Worker(new URL('./bench.worker.ts', import.meta.url), { type: 'module' });
      this.worker.postMessage({ module: this.library.module });
      this.worker.onmessage = ({ data }: MessageEvent<BenchAnswer>) => this.receive(data);
      this.worker.onerror = (e) => this.receive({ key: this.asked?.key ?? '', error: e.message || 'worker' });
    }
    this.busy = true;
    this.asked = request;
    this.worker.postMessage(request);
  }

  private receive(a: BenchAnswer): void {
    const request = this.asked;
    if (!request) return;
    if (a.figures) this.known.set(a.key, a.figures);
    if (a.figures || a.error) {
      this.busy = false;
      this.asked = null;
      const { waiting } = this;
      this.waiting = null;
      if (waiting) this.run(waiting);
    }
    this.answer(request, a);
  }
}
