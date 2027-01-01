// Calcule les deux réponses d'un tunnel hors de la page, puis s'arrête : quelques dizaines de milliers d'images chacune.
import { AWAY, NEAR, TAIL, echoOf, type Bore } from './echo.ts';

onmessage = ({ data }: MessageEvent<{ bore: Bore; rate: number }>) => {
  const answers = [NEAR, AWAY].map((x) => echoOf(data.bore, x, data.rate, TAIL));
  postMessage(answers, { transfer: answers.flat().map((a) => a.buffer) });
};
