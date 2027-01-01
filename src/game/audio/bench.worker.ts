// Ce que coûte une voix entière sur cet appareil, mesuré hors de la page et du fil du son : une voiture lancée, rendue par petites salves, dont on garde la
// plus rapide. Une page qui se charge prend des cœurs, et un processeur met un instant à prendre sa vitesse. Une demi-seconde de calcul sur un téléphone.
import { Revforge } from '#revforge';

const RATE = 48000, BLOCK = 128, BURST = 0.15, BURSTS = 8, PAUSE_MS = 120;

onmessage = async ({ data }: MessageEvent<WebAssembly.Module>) => {
  const lib = new Revforge(data), ground = lib.createFlatTerrain(), car = lib.createVehicle({ preset: 'hot_hatch_turbo' }), voice = lib.createSound({ sampleRate: RATE });
  const roll = (): void => car.stepAlone(1 / 120, { steeringWheelRad: 0, throttle: 0.6, brake: 0 }, ground);
  for (let i = 0; i < 360; i++) roll();
  voice.setListenerPose({ position: [-6, 1, 1.5], forward: [1, 0, 0], up: [0, 0, 1], seconds: 0 });
  let best = Infinity;
  for (let k = 0; k < BURSTS; k++) {
    roll();
    voice.pushVehicle(car);
    const blocks = Math.round((BURST * RATE) / BLOCK), from = performance.now();
    for (let b = 0; b < blocks; b++) voice.renderAround(BLOCK);
    // La première prépare le moteur, et le navigateur compile encore.
    if (k > 1) best = Math.min(best, (performance.now() - from) / 1000 / ((blocks * BLOCK) / RATE));
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
  postMessage(best);
};
