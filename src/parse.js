import path from 'node:path';

/** @typedef {{ title: string, year: number }} Query  year 0 = unknown */

const VIDEO_EXT = new Set([
  '.mkv', '.mp4', '.m4v', '.avi', '.mov', '.wmv', '.ts', '.m2ts', '.mpg', '.mpeg', '.webm',
]);
const YEAR = /^(19|20)\d{2}$/;
// S01E01, optional als Doppelfolge: S01E01-E02, S01E01E02, S01E01-02
const EPISODE = /(?:^|[^a-z0-9])s(\d{1,2})[ ._-]?e(\d{1,3})(?:(?:-e?|e)(\d{1,3})(?![0-9pi]))?(?:[^0-9]|$)/i;
const SUBTITLE_EXT = new Set(['.srt', '.ass', '.ssa', '.sub', '.idx', '.vtt', '.sup']);
export const SEASON_DIR = /^(?:s|season[ ._-]*|staffel[ ._-]*)(\d{1,2})$/i;
// Release tags: everything from the first one on is not part of the title.
const TAG =
  /^(480p|576p|720p|1080[pi]|2160p|4k|uhd|bluray|blu-ray|bdrip|brrip|web|webrip|web-dl|webdl|hdtv|dvdrip|remux|x264|x265|h264|h265|hevc|german|deutsch|dubbed|multi|dl|ml|hdr|10bit)$/i;
// These are also normal words, so they only count as tags when written in capitals.
const UPPER_ONLY = /^(GERMAN|DEUTSCH|MULTI|WEB|DL|ML|DUBBED)$/;
const AMBIGUOUS = new Set(['german', 'deutsch', 'multi', 'web', 'dl', 'ml', 'dubbed']);

export const isVideo = (name) => VIDEO_EXT.has(path.extname(name).toLowerCase());

export function queryString(q) {
  return q.year > 0 ? `${q.title} ${q.year}` : q.title;
}

function isReleaseTag(word) {
  if (!TAG.test(word)) return false;
  return AMBIGUOUS.has(word.toLowerCase()) ? UPPER_ONLY.test(word) : true;
}

/**
 * Turns a release name (without extension) into a search query.
 * @returns {Query}
 */
export function parseName(name) {
  const cleaned = name.replace(/[()[\]{}]/g, ' ').replace(/[._]/g, ' ');
  let words = cleaned.split(/\s+/).filter(Boolean);

  const end = words.findIndex((w, i) => i > 0 && isReleaseTag(w));
  if (end >= 0) words = words.slice(0, end);

  // The last year-like word is the release year, unless it is the whole title
  // ("1917") or opens it ("2012").
  let year = 0;
  for (let i = words.length - 1; i > 0; i--) {
    if (YEAR.test(words[i])) {
      year = Number(words[i]);
      words = words.slice(0, i);
      break;
    }
  }
  return { title: words.join(' ').replace(/^[ -]+|[ -]+$/g, ''), year };
}

export const isSubtitle = (name) => SUBTITLE_EXT.has(path.extname(name).toLowerCase());

/**
 * Finds S01E01 / S1E1 in a file name. Bei einer Doppelfolge (S01E01-E02) ist
 * `last` die letzte Folge, sonst gleich `episode`.
 * @returns {{ season: number, episode: number, last: number }|null}
 */
export function parseEpisode(name) {
  const m = EPISODE.exec(name);
  if (!m) return null;
  const episode = Number(m[2]);
  let last = m[3] === undefined ? episode : Number(m[3]);
  if (last <= episode || last - episode > 3) last = episode; // "-720" o. Ä. ist keine Folge
  return { season: Number(m[1]), episode, last };
}

/** Vergleicht Namen "natürlich": "2" kommt vor "10". */
export const naturalCompare = (a, b) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' });

// Zahlen, die keine Folgennummer sind: Auflösung, Codecs, Kanäle, Staffelangabe.
const NOT_EPISODE_NUMBER =
  /\b(?:\d{3,4}[pi]|[xh]26[45]|10bit|[257]\.[01]|s\d{1,2}|(?:19|20)\d{2}|season[ ._-]*\d+|staffel[ ._-]*\d+)\b/gi;

/**
 * Die Folgennummer einer durchnummerierten Datei: die erste 1-3-stellige Zahl im
 * Namen (ohne Endung), nachdem Release-Angaben entfernt wurden. null, wenn keine da ist.
 */
export function episodeNumber(fileName) {
  const base = fileName.slice(0, fileName.length - path.extname(fileName).length);
  const m = /(?<!\d)(\d{1,3})(?!\d)/.exec(base.replace(NOT_EPISODE_NUMBER, ' '));
  return m ? Number(m[1]) : null;
}

/** Makes titles comparable. */
export function normalize(s) {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9\u0080-￿]/g, '');
}

/** Shortens to n characters (not UTF-16 units), without trailing dots or spaces. */
export function truncate(s, n) {
  const chars = Array.from(s);
  return chars.length <= n ? s : chars.slice(0, n).join('').replace(/[. ]+$/, '');
}
