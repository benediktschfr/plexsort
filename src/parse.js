import path from 'node:path';

/** @typedef {{ title: string, year: number }} Query  year 0 = unknown */

const VIDEO_EXT = new Set([
  '.mkv', '.mp4', '.m4v', '.avi', '.mov', '.wmv', '.ts', '.m2ts', '.mpg', '.mpeg', '.webm',
]);
const YEAR = /^(19|20)\d{2}$/;
const EPISODE = /(?:^|[^a-z0-9])s(\d{1,2})[ ._-]?e(\d{1,3})(?:[^0-9]|$)/i;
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

/** Finds S01E01 / S1E1 in a file name. */
export function parseEpisode(name) {
  const m = EPISODE.exec(name);
  return m ? { season: Number(m[1]), episode: Number(m[2]) } : null;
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
