// La musique : les pistes séparées d'un morceau, jouées par tranches de quatre mesures que l'on enchaîne, mélange et reprend sur une barre de mesure
// (score.ts dit quoi, scripts/musique.py prépare les tranches). Seules les tranches qui servent sont décodées : quelques mégaoctets, pas un demi-giga.
import { BAR, BEAT, DROP, LAYERS, SONG, after, blendOf, hit, type Blend, type Drive, type Layer, type Scene } from './score.ts';

const PACKS = import.meta.glob<string>('../music/bloc-*.bin', { query: '?url', import: 'default', eager: true });
const urlOf = (block: number): string | undefined => PACKS[`../music/bloc-${String(block).padStart(3, '0')}.bin`];

/** Une attaque part jusqu'à 18 ms avant sa barre : une tranche s'ouvre un peu plus tôt, en quelques millisecondes (s). */
const LEAD = 0.024, JOIN = 0.006;
/** Ce que laisse traîner chaque couche quand le morceau saute (s) : un coup s'arrête net, une nappe s'éteint. */
const TAIL: Record<Layer, number> = { drums: 0.006, bass: 0.012, keys: 0.25, pad: 0.25 };
/** De quoi tenir une page qui peine, ou cachée : la tranche suivante se pose au moins ce temps avant son tour (s). */
const AHEAD = 2.5;
/** Ce que la musique a de moins que le moteur, au volume d'origine. */
const LEVEL = 0.4;

interface Part { buffer: AudioBuffer; layer: Layer }
interface Laid { bar: number; at: number; end: number; from: number; voices: { source: AudioBufferSourceNode; gain: GainNode; layer: Layer }[] }

/** Ce qu'on entend à cet instant : le temps du morceau, la force du dernier coup (0 à 1), qui s'éteint, et combien on entend la batterie (0 à 1). */
export interface Heard { beat: number; pulse: number; share: number }

export class Music {
  private readonly packs = new Map<number, Promise<Map<number, { layer: Layer; data: ArrayBuffer }[]>>>();
  private readonly parts = new Map<number, Promise<Part[]>>();
  private readonly ready = new Map<number, Part[]>();
  private laid: Laid[] = [];
  private readonly layers: Record<Layer, GainNode>;
  private readonly hats: BiquadFilterNode;
  private readonly low: BiquadFilterNode;
  private readonly high: BiquadFilterNode;
  private readonly level: GainNode;
  private readonly out: GainNode;
  private scene: Scene = 'home';
  private drive: Drive = { speed: 0, wild: 0 };
  private volume = 1;
  private resting = false;
  /** La musique pendant une partie : le joueur peut n'en vouloir qu'à l'accueil. */
  private racing = true;
  private pushing = false;
  private serial = 0;
  private timer = 0;
  private followed = 0;

  constructor(private readonly context: AudioContext, to: AudioNode) {
    const filter = (type: BiquadFilterType, hz: number): BiquadFilterNode => {
      const f = context.createBiquadFilter();
      f.type = type;
      f.frequency.value = hz;
      f.Q.value = 0.6;
      return f;
    };
    this.hats = filter('highpass', 20);
    this.low = filter('highpass', 20);
    this.high = filter('lowpass', 20000);
    this.level = context.createGain();
    this.out = context.createGain();
    this.out.gain.value = 0;
    this.layers = Object.fromEntries(LAYERS.map((k) => {
      const g = context.createGain();
      g.connect(k === 'drums' ? this.hats : this.low);
      return [k, g];
    })) as Record<Layer, GainNode>;
    this.hats.connect(this.low).connect(this.high).connect(this.level).connect(this.out).connect(to);
  }

  // ── Les tranches ──

