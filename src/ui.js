import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { t } from './i18n.js';
import { logo } from './logo.js';
import { record } from './history.js';
import { buildPlan, moveFile, removeEmpty, savePoster, setMatch } from './library.js';
import { exactMatch, matchOverview, matchTitle } from './tmdb.js';
import { parseName, truncate } from './parse.js';

const langName = (lang) => t(`langName.${lang}`);
const flip = { de: 'en', en: 'de' };

/** Thrown when the user presses Ctrl+C or Esc in a prompt. */
export class Cancelled extends Error {}

/** Awaits a clack prompt and turns cancelling into an exception. */
async function ask(prompt) {
  const value = await prompt;
  if (p.isCancel(value)) throw new Cancelled();
  return value;
}

async function spin(message, work, done = message) {
  const s = p.spinner();
  s.start(message);
  try {
    const result = await work();
    s.stop(done);
    return result;
  } catch (err) {
    s.stop(pc.red(t('failed', { message })), 2);
    throw err;
  }
}

function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  return lines.concat(line || []);
}

const episodeCount = (item) => item.episodes.length + item.numbered.reduce((n, g) => n + g.files.length, 0);

const label = (item) =>
  item.kind === 'tv'
    ? `${path.basename(item.source)} (${t('episodes', { n: episodeCount(item) })})`
    : path.basename(item.source);

function matchLine(m, lang) {
  let s = matchTitle(m, lang);
  if (m.year > 0) s += ` (${m.year})`;
  if (m.original && m.original !== matchTitle(m, lang)) s += ` · ${m.original}`;
  return s;
}

/** Zeigt das Logo, den Titel und den Arbeitsordner. */
export function intro(root) {
  console.log(`\n${logo()}\n`);
  p.intro(pc.bgYellow(pc.black(' plexsort ')));
  p.log.message(pc.dim(root));
}

/** Das Hauptmenü. Gibt die gewählte Aktion zurück. */
export function menu(state) {
  return ask(
    p.select({
      message: t('menu.title'),
      options: [
        { value: 'movies', label: t('menu.movies') },
        { value: 'shows', label: t('menu.shows') },
        { value: 'all', label: t('menu.all') },
        { value: 'undo', label: t('menu.undo') },
        { value: 'folder', label: t('menu.folder'), hint: t('menu.folderHint', { dir: state.root }) },
        { value: 'dry', label: t('menu.dry'), hint: t('menu.dryHint', { state: t(state.dryRun ? 'menu.dryOn' : 'menu.dryOff') }) },
        { value: 'key', label: t('menu.key'), hint: t('menu.keyHint') },
        { value: 'lang', label: t('menu.lang'), hint: t('menu.langHint', { lang: langName(state.lang) }) },
        { value: 'help', label: t('menu.help') },
        { value: 'quit', label: t('menu.quit') },
      ],
    }),
  );
}

export const message = (text) => p.log.message(text);
export const summary = (text) => p.note(text, t('summary.title'));
export const success = (text) => p.log.success(text);

export function outro(message) {
  p.outro(message);
}

export const cancelled = () => p.cancel(t('cancelled'));
export const note = (message) => p.log.warn(message);
export const info = (message) => p.log.info(message);
export const error = (message) => p.log.error(message);

/** Asks for the TMDB key until it is accepted. */
export async function promptKey(wasRejected) {
  if (wasRejected) p.log.error(t('key.rejected'));
  p.log.message(pc.dim(t('key.hint')));
  return (
    await ask(
      p.password({
        message: t('key.prompt'),
        validate: (v) => (v?.trim() ? undefined : t('key.empty')),
      }),
    )
  ).trim();
}

export const keySaved = (file) => p.log.success(t('key.saved', { file }));

async function search(client, item, ...queries) {
  return spin(t('search.running'), async () => {
    item.candidates = [];
    let used = queries[0];
    for (const q of queries) {
      if (!q?.title) continue;
      used = q;
      const res = await client.search(item.kind, q);
      if (res.length > 0) {
        item.candidates = res;
        break;
      }
    }
    return used;
  }, t('search.done'));
}

