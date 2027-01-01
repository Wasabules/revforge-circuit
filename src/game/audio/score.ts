// La partition : où en est le morceau, ce qui le suit sans fin, et ce qu'on en entend selon l'écran et la conduite. Sans son ni DOM.
//
// Le morceau a seize mesures par bloc : une nappe d'ouverture, cinq blocs pleins, une respiration au clavier, deux blocs, une fin. Sa fin et le début de la
// mesure 32 sont sur le même accord, comme le début de la respiration et celui du bloc qui la suit : on passe de l'un à l'autre sans que rien ne saute.
import song from '../music/morceau.json';

export const SONG = song;
/** Un temps, une mesure (s). */
export const BEAT = 60 / song.bpm, BAR = song.beats * BEAT;
/** Les couches, dans l'ordre des tranches. */
export const LAYERS = ['drums', 'bass', 'keys', 'pad'] as const;
export type Layer = (typeof LAYERS)[number];

/** Les repères du morceau (mesures) : le premier coup de batterie, ce qui se répète, la respiration, et où il finit. */
export const DROP = 16, LOOP = 32, BREATH = 96, AFTER_BREATH = 112, END = 140;
/** Là où une partie commence : un bloc plein, sur un accord d'attente. */
export const RACE = 48;

/** Où l'on est : l'écran, ou la partie. */
export type Scene = 'home' | 'cars' | 'tune' | 'maps' | 'settings' | 'loading' | 'race' | 'pause';

/** La tranche qui suit celle de la mesure `bar` : le morceau tourne sans sa fin, et sans sa respiration pendant une partie. */
export function after(bar: number, scene: Scene): number {
  const next = bar + song.slice;
  if (next >= END) return LOOP;
  return scene === 'race' && next >= BREATH && next < AFTER_BREATH ? AFTER_BREATH : next;
}

/** La force de la batterie au temps `beat` du morceau (0 à 1). */
export const hit = (beat: number): number => Number(song.hits[((Math.floor(beat) % song.hits.length) + song.hits.length) % song.hits.length]) / 9;

/** Ce qu'on entend : le gain de chaque couche, le niveau, et la bande qui passe (Hz) ; `hats` : d'où part la batterie (Hz), 20 pour toute la batterie. */
export interface Blend { layers: Record<Layer, number>; level: number; low: number; high: number; hats: number }

const OPEN = 20000, FULL = 20;
const db = (v: number): number => 10 ** (v / 20);
const blend = (drums: number, bass: number, keys: number, pad: number, level: number, o: Partial<Pick<Blend, 'low' | 'high' | 'hats'>> = {}): Blend =>
  ({ layers: { drums: db(drums), bass: db(bass), keys: db(keys), pad: db(pad) }, level: db(level), low: FULL, high: OPEN, hats: FULL, ...o });

const BLENDS: Record<Exclude<Scene, 'race'>, Blend> = {
  home: blend(0, 0, 0, 2, 0),
  // Devant les véhicules, la place du moteur : la basse s'efface, la batterie s'allège.
  cars: blend(-3, -9, 1, 2, -1, { hats: 180 }),
  tune: blend(-5, -9, 2, 3, -3, { hats: 300 }),
  // Les cartes : le voyage. Plus que le charleston de la batterie, la basse au loin, le clavier et la nappe devant.
  maps: blend(-4, -7, 3, 5, -1, { hats: 2600 }),
  // Les réglages : la pièce d'à côté.
  settings: blend(-2, -1, -2, 0, -4, { high: 420 }),
  loading: blend(-60, -5, 2, 4, -3, { high: 1400 }),
  pause: blend(-3, 0, -3, -2, -7, { high: 300 }),
};

/** Ce que fait la voiture, pendant une partie : sa vitesse (m/s) et si elle est en l'air ou en dérive (0 à 1). */
export interface Drive { speed: number; wild: number }

const ramp = (x: number, a: number, b: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Ce qu'on entend ici. Pendant une partie, la musique suit l'allure : à l'arrêt la basse et le clavier, puis la batterie, entière passé cent à l'heure, et
 * la nappe à fond de train. Elle reste derrière le moteur, qui porte ce qu'il faut entendre pour conduire.
 */
export function blendOf(scene: Scene, drive: Drive = { speed: 0, wild: 0 }): Blend {
  if (scene !== 'race') return BLENDS[scene];
  const go = ramp(drive.speed, 3, 30), flat = ramp(drive.speed, 33, 60);
  return {
    layers: { drums: db(mix(-16, 0, go)), bass: db(mix(-7, -2, go)), keys: db(mix(0, -4, go) + 3 * drive.wild), pad: db(Math.min(4, mix(-3, 4, flat) + 3 * drive.wild)) },
    level: db(-5), low: FULL, high: mix(2600, OPEN, go), hats: mix(500, FULL, go),
  };
}

/** L'écart (temps, −½ à ½) entre le temps qu'on entend et l'arceau qui passe : le tunnel avance d'un arceau par temps. */
export function lag(beat: number, arch: number): number {
  const d = beat - arch;
  return d - Math.round(d);
}
