import { readFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import path from 'node:path';
import pc from 'picocolors';
import { configPath, keyFromEnv, loadKey, loadLang, saveKey, saveLang } from './config.js';
import { t } from './i18n.js';
import { latest, undo } from './history.js';
import { scan } from './library.js';
import { Client, UnauthorizedError } from './tmdb.js';
import * as ui from './ui.js';

/** Gibt den TMDB-Client zurück. Fragt nach dem Key, wenn keiner gespeichert oder er ungültig ist. */
async function connect(state) {
  if (state.client) return state.client;
  let key = await loadKey();
  let prompted = false;
  let rejected = false;
  for (;;) {
    if (key) {
      const client = new Client(key);
      try {
        await client.check();
        if (prompted) ui.keySaved(await saveKey(key));
        state.client = client;
        return client;
      } catch (err) {
        if (!(err instanceof UnauthorizedError)) throw err;
        rejected = true;
      }
    }
    key = await ui.promptKey(rejected);
    prompted = true;
  }
}

/** Menüpunkt "API-Key ändern": fragt, prüft bei TMDB und speichert. */
async function changeKey(state) {
  if (keyFromEnv()) ui.note(t('menu.keyEnv'));
  let rejected = false;
  for (;;) {
    const key = await ui.promptKey(rejected);
    try {
      await new Client(key).check();
    } catch (err) {
      if (!(err instanceof UnauthorizedError)) throw err;
      rejected = true;
      continue;
    }
    ui.keySaved(await saveKey(key));
    state.client = null; // beim nächsten Mal mit dem neuen Key verbinden
    return;
  }
}

async function changeLang(state) {
  state.lang = state.lang === 'de' ? 'en' : 'de';
  await saveLang(state.lang);
  ui.success(t('menu.langSet', { lang: t(`langName.${state.lang}`) }));
}

const NOTHING = { movie: 'menu.nothingMovies', tv: 'menu.nothingShows' };

/** Sucht im Ordner nach Filmen und/oder Serien und sortiert sie. */
async function sort(state, kinds) {
  const { items, notes } = await scan(state.root, state.lang, undefined, kinds);
  notes.forEach(ui.note);
  if (items.length === 0) return ui.note(t(kinds.length === 1 ? NOTHING[kinds[0]] : 'menu.nothing'));

  const client = await connect(state);
  for (const [i, item] of items.entries()) await ui.identify(client, item, i + 1, items.length);

  const plans = await ui.review(client, state.root, items);
  if (!plans) return;
  const { moved, failed, summary } = await ui.apply(client, items, plans, { root: state.root, dryRun: state.dryRun });
  if (state.dryRun) return ui.success(t('apply.dryDone', { n: t('files', { n: moved }) }));
  if (summary) ui.summary(summary);
  if (failed > 0) throw new Error(t('err.partial', { moved: t('files', { n: moved }), failed: t('files', { n: failed }) }));
  ui.success(pc.green(t('done', { n: t('files', { n: moved }) })));
}

async function undoLast() {
  const found = await latest();
  if (!found) return ui.note(t('undo.none'));
  ui.undoPreview(found.entry);
  if (!(await ui.confirm(t('undo.confirm')))) return;
  const { restored, failed } = await undo(found);
  ui.success(t('undo.done', { n: t('files', { n: restored }) }));
  if (failed.length > 0) ui.note(t('undo.failed', { list: failed.join('; ') }));
}

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      lang: { type: 'string' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
    allowPositionals: true,
  });
  if (values.help) return console.log(t('help.text', { config: configPath() }));
  if (values.version) {
    return console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  }
  if (values.lang !== undefined && values.lang !== 'de' && values.lang !== 'en') {
    throw new Error(t('err.lang', { value: values.lang }));
  }
  if (positionals.length > 1) throw new Error(t('err.arg', { value: positionals[1] }));
  const root = path.resolve(positionals[0] ?? process.cwd());
  if (!(await stat(root).then((s) => s.isDirectory(), () => false))) throw new Error(t('err.dir', { value: positionals[0] }));
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error(t('err.tty'));

  const state = { root, lang: values.lang || (await loadLang()) || 'de', client: null, dryRun: Boolean(values['dry-run']) };
  ui.intro(state.root);

  for (;;) {
    let action;
    try {
      action = await ui.menu(state);
    } catch (err) {
      if (!(err instanceof ui.Cancelled)) throw err;
      action = 'quit';
    }
    if (action === 'quit') return ui.outro(t('menu.bye'));

    try {
      if (action === 'movies') await sort(state, ['movie']);
      else if (action === 'shows') await sort(state, ['tv']);
      else if (action === 'all') await sort(state, ['movie', 'tv']);
      else if (action === 'undo') await undoLast();
      else if (action === 'folder') {
        state.root = await ui.askFolder(state.root);
        ui.success(t('folder.set', { dir: state.root }));
      } else if (action === 'dry') state.dryRun = !state.dryRun;
      else if (action === 'key') await changeKey(state);
      else if (action === 'lang') await changeLang(state);
      else if (action === 'help') ui.message(t('help.text', { config: configPath() }));
    } catch (err) {
      if (err instanceof ui.Cancelled) ui.cancelled();
      else ui.error(err.message);
    }
  }
}

export async function run() {
  try {
    await main();
  } catch (err) {
    console.error(pc.red(`
✖ ${err.message}`));
    process.exit(1);
  }
}
