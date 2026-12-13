import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { t } from './i18n.js';
import { episodeNumber, isSubtitle, isVideo, naturalCompare, parseEpisode, parseName, SEASON_DIR, truncate } from './parse.js';
import { matchTitle } from './tmdb.js';

export const MOVIES_DIR = 'Filme';
export const SHOWS_DIR = 'Serien';
// Ausgabeordner früherer Versionen: werden beim Scannen ebenfalls ignoriert.
const LEGACY_DIRS = ['movies', 'tv-shows'];

/**
 * One movie file or one show folder.
 * @typedef {{
 *   kind: 'movie'|'tv', source: string, query: import('./parse.js').Query,
 *   fallback: import('./parse.js').Query|null,
 *   episodes: { path: string, season: number, episode: number }[],
 *   numbered: { season: number, files: string[] }[], needsName: boolean, allowPartial: Set<number>,
 *   unmatched: string[], candidates: import('./tmdb.js').Match[],
 *   match: import('./tmdb.js').Match|null, lang: 'de'|'en', posterLang: 'de'|'en', skip: boolean
 * }} Item
 */

export function setMatch(item, match) {
  item.match = match;
  item.skip = false;
  item.allowPartial?.clear(); // eine Freigabe gilt nur für die gewählte Serie
  item.posterLang = match.originalLang === 'de' ? 'de' : 'en';
}

/** Reads the container title with ffprobe. Returns '' if ffprobe is missing. */
export function metadataTitle(file) {
  return new Promise((resolve) => {
    execFile(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format_tags=title', '-of', 'default=nw=1:nk=1', file],
      { timeout: 20_000, windowsHide: true },
      (err, stdout) => resolve(err ? '' : stdout.trim()),
    );
  });
}

async function movieQueries(file, readTitle) {
  const base = path.basename(file);
  const fromName = parseName(base.slice(0, base.length - path.extname(base).length));
  let tag = await readTitle(file);
  if (isVideo(tag)) tag = tag.slice(0, tag.length - path.extname(tag).length);
  const fromTag = parseName(tag);
  if (!fromTag.title) return { query: fromName, fallback: null };
  if (!fromTag.year) fromTag.year = fromName.year;
  if (fromTag.title === fromName.title && fromTag.year === fromName.year) {
    return { query: fromName, fallback: null };
  }
  return { query: fromTag, fallback: fromName };
}

async function walk(dir, visit) {
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) await walk(p, visit);
    else if (e.isFile() && isVideo(e.name)) visit(p);
  }
}

function newShow(source, query, lang = 'de') {
  return {
    kind: 'tv', source, query, fallback: null, episodes: [], numbered: [], needsName: false, allowPartial: new Set(),
    unmatched: [], candidates: [], match: null, lang, posterLang: 'en', skip: false,
  };
}

/**
 * Liest einen Staffelordner in item ein. Dateien mit SxxExx sind Folgen. Hat gar keine
 * Datei eine Kennung, gelten sie als durchnummeriert (Staffel aus dem Ordnernamen).
 */
async function readSeason(dir, item) {
  const files = [];
  await walk(dir, (p) => files.push(p));
  files.sort((a, b) => naturalCompare(path.basename(a), path.basename(b)));
  const coded = files.map((file) => ({ file, ep: parseEpisode(path.basename(file)) }));
  if (coded.length > 0 && coded.every((c) => !c.ep)) {
    item.numbered.push({ season: Number(SEASON_DIR.exec(path.basename(dir))[1]), files });
    return;
  }
  for (const { file, ep } of coded) {
    if (ep) item.episodes.push({ path: file, ...ep });
    else item.unmatched.push(file);
  }
}

const fileCount = (item) =>
  item.episodes.length + item.unmatched.length + item.numbered.reduce((n, g) => n + g.files.length, 0);

/** Eine Serie: Ordner mit Staffelordnern. Gibt null zurück, wenn es keine gibt. */
async function scanShow(dir) {
  const item = newShow(dir, parseName(path.basename(dir)));
  let seasons = false;
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || !SEASON_DIR.test(e.name)) continue;
    seasons = true;
    await readSeason(path.join(dir, e.name), item);
  }
  if (!seasons || fileCount(item) === 0) return null;
  item.episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
  item.numbered.sort((a, b) => a.season - b.season);
  return item;
}

/** Ein einzelner Staffelordner direkt im Arbeitsordner: der Serienname ist unbekannt. */
async function scanSeason(dir) {
  const item = newShow(dir, { title: '', year: 0 });
  item.needsName = true;
  await readSeason(dir, item);
  return fileCount(item) === 0 ? null : item;
}

/**
 * Finds loose movie files and show folders in root. notes lists things that
 * were left alone and why.
 * @returns {Promise<{ items: Item[], notes: string[] }>}
 */
