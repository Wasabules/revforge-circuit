// La cadence : pas plus de deux images d'avance à la carte graphique, une limite si on en veut une, et l'échelle de rendu qui tient le temps voulu.
//
// Une carte débordée ne rend pas des images longues une à une : sans frein, elle en laisse passer vingt, puis se fige un quart de seconde. On ne lui
// en donne donc jamais une troisième tant que la première n'est pas finie (une barrière par image, `fenceSync`).

/** Le temps que met la carte à chaque image, d'après l'instant de sa commande et celui où l'on constate qu'elle est finie. */
export class GpuTimes {
  private readonly pending: { sync: WebGLSync; at: number }[] = [];
  private lastDone = 0;
  /** La moyenne glissante (ms), et combien d'images l'ont faite. */
  ms = 0;
  count = 0;
  /** On regarde souvent : à chaque battement de l'écran, une image finie tôt paraîtrait en avoir pris tout le temps. */
  private timer = 0;
  private readonly look = (): void => {
    this.timer = 0;
    this.poll();
    if (this.pending.length) this.timer = window.setTimeout(this.look, 1);
  };

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Les images commandées qui ne sont pas finies. */
  get waiting(): number {
    this.poll();
    return this.pending.length;
  }

  submitted(): void {
    const { gl } = this;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) return;
    this.pending.push({ sync, at: performance.now() });
    gl.flush();
    if (!this.timer) this.timer = window.setTimeout(this.look, 1);
  }

  poll(): void {
    const { gl } = this;
    while (this.pending.length) {
      const first = this.pending[0];
      const state = gl.clientWaitSync(first.sync, 0, 0);
      if (state === gl.TIMEOUT_EXPIRED) return;
      gl.deleteSync(first.sync);
      this.pending.shift();
      const now = performance.now();
      const ms = now - Math.max(first.at, this.lastDone);
      this.lastDone = now;
      this.ms += (ms - this.ms) * (this.count < 8 ? 1 / (this.count + 1) : 0.06);
      this.count++;
    }
  }

  clear(): void {
    for (const p of this.pending) this.gl.deleteSync(p.sync);
    this.pending.length = 0;
    clearTimeout(this.timer);
    this.timer = 0;
    this.ms = this.count = this.lastDone = 0;
  }
}

/** La limite de cadence : vrai quand l'image de cet instant est due. */
export class RateLimit {
  private next = 0;
  due(now: number, fps: number): boolean {
    if (fps <= 0) {
      this.next = 0;
      return true;
    }
    const period = 1000 / fps;
    // Deux millisecondes d'avance : l'horloge de l'écran n'est pas exactement la nôtre.
    if (now < this.next - 2) return false;
    this.next = Math.max(this.next + period, now - period + 2);
    if (this.next < now) this.next = now + period - 2;
    return true;
  }
}

/**
 * L'échelle de rendu qui tient la cadence. Elle baisse quand les images arrivent en retard et que c'est bien la carte graphique qui traîne ; elle
 * remonte quand celle-ci a de la marge, ou, de loin en loin, pour voir (une puce intégrée ralentit d'elle-même quand rien ne presse : son temps par
 * image ne dit alors plus rien). Un essai qui échoue espace le suivant.
 */
export class DynamicScale {
  /** La part de l'échelle choisie (1 : toute). */
  share = 1;
  private interval = 0;
  private gpu = 0;
  private n = 0;
  private calm = 0;
  private patience = 3;
  private raised = false;

  constructor(private readonly window = 30) {}

  /** Une image, `interval` ms après la précédente, qui a pris `gpu` ms à la carte ; vrai si la part change. `floor` : la plus petite permise. */
  frame(interval: number, gpu: number, budget: number, floor: number): boolean {
    this.interval += Math.min(interval, 6 * budget);
    this.gpu += Math.min(gpu, 6 * budget);
    if (++this.n < this.window) return false;
    const mean = this.interval / this.n, cost = this.gpu / this.n;
    this.interval = this.gpu = this.n = 0;
    if (mean > 1.1 * budget) {
      this.calm = 0;
      // Une image qui déborde à peine attend le battement suivant : on la compare au temps voulu, pas à celui qu'elle a fini par prendre.
      if (this.share <= floor || cost < 0.8 * budget) return false;
      if (this.raised) this.patience = Math.min(2 * this.patience, 60);
      this.raised = false;
      // Le coût va comme les pixels, donc comme le carré de l'échelle, moins ce qui n'en dépend pas.
      this.share = Math.max(floor, this.share * Math.min(0.95, Math.max(0.72, Math.sqrt((0.92 * budget) / cost))));
      return true;
    }
    if (this.share >= 1) return false;
    this.calm++;
    const room = cost < 0.72 * budget;
    if (this.calm < (room ? this.patience : 5 * this.patience)) return false;
    this.calm = 0;
    this.raised = true;
    this.share = Math.min(1, this.share * (room ? Math.min(1.1, Math.sqrt((0.86 * budget) / Math.max(cost, 1))) : 1.05));
    return true;
  }

  reset(): void {
    this.share = 1;
    this.interval = this.gpu = this.n = this.calm = 0;
    this.patience = 3;
    this.raised = false;
  }
}
