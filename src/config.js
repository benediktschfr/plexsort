import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export function configPath() {
  const base =
    process.platform === 'win32'
      ? process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')
      : process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'plexsort', 'config.json');
}

async function readConfig() {
  try {
    return JSON.parse(await fs.readFile(configPath(), 'utf8')) ?? {};
  } catch {
    return {};
  }
}

async function writeConfig(update) {
  const file = configPath();
  const config = { ...(await readConfig()), ...update };
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.writeFile(file, JSON.stringify(config, null, 2), { mode: 0o600 });
  return file;
}

/** True, wenn TMDB_API_KEY gesetzt ist (hat Vorrang vor dem gespeicherten Key). */
export const keyFromEnv = () => Boolean(process.env.TMDB_API_KEY?.trim());

/** The saved key, or '' if there is none. TMDB_API_KEY takes precedence. */
export async function loadKey() {
  if (keyFromEnv()) return process.env.TMDB_API_KEY.trim();
  return (await readConfig()).tmdb_api_key ?? '';
}

export const saveKey = (key) => writeConfig({ tmdb_api_key: key });

/** Gespeicherte Sprache für Titel und Folgennamen ('de' | 'en') oder ''. */
export async function loadLang() {
  const lang = (await readConfig()).lang;
  return lang === 'de' || lang === 'en' ? lang : '';
}

export const saveLang = (lang) => writeConfig({ lang });
