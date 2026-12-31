// The studio artwork is procedural and local. Only the fixed palette and paths below
// enter the SVG. Profile names, prompts and user images never enter this markup.
const palette = [
  '#628df6',
  '#2dc6a1',
  '#b28af4',
  '#ffbc3c',
  '#ff97ac',
  '#5dbdec',
  '#98ce65',
  '#ff784f',
  '#888af7',
  '#98afce',
];
const colors = [
  9, 0, 2, 7, 1, 4, 3, 8, 6, 0, 1, 7, 3, 5, 2, 1, 7, 3, 6, 2, 8, 5, 1, 6, 3, 5, 0, 7, 4, 2, 1, 4, 6,
  7, 5,
];
const shapes = [
  0, 5, 3, 1, 0, 4, 2, 6, 1, 0, 5, 2, 6, 0, 3, 5, 1, 4, 2, 3, 0, 6, 5, 1, 6, 4, 5, 0, 2, 4, 6, 1, 3,
  4, 2,
];
const faces = [
  1, 3, 2, 0, 1, 4, 2, 5, 2, 0, 3, 5, 1, 5, 3, 1, 4, 1, 0, 4, 5, 1, 0, 2, 0, 3, 1, 4, 1, 4, 0, 3, 2,
  5, 0,
];
const pairs = [
  [7, 0],
  [9, 15],
  [1, 2],
  [6, 8],
];
const ink = '#222431',
  cream = '#fffbea';
