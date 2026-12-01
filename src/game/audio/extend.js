// Chargé avant le worklet de la bibliothèque : il enregistre à sa place le même processeur, qui en plus reçoit ses états droit du worker de la
// physique (un port), se tait sans calculer quand sa voiture est trop loin, et signale les détonations qu'il vient de rendre. Le son est celui
// de Revforge, tel quel : rien n'y est ajouté ni retiré.

/** Les blocs (2,7 ms) sur lesquels on mesure, après le lever de pied, et le plus court écart entre deux détonations. */
const WINDOW = 6;
const WARM = 45;
const GAP = 32;
/** Une détonation : le son dépasse d'autant celui qui précède (vérifié face aux pistes sèches de l'échappement, tests/jeu-son.test.ts). */
const RATIO = 1.6;
const RISE = 0.02;
const FALL = 0.08;

/** Reconnaît une détonation dans le son rendu, pied levé : un coup qui dépasse nettement le fond. */
export class PopDetector {
  constructor() {
    this.power = new Float64Array(WINDOW);
    this.at = 0;
    this.sum = 0;
    this.base = 0;
    this.since = 0;
    this.last = GAP;
    this.lift = false;
  }
  /** Un bloc de son ; rend la force du coup (son rapport au fond), ou 0. */
  block(left, right, frames) {
    let p = 0;
    for (let i = 0; i < frames; i++) {
      const v = 0.5 * (left[i] + right[i]);
      p += v * v;
    }
    p /= frames;
    this.sum += p - this.power[this.at];
    this.power[this.at] = p;
    this.at = (this.at + 1) % WINDOW;
    const level = Math.sqrt(Math.max(this.sum, 0) / WINDOW);
    this.last++;
    if (!this.lift) {
      this.since = 0;
      this.base = level;
      return 0;
    }
    this.since++;
    let hit = 0;
    if (this.since > WARM && level > RATIO * this.base && this.last > GAP && level > 1e-4) {
      hit = level / this.base;
      this.last = 0;
    }
    this.base += (level - this.base) * (level > this.base ? RISE : FALL);
    return hit;
  }
}

const register = globalThis.registerProcessor;
if (register) {
  globalThis.registerProcessor = (name, Base) => register.call(globalThis, name, class extends Base {
    constructor(options) {
      super(options);
      this.active = true;
      this.pops = new PopDetector();
      this.peak = 0;
    }
    command(m) {
      if (m.type === 'port') m.port.onmessage = ({ data }) => this.command(data);
      else if (m.type === 'active') this.active = m.active;
      else if (m.type === 'lift') this.pops.lift = m.on;
      else super.command(m);
    }
    process(inputs, outputs) {
      if (!this.active) return true;
      const alive = super.process(inputs, outputs);
      const [left, right] = outputs[0];
      if (right) {
        const hit = this.pops.block(left, right, left.length);
        if (hit > 0) this.port.postMessage({ type: 'pop', ratio: hit });
      }
      return alive;
    }
  });
}
