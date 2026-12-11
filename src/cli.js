import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import pc from 'picocolors';
import { configPath, loadKey, saveKey } from './config.js';
import { scan } from './library.js';
import { Client, UnauthorizedError } from './tmdb.js';
import * as ui from './ui.js';

const HELP = `plexsort sorts the movies and TV shows in the current folder for Plex.

Usage: plexsort [--lang de|en]

Options:
  --lang <de|en>   language for names and episode titles (default: de)
  -h, --help       show this help
  -v, --version    show the version

Set TMDB_API_KEY or enter the key on first start (stored in ${configPath()}).`;

/** Takes the key from the environment or config, and asks for it when needed. */
async function connect() {
  let key = await loadKey();
  let prompted = false;
  let rejected = false;
  for (;;) {
    if (key) {
      const client = new Client(key);
      try {
        await client.check();
        if (prompted) ui.keySaved(await saveKey(key));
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

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      lang: { type: 'string', default: 'de' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
    allowPositionals: true,
  });
  if (values.help) return console.log(HELP);
  if (values.version) {
    return console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  }
  if (values.lang !== 'de' && values.lang !== 'en') throw new Error(`--lang must be de or en, not "${values.lang}"`);
  if (positionals.length > 0) {
    throw new Error(`unexpected argument "${positionals[0]}" (run plexsort inside the folder to sort)`);
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error('plexsort needs an interactive terminal');

  const root = process.cwd();
  ui.intro(root);

  const { items, notes } = await scan(root, values.lang);
  notes.forEach(ui.note);
  if (items.length === 0) return ui.outro('Nothing to sort here.');

  const client = await connect();
  for (const [i, item] of items.entries()) await ui.identify(client, item, i + 1, items.length);

  const plans = await ui.review(client, root, items);
  if (!plans) return ui.outro('Bye.');
  const { moved, failed } = await ui.apply(client, items, plans);
  if (failed > 0) throw new Error(`${moved} file(s) moved, ${failed} could not be moved`);
  ui.outro(pc.green(`Done. ${moved} file(s) moved.`));
}

export async function run() {
  try {
    await main();
  } catch (err) {
    if (err instanceof ui.Cancelled) {
      ui.cancelled();
      process.exit(130);
    }
    console.error(pc.red(`\n✖ ${err.message}`));
    process.exit(1);
  }
}
