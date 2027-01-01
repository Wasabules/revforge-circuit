// La musique : elle tourne sans fin, ses paquets sont entiers, et ce qu'on en entend suit l'écran et la conduite.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AFTER_BREATH, BEAT, BREATH, DROP, END, LAYERS, LOOP, RACE, SONG, after, blendOf, hit, lag, type Scene } from '../src/game/audio/score.ts';
import { ARCH, CRUISE } from '../src/game/sim/convoy.ts';

const SCENES: Scene[] = ['home', 'cars', 'tune', 'maps', 'settings', 'loading', 'race', 'pause'];
const folder = new URL('../src/game/music/', import.meta.url);

describe('le morceau', () => {
  it('tourne sans fin, sans jamais jouer sa fin, et sans sa respiration pendant une partie', () => {
    for (const [scene, from] of [['home', 0], ['race', RACE]] as const) {
      const seen: number[] = [];
      for (let bar: number = from, k = 0; k < 200; k++, bar = after(bar, scene)) {
        expect(bar % SONG.slice).toBe(0);
        expect(bar).toBeLessThan(END);
        seen.push(bar);
      }
      expect(seen.filter((b) => b === LOOP).length).toBeGreaterThan(3);
      expect(seen.some((b) => b >= BREATH && b < AFTER_BREATH)).toBe(scene === 'home');
    }
  });
  it('a chaque tranche dont il a besoin, dans chaque couche, et rien de plus', () => {
    const found = new Set<string>();
    for (const file of readdirSync(folder).filter((f) => f.endsWith('.bin'))) {
      const data = readFileSync(new URL(file, folder)), n = data.readUInt32LE(0);
      let end = 4 + 12 * n;
      for (let k = 0; k < n; k++) {
        const layer = data.readUInt32LE(4 + 12 * k), bar = data.readUInt32LE(8 + 12 * k), size = data.readUInt32LE(12 + 12 * k);
        expect(bar).toBeLessThan(END);
        expect(data.toString('latin1', end, end + 4)).toBe('OggS');
        found.add(`${LAYERS[layer]} ${bar}`);
        end += size;
      }
      expect(end, file).toBe(data.length);
    }
    expect(existsSync(new URL('morceau.json', folder))).toBe(true);
    // La basse et la batterie ne manquent nulle part où elles jouent.
    for (let bar = DROP; bar < BREATH; bar += SONG.slice) for (const layer of ['drums', 'bass']) expect(found.has(`${layer} ${bar}`), `${layer} ${bar}`).toBe(true);
  });
  it('bat la mesure : la grosse caisse sur le premier temps, rien pendant l’ouverture', () => {
    for (let bar = DROP; bar < 76; bar++) for (let beat = 1; beat < 4; beat++) expect(hit(4 * bar)).toBeGreaterThan(hit(4 * bar + beat));
    for (let beat = 0; beat < 16; beat++) expect(hit(beat)).toBe(0);
  });
});

describe('ce qu’on entend', () => {
  it('est fini et borné partout', () => {
    for (const scene of SCENES) for (const speed of [0, 10, 30, 90]) for (const wild of [0, 1]) {
      const b = blendOf(scene, { speed, wild });
      for (const v of [...Object.values(b.layers), b.level]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(2);
      }
      expect(b.low).toBeLessThan(b.high);
    }
  });
  it('en piste, la batterie et les aigus montent avec l’allure, sans jamais redescendre', () => {
    let last = blendOf('race', { speed: 0, wild: 0 });
    for (let speed = 1; speed < 80; speed++) {
      const b = blendOf('race', { speed, wild: 0 });
      expect(b.layers.drums).toBeGreaterThanOrEqual(last.layers.drums);
      expect(b.high).toBeGreaterThanOrEqual(last.high);
      last = b;
    }
  });
  it('se fait plus discret en pause et dans les réglages qu’à l’accueil', () => {
    for (const scene of ['pause', 'settings'] as const) {
      expect(blendOf(scene).level).toBeLessThan(blendOf('home').level);
      expect(blendOf(scene).high).toBeLessThan(1000);
    }
  });
});

describe('le tunnel au tempo', () => {
  it('passe un arceau par temps, moins de trois par seconde', () => {
    expect(CRUISE * BEAT).toBeCloseTo(ARCH, 9);
    expect(CRUISE / ARCH).toBeLessThan(3);
  });
  it('se recale par le plus court chemin', () => {
    expect(lag(8.25, 8.25)).toBe(0);
    expect(lag(8.1, 7.9)).toBeCloseTo(0.2, 9);
    expect(lag(576.05, 3.95)).toBeCloseTo(0.1, 9);
    for (let d = -5; d < 5; d += 0.137) expect(Math.abs(lag(100 + d, 20))).toBeLessThanOrEqual(0.5);
  });
});