  private pack(block: number): Promise<Map<number, { layer: Layer; data: ArrayBuffer }[]>> {
    let p = this.packs.get(block);
    if (!p) {
      p = (async () => {
        const url = urlOf(block), slices = new Map<number, { layer: Layer; data: ArrayBuffer }[]>();
        if (!url) return slices;
        const answer = await fetch(url);
        if (!answer.ok) throw new Error(`musique : ${answer.status}`);
        const data = await answer.arrayBuffer(), v = new DataView(data), n = v.getUint32(0, true);
        for (let k = 0, at = 4 + 12 * n; k < n; k++) {
          const o = 4 + 12 * k, bar = v.getUint32(o + 4, true), size = v.getUint32(o + 8, true);
          if (!slices.has(bar)) slices.set(bar, []);
          slices.get(bar)!.push({ layer: LAYERS[v.getUint32(o, true)], data: data.slice(at, at + size) });
          at += size;
        }
        return slices;
      })();
      // Un réseau qui lâche : on redemandera.
      p.catch(() => this.packs.delete(block));
      this.packs.set(block, p);
    }
    return p;
  }

  /** Décode la tranche qui commence à cette mesure. */
  prepare(bar: number): Promise<Part[]> {
    let p = this.parts.get(bar);
    if (!p) {
      p = this.pack(Math.floor(bar / SONG.block) * SONG.block).then((slices) => Promise.all((slices.get(bar) ?? []).map(async ({ layer, data }) => ({ layer, buffer: await this.context.decodeAudioData(data.slice(0)) }))));
      p.then((parts) => this.ready.set(bar, parts), () => this.parts.delete(bar));
      this.parts.set(bar, p);
    }
    return p;
  }
  /** Les tranches passées rendent leur mémoire. */
  private forget(keep: readonly number[]): void {
    for (const bar of [...this.parts.keys()]) if (this.ready.has(bar) && !keep.includes(bar)) {
      this.parts.delete(bar);
      this.ready.delete(bar);
    }
  }

  // ── Le jeu ──

  get playing(): boolean {
    return this.laid.length > 0;
  }
  /** Le tampon ne se lit qu'à l'échantillon : entre deux, le navigateur interpolerait, et ternirait le son. */
  private grid(seconds: number): number {
    const { sampleRate } = this.context;
    return Math.round(seconds * sampleRate) / sampleRate;
  }

  /** Pose une tranche : sa mesure `bar` tombe à `at` ; on y entre à `from` (mesures après son début). */
  private lay(bar: number, at: number, from = 0): void {
    const { context } = this, bars = SONG.slice - from, end = this.grid(at + bars * BAR), open = at - LEAD;
    const voices = (this.ready.get(bar) ?? []).map(({ buffer, layer }) => {
      const source = context.createBufferSource(), gain = context.createGain();
      source.buffer = buffer;
      gain.gain.setValueAtTime(0, 0);
      gain.gain.setValueAtTime(0, open);
      gain.gain.linearRampToValueAtTime(1, open + JOIN);
      source.connect(gain).connect(this.layers[layer]);
      source.start(Math.max(open, context.currentTime), this.grid(SONG.before / SONG.rate + from * BAR - LEAD) + Math.max(0, context.currentTime - open));
      source.onended = () => gain.disconnect();
      return { source, gain, layer };
    });
    this.laid.push({ bar, at, end, from, voices });
  }
  /** Ferme une tranche à `at` : la même musique continue (`soft` à faux), ou une autre prend la suite et chaque couche s'éteint à sa façon. */
  private close(l: Laid, at: number, cut: boolean): void {
    l.end = Math.min(l.end, at);
    for (const { source, gain, layer } of l.voices) {
      const open = at - LEAD, tail = cut ? TAIL[layer] : JOIN;
      gain.gain.setValueAtTime(1, open);
      gain.gain.linearRampToValueAtTime(0, open + tail);
      source.stop(open + tail + 0.01);
    }
  }

