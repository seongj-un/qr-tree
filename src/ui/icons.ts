/**
 * The design's line icons (mockup/app.js), built with DOM calls: no markup strings, so
 * the innerHTML ban holds. Every icon is decorative (`aria-hidden`); the control that
 * holds it carries the name.
 */
const SVG_NS = 'http://www.w3.org/2000/svg';

type Shape =
  | { tag: 'path'; d: string }
  | { tag: 'circle'; cx: number; cy: number; r: number; fill?: string }
  | { tag: 'rect'; x: number; y: number; width: number; height: number; rx: number };

interface IconSpec {
  size: number;
  strokeWidth: number;
  cap?: 'round';
  join?: 'round';
  shapes: Shape[];
}

const path = (d: string): Shape => ({ tag: 'path', d });

const ICONS = {
  blossom: {
    size: 18,
    strokeWidth: 1.6,
    shapes: [
      { tag: 'circle', cx: 12, cy: 6.6, r: 3.2 },
      { tag: 'circle', cx: 17.1, cy: 10.3, r: 3.2 },
      { tag: 'circle', cx: 15.2, cy: 16.4, r: 3.2 },
      { tag: 'circle', cx: 8.8, cy: 16.4, r: 3.2 },
      { tag: 'circle', cx: 6.9, cy: 10.3, r: 3.2 },
      { tag: 'circle', cx: 12, cy: 12, r: 1.7, fill: 'currentColor' },
    ],
  },
  sun: {
    size: 18,
    strokeWidth: 1.6,
    cap: 'round',
    shapes: [
      { tag: 'circle', cx: 12, cy: 12, r: 3.6 },
      path(
        'M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4',
      ),
    ],
  },
  rain: {
    size: 18,
    strokeWidth: 1.6,
    cap: 'round',
    join: 'round',
    shapes: [
      path('M7 15.5a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 8.5a3.5 3.5 0 0 1 .5 7'),
      path('M9 18v2.5M12.5 17v3.5M16 18v2.5'),
    ],
  },
  check: {
    size: 16,
    strokeWidth: 2.4,
    cap: 'round',
    join: 'round',
    shapes: [path('M5 12.5l4.5 4.5L19 7.5')],
  },
  alert: {
    size: 16,
    strokeWidth: 2,
    cap: 'round',
    shapes: [{ tag: 'circle', cx: 12, cy: 12, r: 9 }, path('M12 7.5v5.5M12 16.5v.01')],
  },
  info: {
    size: 16,
    strokeWidth: 2,
    cap: 'round',
    shapes: [{ tag: 'circle', cx: 12, cy: 12, r: 9 }, path('M12 11v5.5M12 7.5v.01')],
  },
  qr: {
    size: 20,
    strokeWidth: 1.7,
    join: 'round',
    shapes: [
      { tag: 'rect', x: 4, y: 4, width: 6, height: 6, rx: 1 },
      { tag: 'rect', x: 14, y: 4, width: 6, height: 6, rx: 1 },
      { tag: 'rect', x: 4, y: 14, width: 6, height: 6, rx: 1 },
      path('M14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2'),
    ],
  },
  image: {
    size: 20,
    strokeWidth: 1.7,
    cap: 'round',
    join: 'round',
    shapes: [
      { tag: 'rect', x: 3.5, y: 4.5, width: 17, height: 15, rx: 2 },
      path('m4 17 5-5 4 4 2.5-2.5L20 18'),
      { tag: 'circle', cx: 15.5, cy: 9, r: 1.5 },
    ],
  },
  link: {
    size: 20,
    strokeWidth: 1.7,
    cap: 'round',
    join: 'round',
    shapes: [
      path('M10.2 13.8a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1.1 1.1'),
      path('M13.8 10.2a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1.1-1.1'),
    ],
  },
  share: {
    size: 22,
    strokeWidth: 1.8,
    cap: 'round',
    join: 'round',
    shapes: [
      path('M12 15V3.8M8 7.6l4-3.8 4 3.8'),
      path('M8.5 10.5H7a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1.5'),
    ],
  },
  soundOff: {
    size: 20,
    strokeWidth: 1.7,
    cap: 'round',
    join: 'round',
    shapes: [path('M4 9.5h3l4.5-3.8v12.6L7 14.5H4z'), path('M16 9.8l4.4 4.4M20.4 9.8 16 14.2')],
  },
  soundOn: {
    size: 20,
    strokeWidth: 1.7,
    cap: 'round',
    join: 'round',
    shapes: [
      path('M4 9.5h3l4.5-3.8v12.6L7 14.5H4z'),
      path('M15.5 9.2a4 4 0 0 1 0 5.6M18.2 6.6a7.6 7.6 0 0 1 0 10.8'),
    ],
  },
} satisfies Record<string, IconSpec>;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName): SVGSVGElement {
  const spec: IconSpec = ICONS[name];
  const svg = document.createElementNS(SVG_NS, 'svg');
  const attrs: Record<string, string> = {
    width: String(spec.size),
    height: String(spec.size),
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': String(spec.strokeWidth),
    'aria-hidden': 'true',
    focusable: 'false',
  };
  if (spec.cap) attrs['stroke-linecap'] = spec.cap;
  if (spec.join) attrs['stroke-linejoin'] = spec.join;
  for (const [key, value] of Object.entries(attrs)) svg.setAttribute(key, value);
  for (const shape of spec.shapes) {
    const node = document.createElementNS(SVG_NS, shape.tag);
    for (const [key, value] of Object.entries(shape)) {
      if (key === 'tag') continue;
      node.setAttribute(key, String(value));
      if (key === 'fill') node.setAttribute('stroke', 'none');
    }
    svg.append(node);
  }
  return svg;
}
