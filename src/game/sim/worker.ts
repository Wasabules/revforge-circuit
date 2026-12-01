// La physique dans un worker : une image longue à dessiner, ou un chargement, ne la retarde pas, ni le son qu'elle nourrit.
import { Runner } from './runner.ts';
import type { ToSim } from './protocol.ts';

const runner = new Runner((message, transfer) => postMessage(message, { transfer: transfer ?? [] }));
onmessage = ({ data }: MessageEvent<ToSim>) => void runner.receive(data);
const loop = (): void => {
  runner.tick();
  setTimeout(loop, 1);
};
loop();