  /** Commence, ou saute, à cette mesure : sur la prochaine barre, dès que la tranche est prête. Rend l'heure où elle tombe (s du contexte). */
  async jump(bar: number, soon = 0.12): Promise<number> {
    const id = ++this.serial;
    await this.prepare(bar);
    if (id !== this.serial) return 0;
    const now = this.context.currentTime + soon, here = this.laid.find((l) => now >= l.at && now < l.end);
    // Rien ne joue : tout de suite.
    const at = this.grid(here ? here.at + Math.ceil((now - here.at) / BAR) * BAR : now + LEAD);
    for (const l of this.laid) {
      if (l.at >= at - 1e-3) {
        for (const v of l.voices) v.source.stop();
        l.end = l.at;
      } else if (l.end > at - 1e-3) this.close(l, at, true);
    }
    this.laid = this.laid.filter((l) => l.end > l.at);
    this.lay(bar, at);
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 200);
    this.tick();
    return at;
  }

  private tick(): void {
    const now = this.context.currentTime, last = this.laid[this.laid.length - 1];
    if (!last) return;
    const next = after(last.bar, this.scene);
    void this.prepare(next).catch((error: unknown) => console.warn(error));
    if (last.end - now < AHEAD && this.ready.has(next)) {
      this.close(last, last.end, next !== last.bar + SONG.slice);
      this.lay(next, last.end);
    }
    this.laid = this.laid.filter((l, k) => l.end > now - 1 || k === this.laid.length - 1);
    // Plus rien à jouer, le réseau a tardé : on reprend dès que la suite est là.
    if (last.end < now && this.ready.has(next) && this.laid[this.laid.length - 1] === last) void this.jump(next);
    this.forget([...this.laid.map((l) => l.bar), next, ...this.held]);
  }
  /** Des tranches à garder prêtes, pour y sauter. */
  private held: number[] = [];
  hold(...bars: number[]): Promise<unknown> {
    this.held = bars;
    return Promise.all(bars.map((b) => this.prepare(b)));
  }

  /** Où en est le morceau (temps) ; avant qu'il ne commence, ce qu'il en manque. */
  get beat(): number {
    const l = this.laid[this.laid.length - 1], { context } = this;
    return l ? (l.bar + l.from) * SONG.beats + (context.currentTime - (context.outputLatency || context.baseLatency || 0) - l.at) / BEAT : 0;
  }
  /** Attend que ce qui est posé à `at` s'entende, `most` millisecondes au plus : une sortie qui cale ne retient personne. */
  async until(at: number, most = 3000): Promise<void> {
    const { context } = this, from = performance.now();
    while (context.currentTime - (context.outputLatency || 0) < at && performance.now() - from < most) await new Promise((r) => requestAnimationFrame(r));
  }

  /** Ce qui sort du haut-parleur en ce moment ; nul si rien ne joue. */
  heard(): Heard | null {
    const { context } = this, now = context.currentTime - (context.outputLatency || context.baseLatency || 0);
    const l = this.laid.find((o) => now >= o.at && now < o.end);
    if (!l) return null;
    const beat = (l.bar + l.from) * SONG.beats + (now - l.at) / BEAT;
    const share = this.audible * Math.min(1, this.blend.layers.drums);
    return { beat, pulse: share * hit(beat) * Math.exp(-((beat % 1) * BEAT) / 0.13), share };
  }

  // ── Ce qu'on en entend ──

  private get audible(): number {
    return this.resting || this.blend.level === 0 ? 0 : Math.min(1, 2 * this.volume);
  }
  private get blend(): Blend {
    const b = blendOf(this.scene, this.drive);
    return this.racing || (this.scene !== 'race' && this.scene !== 'pause') ? b : { ...b, level: 0 };
  }
  setRacing(on: boolean): void {
    this.racing = on;
    this.apply(0.3);
  }
  setVolume(volume: number): void {
    this.volume = volume;
    this.open();
  }
  /** La page est cachée, ou le joueur a coupé le son. */
  rest(resting: boolean): void {
    this.resting = resting;
    this.open();
  }
  private open(): void {
    this.out.gain.setTargetAtTime(this.resting ? 0 : LEVEL * this.volume ** 1.6, this.context.currentTime, 0.12);
  }

  /** L'écran change : les couches et les filtres passent à son mélange, au temps suivant. */
  enter(scene: Scene, seconds = 0.35): void {
    this.scene = scene;
    this.apply(seconds);
  }
  /** Pendant une partie, la voiture mène la musique. */
  follow(drive: Drive): void {
    this.drive = drive;
    // Dix fois par seconde suffisent.
    const now = performance.now();
    if (this.scene !== 'race' || now - this.followed < 100) return;
    this.followed = now;
    this.apply(0.5);
  }
  /** Un coup de gaz, à l'accueil : la musique se vide par le bas tant qu'on tient, et tout retombe sur le temps d'après. */
  push(on: boolean): void {
    if (this.pushing === on) return;
    this.pushing = on;
    const { frequency } = this.low, now = this.context.currentTime;
    if (on) {
      frequency.cancelScheduledValues(now);
      frequency.setTargetAtTime(520, now, 1.1);
      this.level.gain.setTargetAtTime(this.blend.level * 0.72, now, 0.6);
    } else {
      const at = this.nextBeat();
      frequency.cancelScheduledValues(now);
      frequency.setTargetAtTime(this.blend.low, at, 0.012);
      this.level.gain.setTargetAtTime(this.blend.level, at, 0.012);
    }
  }
  private nextBeat(): number {
    const now = this.context.currentTime + 0.02, l = this.laid.find((o) => now >= o.at && now < o.end);
    return l ? l.at + Math.ceil((now - l.at) / BEAT) * BEAT - LEAD : now;
  }
  private apply(seconds: number): void {
    const b = this.blend, now = this.context.currentTime;
    const go = (p: AudioParam, v: number, t = seconds): void => {
      p.cancelScheduledValues(now);
      p.setTargetAtTime(v, now, t);
    };
    for (const k of LAYERS) go(this.layers[k].gain, b.layers[k]);
    go(this.hats.frequency, b.hats);
    go(this.high.frequency, b.high);
    if (this.pushing) return;
    go(this.level.gain, b.level);
    go(this.low.frequency, b.low);
  }
  /** Tout de suite, sans glisser : avant le premier son. */
  set(scene: Scene): void {
    this.scene = scene;
    const b = this.blend;
    for (const k of LAYERS) this.layers[k].gain.value = b.layers[k];
    this.hats.frequency.value = b.hats;
    this.high.frequency.value = b.high;
    this.low.frequency.value = b.low;
    this.level.gain.value = b.level;
  }

  /** Une montée, puis un choc sourd à l'heure `at` : l'entrée en piste. Un souffle qui s'ouvre et une note qui tombe, calculés ici. */
  launch(at: number): void {
    const { context } = this, now = context.currentTime, from = Math.max(now, at - 2 * BAR), rate = context.sampleRate;
    const noise = context.createBuffer(1, Math.ceil(rate * 2), rate), x = noise.getChannelData(0);
    for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;
    const air = context.createBufferSource(), band = context.createBiquadFilter(), g = context.createGain();
    air.buffer = noise;
    air.loop = true;
    band.type = 'bandpass';
    band.Q.value = 1.4;
    band.frequency.setValueAtTime(300, from);
    band.frequency.exponentialRampToValueAtTime(7000, at);
    g.gain.setValueAtTime(0.0001, from);
    g.gain.exponentialRampToValueAtTime(0.16, at - 0.03);
    g.gain.linearRampToValueAtTime(0, at);
    air.connect(band).connect(g).connect(this.out);
    air.start(from);
    air.stop(at + 0.05);
    const sub = context.createOscillator(), thump = context.createGain();
    sub.frequency.setValueAtTime(92, at - LEAD);
    sub.frequency.exponentialRampToValueAtTime(36, at + 0.5);
    thump.gain.setValueAtTime(0, at - LEAD);
    thump.gain.linearRampToValueAtTime(0.55, at - LEAD + 0.004);
    thump.gain.setTargetAtTime(0, at, 0.22);
    sub.connect(thump).connect(this.out);
    sub.start(at - LEAD);
    sub.stop(at + 1.6);
  }
}

/** Les mesures où la batterie entre ou revient : une vague de lumière y traverse le tunnel. */
export const SWEEPS: readonly number[] = [DROP, 32, 48, 64, 80, 112, 128];
