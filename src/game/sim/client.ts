// Le côté de l'affichage : il envoie les commandes à la physique (dans son worker, ou dans la page avec `?worker=0`), garde les derniers
// instantanés, et rend l'état interpolé à l'instant de l'image.
import { nlerp } from '../physics/linear.ts';
import { Runner, epoch } from './runner.ts';
import { CAR, CAR_SIZE, HEAD, MAX_CARS, SNAPSHOT_SIZE, WHEEL, carAt, wheelAt, type BestLap, type FromSim, type MapInfo, type ToSim } from './protocol.ts';

/** Le retard d'affichage (s) : deux instantanés, et la gigue du réveil du worker. */
const DELAY = 0.015;

export class SimClient {
  private worker: Worker | null = null;
  private local: Runner | null = null;
  private readonly ring: Float64Array[] = [];
  private offset = NaN;
  private shown = 0;
  /** L'horloge de ce qu'on montre (s) : elle avance du temps que l'image a fait avancer, au ralenti comme en temps réel, et s'arrête avec la partie. */
  clock = 1;
  /** De combien elle vient d'avancer. */
  advanced = 0;
  private readonly q = [0, 0, 0, 1];
  /** L'état interpolé : la même disposition qu'un instantané (sans étincelles ni objets). */
  readonly view = new Float64Array(SNAPSHOT_SIZE);
  onsnapshot: ((a: Float64Array) => void) | null = null;
  onbest: ((best: BestLap, route: number) => void) | null = null;
  private ready: ((ms: number) => void) | null = null;
  private failed: ((error: Error) => void) | null = null;
  /** Combien d'images ont manqué d'instantanés (l'état le plus récent était déjà montré). */
  starved = 0;
  frames = 0;
  /** Le plus long silence de la physique (ms), depuis `resetGaps`, et combien de silences de plus de 20 ms. */
  worstGap = 0;
  gaps = 0;
  /** L'âge de l'état le plus récent à l'image (ms), pour les mesures. */
  age = 0;

