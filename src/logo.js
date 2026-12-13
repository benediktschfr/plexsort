import pc from 'picocolors';

const WIDTH = 66;
const ROWS = 13;

// 256-Farben-Verlauf. Ohne Farbunterstützung (NO_COLOR, Pipe) bleibt alles schlicht.
const ansi = (n) => (s) => (pc.isColorSupported ? `\x1b[38;5;${n}m${s}\x1b[39m` : s);
const at = (stops, x) => stops[Math.min(stops.length - 1, Math.floor((x / WIDTH) * stops.length))];

const WALL = [54, 90, 126, 162, 168, 174].map(ansi); // Lila → Rosé
const SHADE = [53, 89, 125, 161, 167, 173].map(ansi); // Schattenseite, etwas dunkler
const WINDOW = ansi(228);
const SUN = [228, 222, 216, 210, 204, 198, 162, 125].map(ansi); // Gelb → Pink
const GROUND = ansi(125);
const TITLE = [226, 220, 214, 208, 202, 197].map(ansi); // Gelb → Pink

// Gebäude: x, Breite, Höhe in Zeilen, Dach
const BUILDINGS = [
  [2, 4, 3, 'flat'], [8, 4, 5, 'slant'], [14, 5, 4, 'flat'], [21, 4, 8, 'step'],
  [27, 5, 10, 'spire'], [34, 4, 6, 'flat'], [40, 5, 9, 'step'], [47, 4, 5, 'dome'],
  [53, 4, 8, 'spire'], [59, 4, 4, 'flat'],
];

/** Skyline als Gitter aus {ch, kind}-Zellen (kind: wall | shade | win). */
function skyline() {
  const grid = Array.from({ length: ROWS }, () => Array(WIDTH).fill(null));
  const put = (r, x, ch, kind) => {
    if (r >= 0 && r < ROWS && x >= 0 && x < WIDTH) grid[r][x] = { ch, kind };
  };
  for (const [x, w, h, roof] of BUILDINGS) {
    for (let k = 0; k < h; k++) {
      for (let i = 0; i < w; i++) {
        const lit = k > 0 && k < h - 1 && i < w - 1 && (k * 2 + i + x) % 4 === 0;
        const kind = lit ? 'win' : i === w - 1 ? 'shade' : 'wall'; // rechte Kante im Schatten
        put(ROWS - 1 - k, x + i, lit ? '▪' : i === w - 1 ? '▓' : '█', kind);
      }
    }
    const top = ROWS - h;
    const mid = x + Math.floor((w - 1) / 2);
    if (roof === 'spire') {
      put(top - 1, mid, '▲', 'wall');
      put(top - 2, mid, '│', 'wall');
      put(top - 3, mid, '╷', 'wall');
    } else if (roof === 'step') {
      for (let i = 1; i < w - 1; i++) put(top - 1, x + i, '▄', 'wall');
      put(top - 2, mid, '▄', 'wall');
    } else if (roof === 'slant') {
      put(top - 1, x + w - 1, '▄', 'shade');
      put(top - 1, x + w - 2, '▄', 'wall');
    } else if (roof === 'dome') {
      put(top - 1, x + 1, '▄', 'wall');
      put(top - 1, x + 2, '▄', 'wall');
    }
  }
  return grid;
}

/** Die Sonne steht hinter den Türmen und scheint durch die Lücken. */
const sun = (r, x) => (Math.hypot((x - 33) / 2.6, r - 7.5) <= 4.8 ? SUN[Math.min(7, Math.max(0, r - 1))]('█') : ' ');

function city() {
  return skyline().map((row, r) =>
    row
      .map((cell, x) => {
        if (!cell) return sun(r, x);
        if (cell.kind === 'win') return WINDOW(cell.ch);
        return (cell.kind === 'shade' ? at(SHADE, x) : at(WALL, x))(cell.ch);
      })
      .join(''),
  );
}

// "PLEXSORT" in ANSI-Shadow-Schrift (66 Spalten breit).
const LETTERS = {
  P: ['██████╗ ', '██╔══██╗', '██████╔╝', '██╔═══╝ ', '██║     ', '╚═╝     '],
  L: ['██╗     ', '██║     ', '██║     ', '██║     ', '███████╗', '╚══════╝'],
  E: ['███████╗', '██╔════╝', '█████╗  ', '██╔══╝  ', '███████╗', '╚══════╝'],
  X: ['██╗  ██╗', '╚██╗██╔╝', ' ╚███╔╝ ', ' ██╔██╗ ', '██╔╝ ██╗', '╚═╝  ╚═╝'],
  S: ['███████╗', '██╔════╝', '███████╗', '╚════██║', '███████║', '╚══════╝'],
  O: [' ██████╗ ', '██╔═══██╗', '██║   ██║', '██║   ██║', '╚██████╔╝', ' ╚═════╝ '],
  R: ['██████╗ ', '██╔══██╗', '██████╔╝', '██╔══██╗', '██║  ██║', '╚═╝  ╚═╝'],
  T: ['████████╗', '╚══██╔══╝', '   ██║   ', '   ██║   ', '   ██║   ', '   ╚═╝   '],
};

const title = () => TITLE.map((color, row) => color([...'PLEXSORT'].map((c) => LETTERS[c][row]).join('')));

/** Das Logo als Text. Bei schmalem Terminal eine kompakte Variante. */
export function logo(columns = process.stdout.columns || 80) {
  const tagline = pc.dim('Filme & Serien für Plex sortieren');
  if (columns < WIDTH + 2) {
    return [`${SUN[2]('☀ ')}${pc.bold(TITLE[2]('P L E X S O R T'))}${SUN[2](' ☀')}`, tagline].join('\n');
  }
  const pad = ' '.repeat(Math.floor((columns - WIDTH) / 2));
  const lines = [...city(), GROUND('▀'.repeat(WIDTH)), '', ...title()];
  const tagPad = ' '.repeat(Math.floor((WIDTH - 33) / 2));
  return [...lines.map((l) => pad + l), '', pad + tagPad + tagline].join('\n');
}
