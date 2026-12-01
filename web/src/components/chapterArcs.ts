/**
 * The soft dotted connections between the stations of a Chapter. They show the
 * order in which the couple was there and never claim a road or a route.
 *
 * One SVG in MapLibre's canvas container, limited to the viewport and a
 * margin. A pan moves it with one `translate`; only a zoom or a pan beyond the
 * margin redraws it, with every curve cut to the visible part. The preview in
 * a Chapter uses the same curves without a map.
 */

export interface ArcPoint {
  x: number;
  y: number;
}

export interface ArcBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Arc bow as a share of the distance between both ends. */
const BOW = 0.18;
/** A curve piece shorter than this is drawn whole. */
const PIECE_PX = 512;
const MAX_DEPTH = 14;
/** Room around the viewport that a pan may use before a redraw. */
const MARGIN_PX = 160;

type Curve = [from: ArcPoint, control: ArcPoint, to: ArcPoint];

/** Every arc bows to the left of its direction: a way back never covers the way out. */
function curve(from: ArcPoint, to: ArcPoint): Curve {
  return [
    from,
    {
      x: (from.x + to.x) / 2 + (to.y - from.y) * BOW,
      y: (from.y + to.y) / 2 - (to.x - from.x) * BOW,
    },
    to,
  ];
}

const middle = (a: ArcPoint, b: ArcPoint): ArcPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

function outside([a, b, c]: Curve, box: ArcBox): boolean {
  return (
    Math.max(a.x, b.x, c.x) < box.left ||
    Math.min(a.x, b.x, c.x) > box.right ||
    Math.max(a.y, b.y, c.y) < box.top ||
    Math.min(a.y, b.y, c.y) > box.bottom
  );
}

const inside = (point: ArcPoint, box: ArcBox) =>
  point.x >= box.left &&
  point.x <= box.right &&
  point.y >= box.top &&
  point.y <= box.bottom;

/** The pieces of a curve that may be visible in the box, in order. */
function visiblePieces(piece: Curve, box: ArcBox, depth = 0): Curve[] {
  if (outside(piece, box)) return [];
  const [a, b, c] = piece;
  if (
    depth >= MAX_DEPTH ||
    piece.every((point) => inside(point, box)) ||
    Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y) <
      PIECE_PX
  )
    return [piece];
  const ab = middle(a, b);
  const bc = middle(b, c);
  const split = middle(ab, bc);
  return [
    ...visiblePieces([a, ab, split], box, depth + 1),
    ...visiblePieces([split, bc, c], box, depth + 1),
  ];
}

const round = (value: number) => Math.round(value * 10) / 10;

/** The connections as one SVG path, cut to what the box can show. */
export function chapterArcPath(
  points: readonly ArcPoint[],
  box: ArcBox,
): { path: string; whole: boolean } {
  const commands: string[] = [];
  let pen: ArcPoint | null = null;
  let starts = 0;
  for (let index = 1; index < points.length; index++) {
    for (const [from, control, to] of visiblePieces(
      curve(points[index - 1], points[index]),
      box,
    )) {
      if (!pen || pen.x !== from.x || pen.y !== from.y) {
        commands.push(`M${round(from.x)} ${round(from.y)}`);
        starts++;
      }
      commands.push(
        `Q${round(control.x)} ${round(control.y)} ${round(to.x)} ${round(to.y)}`,
      );
      pen = to;
    }
  }
  return { path: commands.join(''), whole: starts === 1 };
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string>,
) {
  const element = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attributes))
    element.setAttribute(key, value);
  return element;
}

let maskCount = 0;

/** What the overlay needs of the map. */
export interface ArcMap {
  getZoom(): number;
  project(point: [number, number]): ArcPoint;
  getCanvasContainer(): HTMLElement;
  getCanvas(): HTMLElement;
}

