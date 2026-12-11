import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { isVideo, parseEpisode, parseName, SEASON_DIR, truncate } from './parse.js';
import { matchTitle } from './tmdb.js';

export const MOVIES_DIR = 'Movies';
export const SHOWS_DIR = 'TV-Shows';

/**
 * One movie file or one show folder.
 * @typedef {{
 *   kind: 'movie'|'tv', source: string, query: import('./parse.js').Query,
 *   fallback: import('./parse.js').Query|null,
 *   episodes: { path: string, season: number, episode: number }[],
 *   unmatched: string[], candidates: import('./tmdb.js').Match[],
 *   match: import('./tmdb.js').Match|null, lang: 'de'|'en', posterLang: 'de'|'en', skip: boolean
 * }} Item
 */

export function setMatch(item, match) {
  item.match = match;
  item.skip = false;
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

/** Returns null if dir has no season folders. */
async function scanShow(dir) {
  const item = {
    kind: 'tv', source: dir, query: parseName(path.basename(dir)), fallback: null,
    episodes: [], unmatched: [], candidates: [], match: null, lang: 'de', posterLang: 'en', skip: false,
  };
  let seasons = false;
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || !SEASON_DIR.test(e.name)) continue;
    seasons = true;
    await walk(path.join(dir, e.name), (p) => {
      const ep = parseEpisode(path.basename(p));
      if (ep) item.episodes.push({ path: p, ...ep });
      else item.unmatched.push(p);
    });
  }
  if (!seasons || item.episodes.length + item.unmatched.length === 0) return null;
  item.episodes.sort((a, b) => a.season - b.season || a.episode - b.episode);
  return item;
}

/**
 * Finds loose movie files and show folders in root. notes lists things that
 * were left alone and why.
 * @returns {Promise<{ items: Item[], notes: string[] }>}
 */
export async function scan(root, lang, readTitle = metadataTitle) {
  const items = [];
  const notes = [];
  for (const e of (await fs.readdir(root, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(root, e.name);
    const lower = e.name.toLowerCase();
    if (lower === MOVIES_DIR.toLowerCase() || lower === SHOWS_DIR.toLowerCase() || e.name.startsWith('.')) continue;
    if (e.name === 'node_modules') continue;

    if (e.isDirectory()) {
      try {
        const item = await scanShow(full);
        if (item) items.push({ ...item, lang });
      } catch (err) {
        notes.push(`${e.name}: ${err.message}`);
      }
    } else if (e.isFile() && isVideo(e.name)) {
      if (parseEpisode(e.name)) {
        notes.push(`${e.name}: looks like an episode; put it into <Show>/S01/`);
        continue;
      }
      const { query, fallback } = await movieQueries(full, readTitle);
      items.push({
        kind: 'movie', source: full, query, fallback, episodes: [], unmatched: [],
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

const code = (season, episode) => `s${String(season).padStart(2, '0')}e${String(episode).padStart(2, '0')}`;

async function listDir(dir) {
  try {
    return await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

const hasVideo = async (dir) => (await listDir(dir)).some((e) => e.isFile() && isVideo(e.name));

async function hasEpisode(dir, wanted) {
  return (await listDir(dir)).some((e) => {
    const ep = e.isFile() && isVideo(e.name) && parseEpisode(e.name);
    return ep && code(ep.season, ep.episode) === wanted;
  });
}

/**
 * Everything that will happen for one item. All paths are absolute.
 * @param {{ episodes(id: number, season: number, lang: string): Promise<Map<number,string>> }} source
 * @returns {Promise<{ folder: string, moves: { from: string, to: string }[], problems: string[] }>}
 */
export async function buildPlan(root, item, source) {
  if (!item.match) throw new Error('no match selected');
  const base = baseName(item.match, item.lang);
  const withId = `${base} {tmdb-${item.match.id}}`;
  const plan = { folder: '', moves: [], problems: [] };

  if (item.kind === 'movie') {
    plan.folder = path.join(root, MOVIES_DIR, withId);
    if (await hasVideo(plan.folder)) {
      plan.problems.push(`${path.basename(item.source)}: this movie is already in the library`);
      return plan;
    }
    const ext = path.extname(item.source).toLowerCase();
    plan.moves.push({ from: item.source, to: path.join(plan.folder, withId + ext) });
    return plan;
  }

  plan.folder = path.join(root, SHOWS_DIR, withId);
  const taken = new Set();
  for (const e of item.episodes) {
    const titles = await source.episodes(item.match.id, e.season, item.lang);
    const c = code(e.season, e.episode);
    const file = path.basename(e.path);
    if (!titles.has(e.episode)) {
      plan.problems.push(`${file}: ${c} is not on TMDB`);
      continue;
    }
    const dir = path.join(plan.folder, `Season ${String(e.season).padStart(2, '0')}`);
    if (taken.has(c) || (await hasEpisode(dir, c))) {
      plan.problems.push(`${file}: ${c} already exists`);
      continue;
    }
    taken.add(c);
    let name = `${base} - ${c}`;
    const title = sanitize(titles.get(e.episode));
    if (title) name += ` - ${truncate(title, 80)}`;
    plan.moves.push({ from: e.path, to: path.join(dir, name + path.extname(e.path).toLowerCase()) });
  }
  for (const u of item.unmatched) {
    plan.problems.push(`${path.basename(u)}: no episode number (S01E01) in the name`);
  }
  return plan;
}

/** Renames without ever overwriting an existing file. */
export async function moveFile({ from, to }) {
  try {
    await fs.lstat(to);
    throw new Error(`target already exists: ${to}`);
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

/** Writes poster.jpg/.png unless the folder already has a poster. */
export async function savePoster(folder, ext, data) {
  for (const x of ['.jpg', '.png']) {
    if (await fs.stat(path.join(folder, `poster${x}`)).then(() => true, () => false)) return;
  }
  await fs.writeFile(path.join(folder, `poster${ext}`), data);
}