/** Lets the user pick from up to 5 hits, search again, or skip. */
async function choose(client, item) {
  for (;;) {
    const options = item.candidates.map((m, i) => ({
      value: i,
      label: matchLine(m, item.lang),
      hint: truncate(matchOverview(m, item.lang), 70),
    }));
    options.push({ value: 'manual', label: t('pick.manual') }, { value: 'skip', label: t('pick.skip') });

    const pick = await ask(
      p.select({
        message: item.candidates.length
          ? t('pick.which', { name: path.basename(item.source) })
          : t('pick.none', { name: path.basename(item.source) }),
        options,
      }),
    );
    if (pick === 'skip') {
      item.skip = true;
      return;
    }
    if (pick === 'manual') {
      const input = await ask(p.text({ message: t('pick.titleYear'), placeholder: t('pick.placeholder') }));
      if (input?.trim()) await search(client, item, parseName(input));
      continue;
    }
    setMatch(item, item.candidates[pick]);
    return;
  }
}

let lastShowName = '';

/** Ein Staffelordner ohne Serienordner: der Serienname muss erfragt werden. */
async function askShowName(item) {
  const input = await ask(
    p.text({
      message: t('pick.showName', { name: path.basename(item.source) }),
      placeholder: t('pick.showPlaceholder'),
      initialValue: lastShowName,
      validate: (v) => (v?.trim() ? undefined : t('pick.showRequired')),
    }),
  );
  lastShowName = input.trim();
  item.query = parseName(lastShowName);
}

/** Searches for an item and takes an unambiguous hit without asking. */
export async function identify(client, item, n, total) {
  p.log.step(`${pc.dim(`[${n}/${total}]`)} ${label(item)}`);
  if (item.needsName) await askShowName(item);
  const used = await search(client, item, item.query, item.fallback);
  const exact = exactMatch(used, item.candidates);
  if (exact) {
    setMatch(item, exact);
  } else {
    await choose(client, item);
  }
  if (item.match && !item.skip) p.log.success(matchLine(item.match, item.lang));
  else p.log.info(pc.dim(t('step.skipped')));
}

/** Kürzt auf n Zeichen und hängt "…" an, wenn etwas fehlt. */
function fit(text, n) {
  const chars = Array.from(text);
  return chars.length <= n ? text : `${chars.slice(0, Math.max(1, n - 1)).join('')}…`;
}

/** Zweispaltige Tabelle: wie die Datei heißt → wie sie künftig heißt. */
function renderTable(rows) {
  const from = rows.map((r) => path.basename(r.from));
  const to = rows.map((r) => path.basename(r.to));
  const columns = process.stdout.columns || 100;
  const left = Math.min(Math.max(t('review.tableFrom').length, ...from.map((f) => f.length)), Math.floor(columns * 0.3));
  const right = Math.max(20, columns - left - 12);
  const line = (a, b) => `${fit(a, left).padEnd(left)}  ${pc.dim('→')}  ${fit(b, right)}`;
  return [
    pc.bold(line(t('review.tableFrom'), t('review.tableTo'))),
    pc.dim('─'.repeat(Math.min(columns - 8, left + right + 5))),
    ...rows.map((_, i) => line(from[i], to[i])),
  ];
}

function tableTitle(table) {
  if (!table.partial) return t('review.seasonFull', { season: table.season, n: table.total });
  const key = table.pending ? 'review.seasonPending' : 'review.seasonApproved';
  return t(key, { season: table.season, found: table.found, total: table.total });
}

function details(root, item, plan) {
  const rel = (f) => path.relative(root, f);
  if (item.skip || !item.match) return [pc.dim(t('review.skipped'))];
  const m = item.match;
  const lines = [pc.bold(matchLine(m, item.lang))];
  const overview = matchOverview(m, item.lang);
  if (overview) lines.push(...wrap(truncate(overview, 200) + (overview.length > 200 ? '…' : ''), 70));
  lines.push(
    pc.dim(`https://www.themoviedb.org/${m.kind}/${m.id}`),
    pc.dim(t('review.names', { names: langName(item.lang), poster: langName(item.posterLang) })),
    '',
  );
  for (const table of plan.tables) {
    lines.push(pc.bold(tableTitle(table)), ...renderTable(table.rows), '');
  }
  const inTable = new Set(plan.tables.flatMap((tb) => tb.rows));
  const others = plan.moves.filter((mv) => !inTable.has(mv));
  const shown = 3;
  for (const mv of others.slice(0, shown)) lines.push(`${pc.green('→')} ${rel(mv.to)}`);
  if (others.length > shown) lines.push(pc.dim(`  ${t('review.more', { n: others.length - shown })}`));
  if (plan.extras.length > 0) lines.push(pc.dim(`+ ${t('subs', { n: plan.extras.length })}`));
  for (const pr of plan.problems) lines.push(pc.yellow(`! ${pr}`));
  return lines;
}