  constructor(useWorker = true) {
    if (useWorker) {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }: MessageEvent<FromSim>) => this.receive(data);
      this.worker.onerror = (e) => this.failed?.(new Error(e.message || 'worker'));
    } else this.local = new Runner((message) => this.receive(message));
  }

  get inWorker(): boolean {
    return this.worker !== null;
  }

  send(message: ToSim, transfer: Transferable[] = []): void {
    if (this.worker) this.worker.postMessage(message, transfer);
    else void this.local!.receive(message);
  }

  init(message: Extract<ToSim, { type: 'init' }>): Promise<number> {
    this.forget();
    return new Promise((resolve, reject) => {
      this.ready = resolve;
      this.failed = reject;
      this.send(message);
    });
  }

  private readonly describing = new Map<string, { resolve: (info: MapInfo) => void; reject: (error: Error) => void }>();
  /** Ce que l'accueil dit d'une carte, calculé par la physique. */
  describe(map: Extract<ToSim, { type: 'describe' }>['map']): Promise<MapInfo> {
    return new Promise((resolve, reject) => {
      this.describing.set(map, { resolve, reject });
      this.send({ type: 'describe', map });
    });
  }

  private forget(): void {
    while (this.ring.length) this.recycle(this.ring.pop()!);
    this.offset = NaN;
    this.shown = 0;
  }

  private recycle(a: Float64Array): void {
    this.send({ type: 'recycle', buffer: a.buffer as ArrayBuffer }, [a.buffer as ArrayBuffer]);
  }

  private receive(m: FromSim): void {
    switch (m.type) {
      case 'ready':
        this.ready?.(m.ms);
        this.ready = null;
        break;
      case 'error':
        this.failed?.(new Error(m.message));
        this.failed = null;
        break;
      case 'best': this.onbest?.(m.best, m.route); break;
      case 'described': {
        const wait = this.describing.get(m.map);
        this.describing.delete(m.map);
        if (m.info) wait?.resolve(m.info);
        else wait?.reject(new Error(m.message));
        break;
      }
      case 'snapshot': {
        const a = new Float64Array(m.buffer);
        this.onsnapshot?.(a);
        this.worstGap = Math.max(this.worstGap, a[HEAD.gapMs]);
        if (a[HEAD.gapMs] > 20) this.gaps++;
        // Le temps revient en arrière : une autre partie, les vieux états ne valent plus rien.
        if (this.ring.length && a[HEAD.time] < this.ring[this.ring.length - 1][HEAD.time]) this.forget();
        this.ring.push(a);
        if (this.ring.length > 10) this.recycle(this.ring.shift()!);
        const scale = a[HEAD.scale];
        if (scale > 0) {
          const off = a[HEAD.time] - (a[HEAD.wall] / 1000) * scale;
          if (Number.isNaN(this.offset) || Math.abs(off - this.offset) > 0.05) this.offset = off;
          else this.offset += (off - this.offset) * 0.05;
        } else this.offset = NaN;
        break;
      }
    }
  }

  /** À chaque image : l'état interpolé à maintenant, dans `view`. Rend faux s'il n'y a encore rien. */
  sample(): boolean {
    this.local?.tick();
    const n = this.ring.length;
    if (n === 0) return false;
    this.frames++;
    const last = this.ring[n - 1];
    const scale = last[HEAD.scale] || 0;
    let time = last[HEAD.time];
    if (scale > 0 && !Number.isNaN(this.offset)) {
      const now = this.offset + (epoch() / 1000) * scale;
      this.age = (1000 * (now - last[HEAD.time])) / scale;
      time = now - DELAY * scale;
      if (time > last[HEAD.time]) {
        this.starved++;
        time = last[HEAD.time];
      }
      // Jamais en arrière, sauf au changement de partie.
      if (time < this.shown && this.shown - time < 0.1) time = this.shown;
    }
    // Une autre partie, ou un trou : l'horloge saute, et l'oreille repart de là.
    const since = scale > 0 && this.shown > 0 ? (time - this.shown) / scale : 0;
    this.advanced = since >= 0 && since < 0.5 ? since : 0;
    this.clock += this.shown > 0 && this.advanced === since ? since : 1;
    this.shown = time;
    let k = n - 1;
    while (k > 0 && this.ring[k - 1][HEAD.time] > time) k--;
    const b = this.ring[k], a = k > 0 ? this.ring[k - 1] : b;
    const span = b[HEAD.time] - a[HEAD.time];
    const f = span > 0 ? Math.min(Math.max((time - a[HEAD.time]) / span, 0), 1) : 1;
    this.blend(a, b, f, time);
    return true;
  }

  private blend(a: Float64Array, b: Float64Array, f: number, time: number): void {
    const v = this.view;
    v.set(b.subarray(0, HEAD.scale + 4));
    v[HEAD.time] = time;
    const cars = Math.min(b[HEAD.cars], MAX_CARS);
    for (let k = 0; k < cars; k++) {
      const o = carAt(k);
      // Reposée par le jeu entre les deux : on ne glisse pas d'un endroit à l'autre.
      const g = a[o + CAR.rescues] !== b[o + CAR.rescues] || Math.hypot(a[o] - b[o], a[o + 1] - b[o + 1], a[o + 2] - b[o + 2]) > 4 ? 1 : f;
      for (let i = 0; i < CAR_SIZE; i++) v[o + i] = a[o + i] + (b[o + i] - a[o + i]) * g;
      nlerp(this.q, a, o + CAR.orientation, b, o + CAR.orientation, g);
      for (let i = 0; i < 4; i++) v[o + CAR.orientation + i] = this.q[i];
      for (const i of [CAR.gear, CAR.gears, CAR.flags, CAR.selector, CAR.aids, CAR.reversing, CAR.manual, CAR.rescues, CAR.foot, CAR.fallen, CAR.held]) v[o + i] = b[o + i];
      for (let i = 0; i < 4; i++) {
        const p = wheelAt(k, i);
        for (const j of [WHEEL.contact, WHEEL.surface]) v[p + j] = b[p + j];
        // L'angle de rotation suit la vitesse de la roue depuis le dernier état : un tour de compteur n'y change rien.
        v[p + WHEEL.spin] = a[p + WHEEL.spin] + a[p + WHEEL.omega] * (time - a[HEAD.time]);
      }
    }
  }

  close(): void {
    this.worker?.terminate();
    this.worker = null;
    this.local?.stop();
  }
}
