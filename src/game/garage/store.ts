// Les voitures réglées qu'on garde d'une visite à l'autre : ce qui est changé à chaque préréglage, et celles qu'on a nommées. Sans DOM.
import { CAR_ENGINES, presetOf } from '../../cars/library.ts';
import { BODY_IDS, type BodyId } from '../../cars/physics.ts';
import { cleaned, isTuned, type Changes } from '../../cars/tuning.ts';

export interface SavedCar {
  name: string;
  body: BodyId;
  engine: string;
  changes: Changes;
}
export interface Tunings {
  /** Par préréglage, donc par carrosserie et par moteur ; un préréglage tel quel n'y est pas. */
  changes: Record<string, Changes>;
  saved: SavedCar[];
}

const VERSION = 1;
export const NAME_MOST = 32, SAVED_MOST = 40;

export const cleanName = (name: string): string => name.replace(/\s+/g, ' ').trim().slice(0, NAME_MOST);

/** Lit ce qu'on a gardé. Ce qui est abîmé, inconnu ou d'une autre version s'ignore : jamais une erreur. */
export function readTunings(text: string | null): Tunings {
  const out: Tunings = { changes: {}, saved: [] };
  let kept: { version?: unknown; changes?: unknown; saved?: unknown } | null;
  try {
    kept = JSON.parse(text ?? 'null') as typeof kept;
  } catch {
    return out;
  }
  if (typeof kept !== 'object' || kept === null || kept.version !== VERSION) return out;
  const { changes, saved } = kept;
  if (typeof changes === 'object' && changes !== null) for (const body of BODY_IDS) for (const engine of CAR_ENGINES[body]) {
    const own = Object.hasOwn(changes, engine) ? cleaned(presetOf(engine), (changes as Record<string, unknown>)[engine]) : {};
    if (isTuned(own)) out.changes[engine] = own;
  }
  if (Array.isArray(saved)) for (const s of saved as Partial<SavedCar>[]) {
    if (typeof s !== 'object' || s === null || typeof s.name !== 'string' || !BODY_IDS.includes(s.body as BodyId)) continue;
    const body = s.body as BodyId, name = cleanName(s.name);
    if (!name || typeof s.engine !== 'string' || !CAR_ENGINES[body].includes(s.engine)) continue;
    if (out.saved.length < SAVED_MOST && !out.saved.some((o) => o.name === name)) out.saved.push({ name, body, engine: s.engine, changes: cleaned(presetOf(s.engine), s.changes) });
  }
  return out;
}
export const writeTunings = (t: Tunings): string => JSON.stringify({ version: VERSION, changes: t.changes, saved: t.saved });

/** Ce qu'a changé une voiture mise à la place d'une autre, pour tout remettre : le préréglage qu'on regardait, et ce qui était réglé sur le sien. */
export interface Swap {
  engine: string;
  was: string;
  before: Changes;
}
/** Les réglages gardés d'un préréglage ; rien, s'il est tel quel. */
export function tune(t: Tunings, engine: string, changes: Changes): void {
  if (isTuned(changes)) t.changes[engine] = changes;
  else delete t.changes[engine];
}

/** Enregistre une voiture sous ce nom ; le même nom remplace la sienne. */
export function save(t: Tunings, car: SavedCar): boolean {
  const name = cleanName(car.name);
  if (!name) return false;
  const at = t.saved.findIndex((s) => s.name === name);
  if (at < 0 && t.saved.length >= SAVED_MOST) return false;
  t.saved.splice(at < 0 ? t.saved.length : at, at < 0 ? 0 : 1, { ...car, name, changes: { ...car.changes } });
  return true;
}