async function correct(client, item) {
  const options = [{ value: 'match', label: t('correct.match') }];
  if (item.match && !item.skip) {
    options.push(
      { value: 'lang', label: t('correct.lang', { lang: langName(flip[item.lang]) }) },
      { value: 'poster', label: t('correct.poster', { lang: langName(flip[item.posterLang]) }) },
      { value: 'skip', label: t('correct.skip') },
    );
  } else if (item.match) {
    options.push({ value: 'include', label: t('correct.include') });
  }
  options.push({ value: 'back', label: t('review.back') });

  const action = await ask(p.select({ message: path.basename(item.source), options }));
  if (action === 'match') {
    if (item.candidates.length === 0) await search(client, item, item.query, item.fallback);
    await choose(client, item);
  } else if (action === 'lang') item.lang = flip[item.lang];
  else if (action === 'poster') item.posterLang = flip[item.posterLang];
  else if (action === 'skip') item.skip = true;
  else if (action === 'include') item.skip = false;
}

/**
 * Shows the preview and lets the user correct entries.
 * @returns {Promise<Map|null>} the plans, or null if the user quits
 */
export async function review(client, root, items) {
  for (;;) {
    const plans = new Map();
    await spin(t('review.preparing'), async () => {
      for (const item of items) {
        if (!item.skip && item.match) plans.set(item, await buildPlan(root, item, client));
      }
    }, t('review.ready'));

    let files = 0;
    for (const item of items) {
      const plan = plans.get(item);
      files += plan?.moves.length ?? 0;
      p.note(details(root, item, plan).join('\n'), label(item));
    }

    const options = [];
    // Unvollständige Staffeln: erst nach Blick in die Tabelle freigeben
    const pending = [];
    for (const item of items) {
      for (const table of plans.get(item)?.tables ?? []) if (table.pending) pending.push({ item, table });
    }
    if (files > 0) options.push({ value: 'apply', label: t('review.apply', { files: t('files', { n: files }) }) });
    for (const [i, { item, table }] of pending.entries()) {
      options.push({
        value: `approve:${i}`,
        label: t('review.approve', { name: path.basename(item.source), season: table.season, found: table.found, total: table.total }),
      });
    }
    options.push(
      { value: 'correct', label: t('review.correct') },
      { value: 'quit', label: t('review.quit') },
    );
    const action = await ask(p.select({ message: t('review.next'), options, initialValue: options[0].value }));

    if (action === 'apply') return plans;
    if (action.startsWith('approve:')) {
      const { item, table } = pending[Number(action.slice(8))];
      item.allowPartial.add(table.season);
      continue;
    }
    if (action === 'quit') {
      p.log.info(t('review.nothing'));
      return null;
    }
    const which = await ask(
      p.select({
        message: t('review.which'),
        options: [...items.map((item, i) => ({ value: i, label: label(item) })), { value: -1, label: t('review.back') }],
        maxItems: 10,
      }),
    );
    if (which >= 0) await correct(client, items[which]);
  }
}

const fileExists = (f) => fs.stat(f).then(() => true, () => false);

/**
 * Verschiebt die Dateien samt Untertiteln, lädt die Poster und schreibt das Protokoll für "Rückgängig".
 * Mit dryRun wird nur angezeigt, was passieren würde.
 * @returns {Promise<{ moved: number, failed: number, summary: string }>}
 */
