// Les constructions longues, par étapes : la page garde la main entre deux, l'accueil continue de tourner.

/** Rend la main à la page entre deux étapes d'une construction. */
export const breathe = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** D'un coup : les essais, ce qui est court. */
export function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) {
    const s = steps.next();
    if (s.done) return s.value;
  }
}

/** Les étapes s'enchaînent tant qu'elles tiennent dans `budget` (ms), puis la page reprend la main. */
export async function sliced<T>(steps: Generator<void, T>, budget = 12): Promise<T> {
  for (;;) {
    const end = performance.now() + budget;
    for (;;) {
      const s = steps.next();
      if (s.done) return s.value;
      if (performance.now() > end) break;
    }
    await breathe();
  }
}
