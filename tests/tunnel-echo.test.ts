// Ce que renvoie un tunnel : sa réponse suit ses dimensions, et non un réglage d'effet.
import { expect, test } from 'vitest';
import { AWAY, NEAR, boreOf, echoOf, lowpass, reverberant, sends } from '../src/game/audio/echo.ts';

const RATE = 48000, bore = boreOf(7.4, 5.5);
const db = (e: number): number => 10 * Math.log10(e);
const energy = (x: Float32Array, a = 0, b = x.length): number => {
  let e = 0;
  for (let i = a; i < b; i++) e += x[i] * x[i];
  return e;
};
/** Le temps de réverbération, de la décroissance entre −5 et −25 dB (l'énergie qui reste, Schroeder). */
function reverberation(x: Float32Array): number {
  const left = new Float64Array(x.length + 1);
  for (let i = x.length - 1; i >= 0; i--) left[i] = left[i + 1] + x[i] * x[i];
  const when = (level: number): number => left.findIndex((e) => db(e / left[0]) < level) / RATE;
  return 3 * (when(-25) - when(-5));
}

test('le rectangle a l\'aire et le tour de la voûte', () => {
  expect(bore.width * bore.height).toBeCloseTo((Math.PI / 2) * 7.4 * 5.5, 6);
  expect(bore.width).toBeGreaterThan(bore.height);
});

test('la réponse a le niveau, la durée et la largeur d\'un tunnel', () => {
  for (const x of [NEAR, AWAY]) {
    const [left, right] = echoOf(bore, x, RATE, 3.4);
    expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
    // Ramenée à 1 dans la bande du calcul : la part d'un bruit blanc d'énergie 1 qui y passe.
    const low = left.slice(), high = left.slice(), white = new Float32Array(left.length), deep = white.slice();
    white[0] = deep[0] = 1;
    for (const [signal, hz] of [[low, 600], [high, 1500], [deep, 600], [white, 1500]] as const) lowpass(signal, hz, RATE);
    const band = (a: Float32Array, b: Float32Array): number => energy(a.map((v, i) => v - b[i]));
    expect(Math.abs(db(band(high, low) / band(white, deep))), `${x} m`).toBeLessThan(2);
    // À dix hertz, des milliers d'échos du même signe s'ajouteraient : la réponse y est plus basse que dans la bande utile.
    const at = (hz: number): number => {
      let c = 0, s = 0;
      left.forEach((v, i) => { c += v * Math.cos((2 * Math.PI * hz * i) / RATE); s += v * Math.sin((2 * Math.PI * hz * i) / RATE); });
      return 20 * Math.log10(Math.hypot(c, s));
    };
    for (const hz of [1, 3, 10]) expect(at(hz), `${hz} Hz`).toBeLessThan(-12);
    // Un tunnel routier de béton garde le son quelques secondes.
    const t = reverberation(left);
    expect(t, `${x} m`).toBeGreaterThan(1.2);
    expect(t, `${x} m`).toBeLessThan(6);
    // Deux oreilles, deux réponses ; et elle finit en silence.
    let both = 0;
    for (let i = RATE / 10; i < left.length; i++) both += left[i] * right[i];
    expect(both / Math.sqrt(energy(left, RATE / 10) * energy(right, RATE / 10)), `${x} m`).toBeLessThan(0.75);
    expect(Math.abs(left[left.length - 1])).toBeLessThan(1e-6);
    if (process.env.ALLURE) console.info(x, 'RT60', t.toFixed(2), 'énergie dB', db(energy(left)).toFixed(1), 'corrélation', (both / Math.sqrt(energy(left, RATE / 10) * energy(right, RATE / 10))).toFixed(2));
  }
}, 30000);

test('le son renvoyé porte bien plus loin que le son direct, et finit par se perdre', () => {
  const back = (x: number): number => db(reverberant(bore, x));
  const fall = back(10) - back(100), direct = 20;
  expect(fall).toBeGreaterThan(3);
  expect(fall).toBeLessThan(direct - 5);
  expect(back(10) - back(450)).toBeGreaterThan(20);
  for (let x = 4; x < 400; x *= 1.1) {
    expect(reverberant(bore, x * 1.1)).toBeLessThan(reverberant(bore, x));
    // Le passage d'une réponse à l'autre ne fait pas de bosse dans ce qu'on entend : la voix en 1/x, et ce qu'on en envoie.
    const level = (d: number): number => Math.hypot(...sends(bore, d));
    expect(Math.abs(20 * Math.log10(level(x * 1.1) / level(x)))).toBeLessThan(2);
  }
});
