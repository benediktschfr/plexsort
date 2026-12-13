import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { undo } from '../src/history.js';
import { buildPlan, moveFile, removeEmpty, savePoster, scan, setMatch } from '../src/library.js';
import { episodeNumber, naturalCompare, parseEpisode, parseName } from '../src/parse.js';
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
    assert.deepEqual(parseEpisode('x S01E01.mkv'), { season: 1, episode: 1, last: 1 });
    assert.deepEqual(parseEpisode('S1E1.mkv'), { season: 1, episode: 1, last: 1 });
    assert.deepEqual(parseEpisode('Nanny.s00e12.720p.mkv'), { season: 0, episode: 12, last: 12 });
  });
  it('has no false positives', () => assert.equal(parseEpisode('Movies1e5000.mkv'), null));
});

describe('durchnummerierte Dateien', () => {
  it('sortiert natürlich', () => {
    assert.deepEqual(['10.mkv', '2.mkv', '1.mkv'].sort(naturalCompare), ['1.mkv', '2.mkv', '10.mkv']);
  });
  it('findet die Folgennummer', () => {
    assert.equal(episodeNumber('01.mkv'), 1);
    assert.equal(episodeNumber('Folge 12 - Titel.mkv'), 12);
    assert.equal(episodeNumber('Show.S02.07.1080p.x265.mkv'), 7);
    assert.equal(episodeNumber('Titel.mkv'), null);
  });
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
      case '/tv/9/season/2':
        return json({ episodes: [1, 2, 3].map((n) => ({ episode_number: n, name: pick(`Deutsch ${n}`, `Eng ${n}`) })) });
      case '/tv/9/season/3':
        return json({ episodes: [1, 2, 3, 4].map((n) => ({ episode_number: n, name: `Eng ${n}` })) });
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
    await write('Filme/Alt (2000)/alt.mkv');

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
      'Filme/Der Mann von der Erde - Test (2007) {tmdb-7}/Der Mann von der Erde - Test (2007) {tmdb-7}.mkv',
      'Serien/Die Nanny (1993) {tmdb-9}/Season 01/Die Nanny (1993) - s01e01 - Pilot.mkv',
      'Serien/Die Nanny (1993) {tmdb-9}/Season 01/Die Nanny (1993) - s01e02 - Zwei.mkv',
    ].sort());
    await fs.stat(path.join(root, 'Die Nanny/S01/nanny.S01E99.mkv')); // unknown episode stays
    await fs.rm(root, { recursive: true });
  });
});

