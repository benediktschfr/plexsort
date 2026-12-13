import pc from 'picocolors';

const WIDTH = 66;

// Rohe Farben (ANSI 256), damit der Verlauf nicht an picocolors' 8 Farben hängt.
// Ohne Farbunterstützung bleibt pc.isColorSupported falsch und alles ist schlicht.
const ansi = (n) => (s) => (pc.isColorSupported ? `\x1b[38;5;${n}m${s}\x1b[39m` : s);

const BEAM = ansi(228);
const STAR = ansi(250);
const WINDOW = ansi(221);
const PALM = ansi(41);
const SIGN = (s) => pc.bold(pc.white(s));
const GROUND = ansi(199);
const BUILDING = [ansi(93), ansi(99), ansi(63), ansi(33), ansi(39), ansi(45), ansi(51)]; // Lila → Cyan
const TITLE = [ansi(226), ansi(220), ansi(214), ansi(208), ansi(202), ansi(197)]; // Gelb → Pink

/** Zwei Suchscheinwerfer, die sich über der Stadt kreuzen. */
function sky() {
  const rows = 8;
  const stars = new Map([[0, [4, 22, 44, 60]], [2, [12, 35, 57]], [4, [2, 29]], [1, [50]], [5, [31]]]);
  const lines = [];
  for (let r = 0; r < rows; r++) {
    const cells = Array(WIDTH).fill(' ');
    const k = rows - 1 - r;
    for (const [col, ch] of [[2 + k * 5, '/'], [63 - k * 5, '\\']]) {
      cells[col] = ch;
      cells[col + (ch === '/' ? 1 : -1)] = ch;
    }
    for (const c of stars.get(r) ?? []) if (cells[c] === ' ') cells[c] = '*';
    lines.push(
      cells.map((ch) => (ch === '*' ? STAR('·') : ch === '/' || ch === '\\' ? BEAM(ch) : ch)).join(''),
    );
  }
  return lines;
}

// Gebäude der Skyline: [x, Breite, Höhe]. Links der Hügel mit dem Schild, rechts Palmen.
const BUILDINGS = [[15, 5, 3], [21, 6, 5], [28, 5, 4], [34, 7, 7], [42, 6, 4], [49, 5, 6]];
const CITY_ROWS = 8;

function city() {
  const grid = Array.from({ length: CITY_ROWS }, () => Array(WIDTH).fill(' '));
  const put = (row, col, ch) => {
    if (row >= 0 && row < CITY_ROWS && col >= 0 && col < WIDTH) grid[row][col] = ch;
  };
  const gradient = (col) => BUILDING[Math.min(BUILDING.length - 1, Math.floor((col / WIDTH) * BUILDING.length))];

  for (const [x, w, h] of BUILDINGS) {
    for (let level = 0; level < h; level++) {
      for (let i = 0; i < w; i++) {
        const window = level > 0 && level % 2 === 1 && i > 0 && i < w - 1 && (i + level) % 2 === 0;
        put(CITY_ROWS - 1 - level, x + i, window ? '▪' : '█');
      }
    }
    if (h >= 6) put(CITY_ROWS - 1 - h, x + Math.floor(w / 2), '│'); // Antenne
  }
  for (let i = 0; i < 14; i++) put(CITY_ROWS - 1, i, '▄'); // Hügel mit Schild
  for (let i = 2; i < 12; i++) put(CITY_ROWS - 2, i, '▄');
  for (const [i, ch] of [...'HOLLYWOOD'].entries()) put(CITY_ROWS - 3, 2 + i, ch);
  for (const [x, h] of [[64, 4], [59, 3]]) { // Palmen
    for (let level = 0; level < h - 1; level++) put(CITY_ROWS - 1 - level, x, '¦');
    put(CITY_ROWS - h, x - 1, '\\');
    put(CITY_ROWS - h, x, '|');
    put(CITY_ROWS - h, x + 1, '/');
  }

  return grid.map((cells, row) =>
    cells
      .map((ch, col) => {
        if (ch === ' ') return ch;
        if (row === CITY_ROWS - 3 && col >= 2 && col < 11) return SIGN(ch);
        if (ch === '▪') return WINDOW(ch);
        if (col >= 57 && (ch === '¦' || ch === '|' || ch === '/' || ch === '\\')) return PALM(ch);
        return gradient(col)(ch);
      })
      .join(''),
  );
}

// "PLEXSORT" in ANSI-Shadow-Schrift.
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

function title() {
  return TITLE.map((color, row) => color([...'PLEXSORT'].map((c) => LETTERS[c][row]).join('')));
}

/** Das Logo als Text. Bei schmalem Terminal eine kompakte Variante. */
export function logo(columns = process.stdout.columns || 80) {
  const tagline = pc.dim('Filme & Serien für Plex sortieren');
  if (columns < WIDTH + 4) {
    return [`${BEAM('/ ')}${pc.bold(TITLE[2]('P L E X S O R T'))}${BEAM(' \\')}`, tagline].join('\n');
  }
  const lines = [...sky(), ...city(), GROUND('▀'.repeat(WIDTH)), ...title()];
  const pad = ' '.repeat(Math.max(0, Math.floor((columns - WIDTH) / 2)));
  const center = (s, width) => pad + ' '.repeat(Math.floor((WIDTH - width) / 2)) + s;
  return [...lines.map((l) => pad + l), '', center(tagline, 33)].join('\n');
}
