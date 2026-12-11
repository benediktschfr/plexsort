import fs from 'node:fs/promises';
import path from 'node:path';
import * as p from '@clack/prompts';
import pc from 'picocolors';
import { buildPlan, moveFile, removeEmpty, savePoster, setMatch } from './library.js';
import { exactMatch, matchOverview, matchTitle } from './tmdb.js';
import { parseName, truncate } from './parse.js';

const LANGS = { de: 'German', en: 'English' };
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
    s.stop(pc.red(`${message} failed`), 2);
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

const label = (item) =>
  item.kind === 'tv' ? `${path.basename(item.source)} (${item.episodes.length} episodes)` : path.basename(item.source);

function matchLine(m, lang) {
  let s = matchTitle(m, lang);
  if (m.year > 0) s += ` (${m.year})`;
  if (m.original && m.original !== matchTitle(m, lang)) s += ` · ${m.original}`;
  return s;
}

export function intro(root) {
  p.intro(pc.bgYellow(pc.black(' plexsort ')));
  p.log.message(pc.dim(root));
}

export function outro(message) {
  p.outro(message);
}

export const cancelled = () => p.cancel('Cancelled. Nothing was moved.');
export const note = (message) => p.log.warn(message);
export const info = (message) => p.log.info(message);

/** Asks for the TMDB key until it is accepted. */
export async function promptKey(wasRejected) {
  if (wasRejected) p.log.error('TMDB rejected the API key.');
  p.log.message(pc.dim('Free at https://www.themoviedb.org/settings/api (API key or read access token)'));
  return (
    await ask(
      p.password({
        message: 'TMDB API key',
        validate: (v) => (v?.trim() ? undefined : 'Please enter your key.'),
      }),
    )
  ).trim();
}

export const keySaved = (file) => p.log.success(`Key saved to ${file}`);

async function search(client, item, ...queries) {
  return spin('Searching TMDB…', async () => {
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
  }, 'Searched TMDB');
}

/** Lets the user pick from up to 5 hits, search again, or skip. */
async function choose(client, item) {
  for (;;) {
    const options = item.candidates.map((m, i) => ({
      value: i,
      label: matchLine(m, item.lang),
      hint: truncate(matchOverview(m, item.lang), 70),
    }));
    options.push({ value: 'manual', label: 'Search manually' }, { value: 'skip', label: 'Skip this one' });

    const pick = await ask(
      p.select({
        message: item.candidates.length
          ? `Which one is ${path.basename(item.source)}?`
          : `No results for ${path.basename(item.source)}`,
        options,
      }),
    );
    if (pick === 'skip') {
      item.skip = true;
      return;
    }
    if (pick === 'manual') {
      const input = await ask(p.text({ message: 'Title and year', placeholder: 'Tenet 2020' }));
      if (input?.trim()) await search(client, item, parseName(input));
      continue;
    }
    setMatch(item, item.candidates[pick]);
    return;
  }
}

/** Searches for an item and takes an unambiguous hit without asking. */
export async function identify(client, item, n, total) {
  p.log.step(`${pc.dim(`[${n}/${total}]`)} ${label(item)}`);
  const used = await search(client, item, item.query, item.fallback);
  const exact = exactMatch(used, item.candidates);
  if (exact) {
    setMatch(item, exact);
  } else {
    await choose(client, item);
  }
  if (item.match && !item.skip) p.log.success(matchLine(item.match, item.lang));
  else p.log.info(pc.dim('skipped'));
}

function details(root, item, plan) {
  const rel = (f) => path.relative(root, f);
  if (item.skip || !item.match) return [pc.dim('skipped, stays where it is')];
  const m = item.match;
  const lines = [pc.bold(matchLine(m, item.lang))];
  const overview = matchOverview(m, item.lang);
  if (overview) lines.push(...wrap(truncate(overview, 200) + (overview.length > 200 ? '…' : ''), 70));
  lines.push(
    pc.dim(`https://www.themoviedb.org/${m.kind}/${m.id}`),
    pc.dim(`names: ${LANGS[item.lang]} · poster: ${LANGS[item.posterLang]}`),
    '',
  );
  const shown = 3;
  for (const mv of plan.moves.slice(0, shown)) lines.push(`${pc.green('→')} ${rel(mv.to)}`);
  if (plan.moves.length > shown) lines.push(pc.dim(`  … and ${plan.moves.length - shown} more`));
  for (const pr of plan.problems) lines.push(pc.yellow(`! ${pr}`));
  return lines;
}

async function correct(client, item) {
  const options = [{ value: 'match', label: 'Choose another match / search again' }];
  if (item.match && !item.skip) {
    options.push(
      { value: 'lang', label: `Use ${LANGS[flip[item.lang]]} names` },
      { value: 'poster', label: `Use ${LANGS[flip[item.posterLang]]} poster` },
      { value: 'skip', label: 'Skip this one' },
    );
  } else if (item.match) {
    options.push({ value: 'include', label: 'Include again' });
  }
  options.push({ value: 'back', label: 'Back' });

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
    await spin('Preparing preview…', async () => {
      for (const item of items) {
        if (!item.skip && item.match) plans.set(item, await buildPlan(root, item, client));
      }
    }, 'Preview ready');

    let files = 0;
    for (const item of items) {
      const plan = plans.get(item);
      files += plan?.moves.length ?? 0;
      p.note(details(root, item, plan).join('\n'), label(item));
    }

    const options = [];
    if (files > 0) options.push({ value: 'apply', label: `Apply (move ${files} file${files === 1 ? '' : 's'})` });
    options.push(
      { value: 'correct', label: 'Correct an entry…' },
      { value: 'quit', label: 'Quit without changes' },
    );
    const action = await ask(p.select({ message: 'What next?', options, initialValue: options[0].value }));

    if (action === 'apply') return plans;
    if (action === 'quit') {
      p.log.info('Nothing was moved.');
      return null;
    }
    const which = await ask(
      p.select({
        message: 'Which entry?',
        options: [...items.map((item, i) => ({ value: i, label: label(item) })), { value: -1, label: 'Back' }],
        maxItems: 10,
      }),
    );
    if (which >= 0) await correct(client, items[which]);
  }
}

/** Moves the files and downloads the posters. Returns the number of failures. */
export async function apply(client, items, plans) {
  let moved = 0;
  let failed = 0;
  for (const item of items) {
    const plan = plans.get(item);
    if (!plan || plan.moves.length === 0) continue;

    let done = 0;
    for (const mv of plan.moves) {
      try {
        await moveFile(mv);
        done++;
      } catch (err) {
        failed++;
        p.log.error(`${path.basename(mv.from)}: ${err.message}`);
      }
    }
    moved += done;
    if (done === 0) {
      await removeEmpty(plan.folder);
      continue;
    }
    p.log.success(path.basename(plan.folder));
    if (item.kind === 'tv') {
      await removeEmpty(item.source);
      const left = await fs.stat(item.source).then(() => true, () => false);
      if (left) p.log.info(pc.dim(`some files remain in ${item.source}`));
    }
    try {
      await spin('Downloading poster…', async () => {
        const { data, ext } = await client.poster(item.match, item.posterLang);
        await savePoster(plan.folder, ext, data);
      }, 'Poster saved');
    } catch (err) {
      p.log.warn(`poster: ${err.message}`);
    }
  }
  return { moved, failed };
}