export async function apply(client, items, plans, { root, dryRun = false } = {}) {
  const started = Date.now();
  const stats = { movies: 0, shows: new Set(), episodes: 0, subs: 0, posters: 0 };
  const log = { root, moves: [], posters: [], folders: [] };
  let moved = 0;
  let failed = 0;

  for (const item of items) {
    const plan = plans.get(item);
    if (!plan || plan.moves.length === 0) continue;

    if (dryRun) {
      const lines = [...plan.moves, ...plan.extras].map((mv) => `${path.relative(root, mv.from)}\n  ${pc.green('→')} ${path.relative(root, mv.to)}`);
      p.note(lines.join('\n'), `${t('apply.dryRun')}: ${label(item)}`);
      moved += plan.moves.length;
      continue;
    }

    let done = 0;
    for (const mv of plan.moves) {
      try {
        await moveFile(mv);
        log.moves.push(mv);
        done++;
        if (item.kind === 'movie') stats.movies++;
        else stats.episodes++;
      } catch (err) {
        failed++;
        p.log.error(`${path.basename(mv.from)}: ${err.message}`);
      }
    }
    // Untertitel nur, wenn ihr Video verschoben wurde
    const movedFrom = new Set(log.moves.map((m) => m.from));
    for (const mv of plan.extras) {
      if (!movedFrom.has(mv.of)) continue;
      try {
        await moveFile(mv);
        log.moves.push(mv);
        stats.subs++;
      } catch (err) {
        p.log.warn(`${path.basename(mv.from)}: ${err.message}`);
      }
    }
    moved += done;
    if (done === 0) {
      await removeEmpty(plan.folder);
      continue;
    }
    if (item.kind === 'tv') stats.shows.add(item.source);
    log.folders.push(plan.folder);
    p.log.success(path.basename(plan.folder));
    if (item.kind === 'tv') {
      await removeEmpty(item.source);
      if (await fileExists(item.source)) p.log.info(pc.dim(t('apply.remain', { dir: item.source })));
    }
    try {
      await spin(t('apply.poster'), async () => {
        const { data, ext } = await client.poster(item.match, item.posterLang);
        const saved = await savePoster(plan.folder, ext, data);
        if (saved) {
          log.posters.push(saved);
          stats.posters++;
        }
      }, t('apply.posterSaved'));
    } catch (err) {
      p.log.warn(t('apply.posterFail', { message: err.message }));
    }
  }

  if (!dryRun && log.moves.length > 0) {
    try {
      await record(log);
    } catch (err) {
      p.log.warn(t('apply.historyFail', { message: err.message }));
    }
  }

  const parts = [];
  if (stats.movies) parts.push(t('movies', { n: stats.movies }));
  if (stats.shows.size) parts.push(`${t('shows', { n: stats.shows.size })} (${t('episodes', { n: stats.episodes })})`);
  if (stats.subs) parts.push(t('subs', { n: stats.subs }));
  if (stats.posters) parts.push(t('posters', { n: stats.posters }));
  const seconds = ((Date.now() - started) / 1000).toFixed(1).replace('.', ',');
  const summary = parts.length > 0 ? `${parts.join(' · ')} · ${seconds} s` : '';
  return { moved, failed, summary };
}

export const confirm = (message) => ask(p.confirm({ message }));

/** Fragt nach einem Ordner und gibt den absoluten Pfad zurück. */
export async function askFolder(current) {
  const input = await ask(
    p.text({
      message: t('folder.prompt'),
      initialValue: current,
      validate: (v) => {
        try {
          return fsSync.statSync(path.resolve(v.trim())).isDirectory() ? undefined : t('folder.notDir');
        } catch {
          return t('folder.notDir');
        }
      },
    }),
  );
  return path.resolve(input.trim());
}

/** Zeigt, was "Rückgängig" tun würde. */
export function undoPreview(entry) {
  const videos = entry.moves.length;
  const lines = [
    pc.bold(new Date(entry.time).toLocaleString('de-DE')),
    pc.dim(entry.root),
    t('undo.count', { n: t('files', { n: videos }) }),
    ...entry.moves.slice(0, 5).map((m) => `${pc.green('←')} ${path.basename(m.to)}`),
    ...(videos > 5 ? [pc.dim(`  ${t('review.more', { n: videos - 5 })}`)] : []),
  ];
  p.note(lines.join('\n'), t('undo.title'));
}
