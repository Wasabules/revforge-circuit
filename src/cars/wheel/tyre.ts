// Le pneu : son profil (flancs bombés, épaules, bande de roulement), d'où viennent son maillage, l'enveloppe que le passage de roue doit
// laisser libre, et les essais.

/** Le profil, du talon intérieur au talon extérieur : (rayon, abscisse sur l'axe, vers le dehors). */
export function tyreProfile(radius: number, width: number, rim: number, points = 9): [number, number][] {
  const h = radius - rim;
  const w = width / 2;
  // Une moitié, du milieu de la bande au talon.
  const half: [number, number][] = [
    [radius, 0],
    [radius - 0.0008, 0.45 * w],
    [radius - 0.003, 0.68 * w],
    [radius - 0.0065, 0.8 * w],
    [radius - 0.014, 0.895 * w],
    [radius - 0.026, 0.955 * w],
    [radius - 0.3 * h, 0.988 * w],
    [radius - 0.48 * h, w],
    [radius - 0.66 * h, 0.985 * w],
    [radius - 0.82 * h, 0.94 * w],
    [radius - 0.93 * h, 0.885 * w],
    [rim - 0.004, 0.84 * w],
  ];
  const keepEvery = points >= 9 ? half : half.filter((_, k) => k === 0 || k === 3 || k === 5 || k === 7 || k === 11);
  const left = keepEvery.slice(1).reverse().map(([r, a]) => [r, -a] as [number, number]);
  return [...left, ...keepEvery];
}

/** Le rayon du pneu à l'abscisse a (0 hors de lui) : ce qui dit si un point est dans le pneu. */
export function tyreRadiusAt(radius: number, width: number, rim: number): (a: number) => number {
  const p = tyreProfile(radius, width, rim).filter(([, a]) => a >= 0);
  // La moitié, du milieu vers le flanc : on garde le plus grand rayon à chaque abscisse.
  const max = width / 2;
  return (a) => {
    const t = Math.abs(a);
    if (t > max) return 0;
    for (let k = 1; k < p.length; k++) {
      if (t <= p[k][1]) return p[k - 1][0] + ((p[k][0] - p[k - 1][0]) * (t - p[k - 1][1])) / (p[k][1] - p[k - 1][1]);
    }
    return 0;
  };
}