export async function scan(root, lang, readTitle = metadataTitle, kinds = ['movie', 'tv']) {
  const items = [];
  const notes = [];
  for (const e of (await fs.readdir(root, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(root, e.name);
    const lower = e.name.toLowerCase();
    if (lower === MOVIES_DIR.toLowerCase() || lower === SHOWS_DIR.toLowerCase() || LEGACY_DIRS.includes(lower)) continue;
    if (e.name.startsWith('.')) continue;
    if (e.name === 'node_modules') continue;

    if (e.isDirectory()) {
      if (!kinds.includes('tv')) continue;
      try {
        const item = (await scanShow(full)) ?? (SEASON_DIR.test(e.name) ? await scanSeason(full) : null);
        if (item) items.push({ ...item, lang });
      } catch (err) {
        notes.push(`${e.name}: ${err.message}`);
      }
    } else if (e.isFile() && isVideo(e.name)) {
      if (parseEpisode(e.name)) {
        notes.push(`${e.name}: ${t('lib.looksLikeEpisode')}`);
        continue;
      }
      if (!kinds.includes('movie')) continue;
      const { query, fallback } = await movieQueries(full, readTitle);
      items.push({
        kind: 'movie', source: full, query, fallback, episodes: [], numbered: [], needsName: false, allowPartial: new Set(), unmatched: [],
        candidates: [], match: null, lang, posterLang: 'en', skip: false,
      });
    }
  }
  return { items, notes };
}

/** Removes characters Windows does not allow in file names. */
export function sanitize(s) {
  return s
    .replace(/: /g, ' - ')
    .replace(/:/g, '-')
    .replace(/[/\\|]/g, '-')
    .replace(/[?*<>]/g, '')
    .replace(/"/g, "'")
    .replace(/[\u0000-\u001f]/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
    .replace(/[. ]+$/, '');
}

export function baseName(match, lang) {
  let name = sanitize(matchTitle(match, lang));
  if (match.year > 0 && !name.endsWith(`(${match.year})`)) name += ` (${match.year})`;
  return name;
}

const pad2 = (n) => String(n).padStart(2, '0');
/** s01e01 oder bei einer Doppelfolge s01e01-e02 */
const code = (season, episode, last = episode) =>
  `s${pad2(season)}e${pad2(episode)}${last > episode ? `-e${pad2(last)}` : ''}`;

async function listDir(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

const hasVideo = async (dir) => (await listDir(dir)).some((e) => e.isFile() && isVideo(e.name));

/** Gibt es in dir schon eine Folge, die sich mit s{season} e{first}-e{last} überschneidet? */
async function hasEpisode(dir, season, first, last) {
  return (await listDir(dir)).some((e) => {
    const ep = e.isFile() && isVideo(e.name) && parseEpisode(e.name);
    return ep && ep.season === season && ep.episode <= last && first <= ep.last;
  });
}

/** Untertitel neben einer Videodatei: gleicher Name, danach Sprachkürzel, z. B. Film.de.forced.srt. */
export async function findSubtitles(video) {
  const dir = path.dirname(video);
  const stem = path.basename(video, path.extname(video)).toLowerCase();
  const out = [];
  for (const e of await listDir(dir)) {
    if (!e.isFile() || !isSubtitle(e.name)) continue;
    const lower = e.name.toLowerCase();
    if (lower.startsWith(`${stem}.`)) out.push({ from: path.join(dir, e.name), suffix: e.name.slice(stem.length) });
  }
  return out;
}

/** Untertitel zu einer Verschiebung: gleiche Reste (.de.srt), neuer Basisname. */
async function subtitleMoves(mv) {
  const stem = path.join(path.dirname(mv.to), path.basename(mv.to, path.extname(mv.to)));
  return (await findSubtitles(mv.from)).map((sub) => ({ from: sub.from, to: stem + sub.suffix.toLowerCase(), of: mv.from }));
}

/**
 * Everything that will happen for one item. All paths are absolute.
 * - moves: Videodateien, extras: mitgehende Untertitel
 * - tables: durchnummerierte Staffeln für die Vorschau (Zeilen {from, to});
 *   eine unvollständige Staffel ist `pending`, bis der Nutzer sie freigibt
 * @param {{ episodes(id: number, season: number, lang: string): Promise<Map<number,string>> }} source
 * @returns {Promise<{
 *   folder: string, moves: { from: string, to: string }[], extras: { from: string, to: string }[],
 *   problems: string[],
 *   tables: { season: number, rows: { from: string, to: string }[], found: number, total: number, pending: boolean }[]
 * }>}
 */
export async function buildPlan(root, item, source) {
  if (!item.match) throw new Error(t('lib.noMatch'));
  const base = baseName(item.match, item.lang);
  const withId = `${base} {tmdb-${item.match.id}}`;
  const plan = { folder: '', moves: [], extras: [], problems: [], tables: [] };
  const commit = async (mv) => {
    plan.moves.push(mv);
    plan.extras.push(...(await subtitleMoves(mv)));
  };

  if (item.kind === 'movie') {
    plan.folder = path.join(root, MOVIES_DIR, withId);
    if (await hasVideo(plan.folder)) {
      plan.problems.push(`${path.basename(item.source)}: ${t('lib.movieExists')}`);
      return plan;
    }
    const ext = path.extname(item.source).toLowerCase();
    await commit({ from: item.source, to: path.join(plan.folder, withId + ext) });
    return plan;
  }

  plan.folder = path.join(root, SHOWS_DIR, withId);
  const taken = new Set();

  /**
   * Bildet die Verschiebung für eine Datei, die die Folgen first bis last enthält.
   * Eine Doppelfolge zählt nur, wenn TMDB alle Folgen dazwischen kennt. null = Problem.
   */
  const makeMove = async (file, season, first, last, titles) => {
    const name = path.basename(file);
    const c = code(season, first, last);
    const wanted = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    const missing = wanted.filter((n) => !titles.has(n));
    if (missing.length > 0) {
      plan.problems.push(`${name}: ${t('lib.notOnTmdb', { code: code(season, missing[0]) })}`);
      return null;
    }
    const dir = path.join(plan.folder, `Season ${pad2(season)}`);
    const keys = wanted.map((n) => code(season, n));
    if (keys.some((k) => taken.has(k)) || (await hasEpisode(dir, season, first, last))) {
      plan.problems.push(`${name}: ${t('lib.episodeExists', { code: c })}`);
      return null;
    }
    keys.forEach((k) => taken.add(k));
    let target = `${base} - ${c}`;
    const names = [...new Set(wanted.map((n) => sanitize(titles.get(n))).filter(Boolean))];
    if (names.length > 0) target += ` - ${truncate(names.join(' & '), 80)}`;
    return { from: file, to: path.join(dir, target + path.extname(file).toLowerCase()) };
  };

  for (const e of item.episodes) {
    const titles = await source.episodes(item.match.id, e.season, item.lang);
    const mv = await makeMove(e.path, e.season, e.episode, e.last ?? e.episode, titles);
    if (mv) await commit(mv);
  }

  // Durchnummerierte Staffeln. Gleich viele Dateien wie Folgen: nach Reihenfolge zuordnen.
  // Weniger Dateien: die Zahl im Namen ist die Folgennummer, der Nutzer muss zustimmen.
  for (const g of item.numbered) {
    const titles = await source.episodes(item.match.id, g.season, item.lang);
    if (titles.size === 0) {
      plan.problems.push(t('lib.seasonUnknown', { season: g.season }));
      continue;
    }
    const numbers = g.files.map((f) => episodeNumber(path.basename(f)));
    if (numbers.includes(null) || new Set(numbers).size !== numbers.length) {
      plan.problems.push(t('lib.orderUnclear', { season: g.season }));
      continue;
    }
    const total = titles.size;
    if (g.files.length > total) {
      plan.problems.push(t('lib.countMismatch', { season: g.season, files: g.files.length, episodes: total }));
      continue;
    }
    const ordered = g.files.map((file, i) => ({ file, n: numbers[i] })).sort((a, b) => a.n - b.n);
    const partial = g.files.length < total;
    let pairs;
    if (partial) {
      pairs = ordered.map(({ file, n }) => ({ file, episode: n }));
    } else {
      const wanted = [...titles.keys()].sort((a, b) => a - b);
      pairs = ordered.map(({ file }, i) => ({ file, episode: wanted[i] }));
    }
    const rows = [];
    for (const { file, episode } of pairs) {
      const mv = await makeMove(file, g.season, episode, episode, titles);
      if (mv) rows.push(mv);
    }
    const pending = partial && !item.allowPartial.has(g.season);
    if (rows.length > 0) plan.tables.push({ season: g.season, rows, found: rows.length, total, partial, pending });
    if (!pending) for (const mv of rows) await commit(mv);
  }

  for (const u of item.unmatched) {
    plan.problems.push(`${path.basename(u)}: ${t('lib.noEpisodeNumber')}`);
  }
  return plan;
}

/** Renames without ever overwriting an existing file. */
export async function moveFile({ from, to }) {
  try {
    await fs.lstat(to);
    throw new Error(t('lib.targetExists', { path: to }));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.rename(from, to);
}

/** Deletes dir and its subfolders if they hold no files. */
export async function removeEmpty(dir) {
  for (const e of await listDir(dir)) {
    if (e.isDirectory()) await removeEmpty(path.join(dir, e.name));
  }
  await fs.rmdir(dir).catch(() => {}); // fails if not empty, which is what we want
}

/** Writes poster.jpg/.png unless the folder already has a poster. Gibt den Pfad zurück, oder null. */
export async function savePoster(folder, ext, data) {
  for (const x of ['.jpg', '.png']) {
    if (await fs.stat(path.join(folder, `poster${x}`)).then(() => true, () => false)) return null;
  }
  const file = path.join(folder, `poster${ext}`);
  await fs.writeFile(file, data);
  return file;
}