export class ChapterArcs {
  readonly element: HTMLElement;
  private readonly group: SVGGElement;
  private readonly mask: string;
  private readonly paths: SVGPathElement[];
  private points: [number, number][] = [];
  private zoom = Number.NaN;
  private anchor: ArcPoint = { x: 0, y: 0 };
  private size = { width: 0, height: 0 };
  private whole = false;

  constructor(private readonly map: ArcMap) {
    const id = `chapter-arcs-mask-${++maskCount}`;
    this.mask = `url(#${id})`;
    const element = document.createElement('div');
    element.className = 'chapter-arcs';
    // The station list carries the order; the drawing is decorative.
    element.setAttribute('aria-hidden', 'true');
    const svg = svgElement('svg', { focusable: 'false' });
    const mask = svgElement('mask', { id, maskUnits: 'userSpaceOnUse' });
    for (const [name, value] of [
      ['x', '0'],
      ['y', '0'],
      ['width', '100%'],
      ['height', '100%'],
    ])
      mask.setAttribute(name, value);
    const reveal = svgElement('path', {
      class: 'chapter-arcs-reveal',
      pathLength: '1',
    });
    mask.append(reveal);
    const defs = svgElement('defs', {});
    defs.append(mask);
    this.group = svgElement('g', {});
    const casing = svgElement('path', { class: 'chapter-arcs-casing' });
    const dots = svgElement('path', { class: 'chapter-arcs-dots' });
    this.group.append(casing, dots);
    svg.append(defs, this.group);
    element.append(svg);
    reveal.addEventListener('animationend', () => this.settle());
    this.paths = [reveal, casing, dots];
    const canvas = map.getCanvas();
    if (canvas.parentElement === map.getCanvasContainer())
      canvas.after(element);
    else map.getCanvasContainer().prepend(element);
    this.element = element;
  }

  setPoints(points: [number, number][], tone: string) {
    this.element.dataset.chapterTone = tone;
    this.points = points;
    this.redraw();
  }

  /** Follows the camera: a pan is one translate, everything else a redraw. */
  follow() {
    if (!this.points.length) return;
    const { clientWidth: width, clientHeight: height } = this.map.getCanvas();
    const origin = this.map.project(this.points[0]);
    const dx = origin.x - this.anchor.x;
    const dy = origin.y - this.anchor.y;
    if (
      this.map.getZoom() !== this.zoom ||
      width !== this.size.width ||
      height !== this.size.height ||
      Math.abs(dx) > MARGIN_PX ||
      Math.abs(dy) > MARGIN_PX
    )
      this.redraw();
    else this.element.style.translate = `${dx}px ${dy}px`;
  }

  /** Draws the connections in once, when they are seen in one piece. */
  drawIn() {
    this.settle();
    if (!this.whole) return;
    this.group.setAttribute('mask', this.mask);
    // Reading layout restarts the CSS animation bound to the class.
    void this.element.offsetWidth;
    this.element.classList.add('is-entering');
  }

  remove() {
    this.element.remove();
  }

  private settle() {
    this.element.classList.remove('is-entering');
    this.group.removeAttribute('mask');
  }

  private redraw() {
    const { clientWidth: width, clientHeight: height } = this.map.getCanvas();
    this.size = { width, height };
    this.zoom = this.map.getZoom();
    const points = this.points.map((point) => this.map.project(point));
    if (!points.length) return;
    this.anchor = points[0];
    const { path, whole } = chapterArcPath(
      points.map(({ x, y }) => ({ x: x + MARGIN_PX, y: y + MARGIN_PX })),
      {
        left: 0,
        top: 0,
        right: width + 2 * MARGIN_PX,
        bottom: height + 2 * MARGIN_PX,
      },
    );
    this.whole = whole;
    if (!whole) this.settle();
    for (const element of this.paths) element.setAttribute('d', path);
    this.element.style.translate = '0px 0px';
    this.element.style.inset = `-${MARGIN_PX}px`;
  }
}
