// Calcule la ou les réponses d'un tunnel hors de la page, puis s'arrête : quelques dizaines de milliers d'images chacune.
import { echoOf, type Bore, type EchoPlan } from './echo.ts';

onmessage = ({ data }: MessageEvent<{ bore: Bore; rate: number; plan: EchoPlan }>) => {
  const answers = data.plan.at.map((x) => echoOf(data.bore, x, data.rate, data.plan.seconds));
  postMessage(answers, { transfer: answers.flat().map((a) => a.buffer) });
};
