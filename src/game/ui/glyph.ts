// La silhouette d'un véhicule sur sa carte, d'une seule teinte (celle du texte) : les vitres, les jours et le tour des roues sont le fond qui paraît.
// Les tracés sont ceux de Revforge (`shapes.ts`). Une petite machine est grossie un peu, sans rattraper les autres.
import type { BodyId } from '../../cars/physics.ts';
import { SHAPES, outlineOf, smooth, spokesOf, wheelRadii, type Limb, type Vertex } from './shapes.ts';

const LENGTH = Math.max(...Object.values(SHAPES).map((s) => s.length)), HEIGHT = 1.75, MARGIN = 0.06;
const WIDTH = LENGTH + 2 * MARGIN, TALL = HEIGHT + 2 * MARGIN;
const done = new Map<string, string>();

/** Le dessin, en SVG : des nombres et des noms de classe, rien qui vienne de l'utilisateur. */
export function glyph(body: BodyId, rimInch: number): string {
  const key = `${body} ${rimInch}`, known = done.get(key);
  if (known) return known;
  const shape = SHAPES[body], open = shape.open, size = wheelRadii(shape, rimInch);
  const zoom = Math.min(1.45, Math.sqrt(LENGTH / shape.length), HEIGHT / (open?.top ?? shape.height));
  const closed = (parts: Vertex[][]): string => parts.map((p) => smooth(p)).join(''), lines = (parts: Vertex[][]): string => parts.map((p) => smooth(p, 0.1, false)).join('');
  const path = (cls: string, d: string, more = ''): string => (d ? `<path class="${cls}" d="${d}"${more}/>` : '');
  const limbs = (all: Limb[], cls: string, wider = 0): string => all.map((l) => path(cls, lines([l.path]), ` stroke-width="${(l.width + wider).toFixed(3)}"`)).join('');
  const round = (cls: string, r: number, x = 0, y = 0): string => `<circle class="${cls}" cx="${x}" cy="${y}" r="${r.toFixed(4)}"/>`;
  const wheel = (x: number): string => `<g transform="translate(${x} ${size.tyre.toFixed(4)})">${open ? round('hole', size.tyre + 0.03) : ''}${round('body', size.tyre)}${round('hole', size.rim * 0.92)}${shape.rim.disc
    ? round('body', size.rim * 0.72) : `${path('body', spokesOf(shape.rim), ` transform="scale(${size.rim.toFixed(4)})"`)}${round('body', size.rim * 0.22)}`}</g>`;
  const svg = `<svg viewBox="0 0 ${WIDTH.toFixed(3)} ${TALL.toFixed(3)}" aria-hidden="true"><g transform="translate(${(WIDTH / 2 - (shape.length / 2) * zoom).toFixed(3)} ${(TALL - MARGIN).toFixed(3)}) scale(${zoom.toFixed(3)} ${(-zoom).toFixed(3)})">`
    + (open ? limbs(open.struts, 'limb') + path('body', closed(open.panels)) + path('body faint', closed([open.screen])) : '')
    + path('body', outlineOf(shape, size.tyre)) + path('hole', closed(shape.panes)) + path('seam', lines(shape.seams))
    + path('hole faint', closed([...(shape.headlight ? [shape.headlight] : []), ...(open ? [] : [shape.taillight])]))
    + (open ? open.front.map((p) => path('body edged', closed([p]))).join('') + limbs(open.rider, 'limb around', 0.05) + limbs(open.rider, 'limb') + round('body edged', 0.14, open.helmet[0], open.helmet[1]) : '')
    + wheel(shape.rearAxle) + wheel(shape.rearAxle + shape.wheelbase) + (open ? limbs(open.arms, 'limb') : '') + '</g></svg>';
  done.set(key, svg);
  return svg;
}