describe('nummerierte Staffeln', () => {
  const server = fakeTmdb();
  let client;
  before(async () => {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    client = new Client('test', { baseUrl: base, imageUrl: base });
  });
  after(() => server.close());

  const setup = async (files) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'plexsort-'));
    for (const rel of files) {
      await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
      await fs.writeFile(path.join(root, rel), 'x');
    }
    return root;
  };
  const match = async (item) => {
    const hit = (await client.search('tv', { title: 'Die Nanny', year: 0 }))[0];
    setMatch(item, hit);
  };

  it('ordnet 3 Dateien den 3 Folgen von Staffel 2 zu', async () => {
    const root = await setup(['Die Nanny/S02/10.mkv', 'Die Nanny/S02/2.mkv', 'Die Nanny/S02/3.mkv']);
    const { items } = await scan(root, 'de', async () => '');
    assert.equal(items.length, 1);
    await match(items[0]);
    const plan = await buildPlan(root, items[0], client);
    assert.deepEqual(plan.problems, []);
    const rows = plan.tables[0].rows.map((r) => [path.basename(r.from), path.basename(r.to)]);
    assert.deepEqual(rows, [
      ['2.mkv', 'Die Nanny (1993) - s02e01 - Deutsch 1.mkv'],
      ['3.mkv', 'Die Nanny (1993) - s02e02 - Deutsch 2.mkv'],
      ['10.mkv', 'Die Nanny (1993) - s02e03 - Deutsch 3.mkv'],
    ]);
    await fs.rm(root, { recursive: true });
  });

  it('verschiebt eine unvollständige Staffel erst nach Freigabe', async () => {
    const root = await setup(['Die Nanny/S03/01.mkv', 'Die Nanny/S03/02.mkv', 'Die Nanny/S03/04.mkv']);
    const { items } = await scan(root, 'de', async () => '');
    await match(items[0]);
    let plan = await buildPlan(root, items[0], client);
    assert.equal(plan.moves.length, 0);
    assert.equal(plan.tables[0].pending, true);
    assert.equal(plan.tables[0].found, 3);
    assert.equal(plan.tables[0].total, 4);
    items[0].allowPartial.add(3);
    plan = await buildPlan(root, items[0], client);
    assert.equal(plan.moves.length, 3);
    assert.deepEqual(plan.tables[0].rows.map((r) => path.basename(r.to).match(/s03e\d+/)[0]), ['s03e01', 's03e02', 's03e04']);
    await fs.rm(root, { recursive: true });
  });

  it('verschiebt nichts, wenn es mehr Dateien als Folgen gibt', async () => {
    const root = await setup([1, 2, 3, 4, 5].map((n) => `Die Nanny/S03/0${n}.mkv`));
    const { items } = await scan(root, 'de', async () => '');
    await match(items[0]);
    const plan = await buildPlan(root, items[0], client);
    assert.equal(plan.moves.length, 0);
    assert.equal(plan.problems.length, 1);
    await fs.rm(root, { recursive: true });
  });

  it('erkennt Doppelfolgen nur, wenn TMDB beide Folgen kennt', async () => {
    const root = await setup(['Die Nanny/S01/nanny.S01E01-E02.mkv', 'Die Nanny/S02/nanny.S02E03-E04.mkv']);
    const { items } = await scan(root, 'de', async () => '');
    await match(items[0]);
    const plan = await buildPlan(root, items[0], client);
    assert.deepEqual(plan.moves.map((m) => path.basename(m.to)), ['Die Nanny (1993) - s01e01-e02 - Pilot & Zwei.mkv']);
    assert.equal(plan.problems.length, 1); // E04 gibt es in Staffel 2 nicht
    await fs.rm(root, { recursive: true });
  });

  it('nimmt Untertitel mit und macht alles rückgängig', async () => {
    const root = await setup(['Film.2007.mkv', 'Film.2007.de.srt', 'Film.2007.en.forced.srt', 'Anderer.srt']);
    const { items } = await scan(root, 'de', async () => '', ['movie']);
    items[0].match = { id: 7, kind: 'movie', titles: { de: 'Film' }, original: 'Film', year: 2007, originalLang: 'en' };
    items[0].allowPartial.clear();
    const plan = await buildPlan(root, items[0], client);
    assert.deepEqual(plan.extras.map((x) => path.basename(x.to)).sort(), ['Film (2007) {tmdb-7}.de.srt', 'Film (2007) {tmdb-7}.en.forced.srt']);
    const log = { root, moves: [], posters: [], folders: [plan.folder] };
    for (const mv of [...plan.moves, ...plan.extras]) {
      await moveFile(mv);
      log.moves.push(mv);
    }
    const file = path.join(root, 'log.json');
    await fs.writeFile(file, '{}');
    const { restored, failed } = await undo({ file, entry: log });
    assert.equal(restored, 3);
    assert.deepEqual(failed, []);
    await fs.stat(path.join(root, 'Film.2007.en.forced.srt'));
    await assert.rejects(fs.stat(path.join(root, 'Filme'))); // leere Zielordner sind weg
    await fs.rm(root, { recursive: true });
  });

  it('erkennt einen Staffelordner direkt im Arbeitsordner', async () => {
    const root = await setup(['S02/1.mkv', 'S02/2.mkv', 'S02/3.mkv']);
    const { items } = await scan(root, 'de', async () => '', ['tv']);
    assert.equal(items.length, 1);
    assert.equal(items[0].needsName, true);
    await fs.rm(root, { recursive: true });
  });

  it('filtert nach Art', async () => {
    const root = await setup(['Film.2001.mkv', 'S01/1.mkv']);
    assert.equal((await scan(root, 'de', async () => '', ['movie'])).items.length, 1);
    assert.equal((await scan(root, 'de', async () => '', ['tv'])).items[0].kind, 'tv');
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