const oval = (x: number, y: number, rx: number, ry: number, fill: string) =>
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const box = (x: number, y: number, w: number, h: number, r: number, fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const fill = (d: string, color: string) => `<path d="${d}" fill="${color}"/>`;
const line = (d: string, width = 2.4) =>
  `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;

function silhouette(type: number, color: string) {
  switch (type) {
    case 0:
      return box(6, 10, 52, 49, 14, color);
    case 1:
      return oval(32, 34, 27, 26, color);
    case 2:
      return fill('M6 46Q4 36 12 21Q18 7 31 7Q44 7 50 20Q68 53 51 56Q11 65 6 46', color);
    case 3:
      return (
        Array.from({ length: 10 }, (_, j) =>
          oval(32 + 18 * Math.cos(j * 0.628), 33 + 18 * Math.sin(j * 0.628), 11, 11, color)
        ).join('') + oval(32, 34, 22, 22, color)
      );
    case 4:
      return fill(
        'M5 49V32Q6 11 26 12L34 7L45 13Q58 18 59 37L58 52Q52 60 43 54Q33 63 24 55Q10 60 5 49',
        color
      );
    case 5:
      return fill('M9 17L20 8L42 8L56 19L59 40L47 55L22 60L6 48L5 31Z', color);
    default:
      return fill('M5 42Q3 13 32 10Q58 10 59 40L58 46Q57 56 47 56H17Q6 56 5 42Z', color);
  }
}

type Layer = 'full' | 'body' | 'eyes';

// Split out just the pupils. Saved PNGs and portraits outside the studio
// keep using the original, complete vector picture.
function expression(i: number, layer: Layer) {
  const type = faces[i],
    shift = [0, 2, -1][i % 3],
    y = 32 + (((i + 2) % 3) - 1) * 1.8;
  const fixed = (part: string) => (layer === 'eyes' ? '' : part);
  const pupil = (part: string) => (layer === 'body' ? '' : part);
  if (type === 2)
    return (
      fixed(oval(32, 31, 14.6, 14.6, cream)) +
      pupil(oval(32 + shift * 2, 31, 7.3, 8.1, ink) + oval(34 + shift * 2, 28, 2.5, 2.5, cream))
    );
  if (type === 3)
    return (
      pupil(oval(24, 33, 2.8, 6, ink) + oval(40, 33, 2.8, 6, ink)) +
      fixed(oval(15, 40, 4, 2, '#ff664c') + oval(49, 40, 4, 2, '#ff664c'))
    );
  if (type === 5)
    return (
      fixed(box(10, 23, 44, 19, 8, ink)) +
      pupil(box(20, 27, 5, 10, 2.5, cream) + box(36, 27, 5, 10, 2.5, cream))
    );
  const glasses = type === 1;
  const eyes = [23, 41]
    .map(
      (x) =>
        fixed(oval(x, y, glasses ? 9 : 6.6, glasses ? 10 : 8.6, cream)) +
        pupil(oval(x + shift, y + 1, 2.85, glasses ? 5 : 4.65, ink))
    )
    .join('');
  if (layer === 'eyes') return eyes;
  if (glasses)
    return (
      eyes +
      line('M13 31h-6M51 31h6M32 31h1') +
      [23, 41]
        .map(
          (x) =>
            `<circle cx="${x}" cy="${y}" r="10" fill="none" stroke="${ink}" stroke-width="2.35"/>`
        )
        .join('')
    );
  return eyes + (type === 0 ? line('M15 21l8-2M40 19l8 2', 2.9) : '');
}

function accessory(i: number, color: string) {
  if (i === 2) return '';
  if (i === 9)
    return (
      box(13, 9, 38, 8, 4, '#262b42') + oval(33, 13, 6, 6, cream) + oval(33, 13, 3, 3, '#ffb23a')
    );
  if ([0, 29, 33].includes(i))
    return (
      line('M7 33Q4 7 31 6Q57 7 56 35', 3.4) +
      box(2, 29, 8, 15, 4, ink) +
      box(54, 29, 8, 15, 4, ink)
    );
  switch ((i * 3 + 1) % 8) {
    case 0:
      return (
        line('M8 33Q4 9 30 7Q55 6 56 35', 3.4) +
        box(2, 29, 8, 14, 4, ink) +
        box(54, 29, 8, 14, 4, ink)
      );
    case 1:
      return fill('M24 15Q30 -2 38 9L50 9L37 16Z', '#f25a41');
    case 2:
      return fill('M26 12Q19 -2 33 7Q40 -3 44 4Q44 9 30 14Z', '#0b875a');
    case 3:
      return line('M32 14V6', 3) + oval(32, 5, 4, 4, ink);
    case 4:
      return (
        fill('M9 17Q21 0 41 8L54 14Q47 18 8 17Z', ink) +
        oval(30, 6, 4, 3, ink) +
        box(9, 14, 50, 4, 2, ink)
      );
    case 5:
      return fill('M18 13L13 4L28 11M40 12L51 4L47 15Z', color);
    case 6:
      return line('M21 12Q22 3 29 8M28 10Q32 0 38 8', 3.7);
    default:
      return fill('M12 13L13 2L23 8L29 0L34 13Z', '#f59b21');
  }
}

function portrait(i: number, layer: Layer): string {
  const pair = pairs[i - colors.length];
  if (pair) {
    // The two faces overlap. Keep the rear pupils behind the front face.
    const rear =
      layer === 'eyes'
        ? ''
        : `<g transform="translate(1 8) scale(.64)">${portrait(pair[0], 'full')}</g>`;
    return `${rear}<g transform="translate(17 20) scale(.72)">${portrait(pair[1], layer)}</g>`;
  }
  if (layer === 'eyes') return expression(i, layer);
  const color = palette[colors[i]];
  const smile = [
    fill('M27 46H37Q32 56 27 46Z', ink),
    line('M27 46Q32 51 37 46', 2.3),
    line('M29 49L36 48'),
  ][i % 3];
  return silhouette(shapes[i], color) + expression(i, layer) + smile + accessory(i, color);
}

const urls = new Map<string, string>();
export function portraitURL(icon: number, layer: Layer = 'full') {
  const key = layer + icon;
  let url = urls.get(key);
  if (!url) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 64 64">${portrait(icon, layer)}</svg>`;
    url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    urls.set(key, url);
  }
  return url;
}
