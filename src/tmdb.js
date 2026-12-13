import path from 'node:path';
import { t } from './i18n.js';
import { normalize, queryString } from './parse.js';

/**
 * @typedef {{
 *   id: number, kind: 'movie'|'tv', titles: Record<string,string>,
 *   overviews: Record<string,string>, original: string, originalLang: string,
 *   year: number, posterPath: string
 * }} Match
 */

const LOCALE = { de: 'de-DE', en: 'en-US' };
const OTHER = { de: 'en', en: 'de' };

export class UnauthorizedError extends Error {
  constructor() {
    super(t('tmdb.rejected'));
  }
}

export const matchTitle = (m, lang) => m.titles[lang] || m.titles.en || m.original;
export const matchOverview = (m, lang) => m.overviews[lang] || m.overviews.en || '';

export class Client {
  constructor(key, { baseUrl = 'https://api.themoviedb.org/3', imageUrl = 'https://image.tmdb.org/t/p/original' } = {}) {
    this.key = key;
    this.baseUrl = baseUrl;
    this.imageUrl = imageUrl;
    this.seasons = new Map();
  }

  async #fetch(url, headers = {}) {
    try {
      return await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
    } catch (err) {
      // The raw error can contain the URL, and with it the API key.
      const reason = err?.cause?.code || err?.name || 'network error';
      throw new Error(t('tmdb.unreachable', { reason }));
    }
  }

  async #get(endpoint, params = {}) {
    // A v4 "read access token" is a long JWT, a v3 key is 32 characters.
    const bearer = this.key.startsWith('eyJ');
    const query = new URLSearchParams(params);
    if (!bearer) query.set('api_key', this.key);
    const res = await this.#fetch(
      `${this.baseUrl}${endpoint}?${query}`,
      bearer ? { Authorization: `Bearer ${this.key}` } : {},
    );
    if (res.status === 401) throw new UnauthorizedError();
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(t('tmdb.answered', { status: res.status, text: res.statusText }));
    return res.json();
  }

  /** Verifies the API key. */
  async check() {
    await this.#get('/configuration');
  }

  /** Asks TMDB in both languages and merges the answers by ID. */
  async #searchOnce(kind, q) {
    const answers = await Promise.all(
      ['de', 'en'].map(async (lang) => {
        const params = { query: q.title, language: LOCALE[lang] };
        if (q.year > 0) {
          params[kind === 'tv' ? 'first_air_date_year' : 'primary_release_year'] = String(q.year);
        }
        return [lang, (await this.#get(`/search/${kind}`, params))?.results ?? []];
      }),
    );
    /** @type {Match[]} */
    const out = [];
    const index = new Map();
    for (const [lang, results] of answers) {
      for (const r of results) {
        let m = out[index.get(r.id)];
        if (!m) {
          const date = (r.release_date || r.first_air_date || '').slice(0, 4);
          m = {
            id: r.id,
            kind,
            titles: {},
            overviews: {},
            original: r.original_title || r.original_name || '',
            originalLang: r.original_language || '',
            year: Number(date) || 0,
            posterPath: r.poster_path || '',
          };
          index.set(r.id, out.length);
          out.push(m);
        }
        m.titles[lang] = r.title || r.name || '';
        m.overviews[lang] = r.overview || '';
      }
    }
    return out;
  }

  /**
   * Returns at most 5 matches. If the year filter finds nothing, it tries the
   * year as part of the title ("Blade Runner 2049"), then without any year.
   */
  async search(kind, q) {
    const tries = [q];
    if (q.year > 0) tries.push({ title: queryString(q), year: 0 }, { title: q.title, year: 0 });
    for (const t of tries) {
      const res = await this.#searchOnce(kind, t);
      if (res.length > 0) return res.slice(0, 5);
    }
    return [];
  }

  /**
   * Episode number -> title for one season. German placeholder titles
   * ("Folge 3") are replaced with the English ones.
   * @returns {Promise<Map<number,string>>}
   */
  async episodes(showId, season, lang) {
    const key = `${showId}/${season}/${lang}`;
    if (this.seasons.has(key)) return this.seasons.get(key);
    const res = await this.#get(`/tv/${showId}/season/${season}`, { language: LOCALE[lang] });
    const out = new Map();
    let english = null;
    for (const e of res?.episodes ?? []) {
      let name = e.name || '';
      if (lang !== 'en' && (name === '' || name === `Episode ${e.episode_number}` || name === `Folge ${e.episode_number}`)) {
        english ??= await this.episodes(showId, season, 'en');
        name = english.get(e.episode_number) || name;
      }
      out.set(e.episode_number, name);
    }
    this.seasons.set(key, out);
    return out;
  }

  /**
   * Downloads the best poster in the wanted language, falling back to the other
   * language and then to TMDB's default. ext is ".jpg" or ".png".
   * @returns {Promise<{ data: Buffer, ext: string }>}
   */
  async poster(m, lang) {
    const res = await this.#get(`/${m.kind}/${m.id}/images`, { include_image_language: 'en,de,null' });
    const posters = (res?.posters ?? []).filter((p) => path.extname(p.file_path).toLowerCase() !== '.svg');

    let file = '';
    for (const want of [lang, OTHER[lang]]) {
      const best = posters
        .filter((p) => p.iso_639_1 === want)
        .sort((a, b) => b.vote_average - a.vote_average || b.vote_count - a.vote_count)[0];
      if (best) {
        file = best.file_path;
        break;
      }
    }
    file ||= m.posterPath;
    if (!file) throw new Error(t('tmdb.noPoster'));

    const r = await this.#fetch(this.imageUrl + file);
    if (!r.ok) throw new Error(t('tmdb.posterFail', { status: r.status, text: r.statusText }));
    let ext = path.extname(file).toLowerCase();
    if (ext === '.jpeg' || ext === '') ext = '.jpg';
    return { data: Buffer.from(await r.arrayBuffer()), ext };
  }
}

/** Returns the only result whose title (and year, if known) fits. */
export function exactMatch(q, results) {
  const want = normalize(q.title);
  const hits = results.filter(
    (m) =>
      (q.year <= 0 || m.year === q.year) &&
      want !== '' &&
      [m.titles.de, m.titles.en, m.original].some((t) => t && normalize(t) === want),
  );
  return hits.length === 1 ? hits[0] : null;
}
