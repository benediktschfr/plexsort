import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { buildPlan, moveFile, removeEmpty, savePoster, scan, setMatch } from '../src/library.js';
import { parseEpisode, parseName } from '../src/parse.js';
import { Client, exactMatch } from '../src/tmdb.js';

describe('parseName', () => {
  const cases = {
    'Primetime.2026.1080p.WEBRip.10Bit.DDP5.1.x265-NeoNoir': { title: 'Primetime', year: 2026 },
    'The.Man.from.Earth.2007.GERMAN.DUBBED.DL.1080p.BluRay.x265-FX': { title: 'The Man from Earth', year: 2007 },
    'Tenet 2020': { title: 'Tenet', year: 2020 },
    'Blade.Runner.2049.2017.UHD': { title: 'Blade Runner 2049', year: 2017 },
    '1917.2019.1080p': { title: '1917', year: 2019 },
    2012: { title: '2012', year: 0 },
    'The German Doctor (2013)': { title: 'The German Doctor', year: 2013 },
    'Die Nanny': { title: 'Die Nanny', year: 0 },
  };
  for (const [input, want] of Object.entries(cases)) {
    it(input, () => assert.deepEqual(parseName(input), want));
  }
});

describe('parseEpisode', () => {
  it('finds S01E01, S1E1 and S00E12', () => {
    assert.deepEqual(parseEpisode('x S01E01.mkv'), { season: 1, episode: 1 });
    assert.deepEqual(parseEpisode('S1E1.mkv'), { season: 1, episode: 1 });
    assert.deepEqual(parseEpisode('Nanny.s00e12.720p.mkv'), { season: 0, episode: 12 });
  });
  it('has no false positives', () => assert.equal(parseEpisode('Movies1e5000.mkv'), null));
});

/** Answers just enough of the TMDB API for a whole run. */
function fakeTmdb() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const de = url.searchParams.get('language') === 'de-DE';
    const pick = (a, b) => (de ? a : b);
    const json = (o) => res.end(JSON.stringify(o));
    switch (url.pathname) {
      case '/search/movie':
        return json({
          results: [{
            id: 7, title: pick('Der Mann von der Erde: Test?', 'The Man from Earth'),
            original_title: 'The Man from Earth', original_language: 'en', release_date: '2007-11-13',
          }],
        });
      case '/search/tv':
        return json({
          results: [{
            id: 9, name: 'Die Nanny', original_name: 'The Nanny', original_language: 'en', first_air_date: '1993-11-03',
          }],
        });
      case '/tv/9/season/1':
        return json({
          episodes: [
            { episode_number: 1, name: pick('Folge 1', 'Pilot') },
            { episode_number: 2, name: pick('Zwei', 'Two') },
          ],
        });
      case '/movie/7/images':
        return json({
          posters: [
            { file_path: '/de.jpg', iso_639_1: 'de', vote_average: 9 },
            { file_path: '/en.png', iso_639_1: 'en', vote_average: 5 },
          ],
        });
      case '/en.png':
      case '/de.jpg':
        return res.end(url.pathname);
      default:
        res.statusCode = 404;
        return res.end('{}');
    }
  });
}

describe('end to end', () => {
  const server = fakeTmdb();
  let base;
  before(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  it('sorts a movie and a show', async () => {
    const client = new Client('test', { baseUrl: base, imageUrl: base });
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plexsort-'));
    const write = async (rel) => {
      const p = path.join(root, rel);
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, 'x');
    };
    await write('The.Man.from.Earth.2007.GERMAN.mkv');
    await write('Die Nanny/S01/nanny.S1E1.mkv');
    await write('Die Nanny/S01/nanny.S01E02.mkv');
    await write('Die Nanny/S01/nanny.S01E99.mkv');
    await write('Movies/Old (2000)/old.mkv');

    const { items } = await scan(root, 'de', async () => '');
    assert.equal(items.length, 2);

    const moved = [];
    for (const item of items) {
      const exact = exactMatch(item.query, await client.search(item.kind, item.query));
      assert.ok(exact, `no exact match for ${item.query.title}`);
      setMatch(item, exact);
      const plan = await buildPlan(root, item, client);
      for (const mv of plan.moves) {
        await moveFile(mv);
        moved.push(path.relative(root, mv.to).split(path.sep).join('/'));
      }
      if (item.kind === 'movie') {
        const { data, ext } = await client.poster(item.match, item.posterLang);
        assert.equal(ext, '.png');
        assert.equal(data.toString(), '/en.png'); // English poster for an English film
        await savePoster(plan.folder, ext, data);
        await fs.stat(path.join(plan.folder, 'poster.png'));
      } else {
        assert.equal(plan.problems.length, 1); // S01E99 is unknown
      }
      await removeEmpty(item.source);
    }

    assert.deepEqual(moved.sort(), [
      'Movies/Der Mann von der Erde - Test (2007) {tmdb-7}/Der Mann von der Erde - Test (2007) {tmdb-7}.mkv',
      'TV-Shows/Die Nanny (1993) {tmdb-9}/Season 01/Die Nanny (1993) - s01e01 - Pilot.mkv',
      'TV-Shows/Die Nanny (1993) {tmdb-9}/Season 01/Die Nanny (1993) - s01e02 - Zwei.mkv',
    ].sort());
    await fs.stat(path.join(root, 'Die Nanny/S01/nanny.S01E99.mkv')); // unknown episode stays
    await fs.rm(root, { recursive: true });
  });
});

it('never overwrites', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'plexsort-'));
  const a = path.join(dir, 'a');
  const b = path.join(dir, 'b');
  await fs.writeFile(a, 'a');
  await fs.writeFile(b, 'b');
  await assert.rejects(moveFile({ from: a, to: b }));
  assert.equal(await fs.readFile(b, 'utf8'), 'b');
  await fs.rm(dir, { recursive: true });
});
