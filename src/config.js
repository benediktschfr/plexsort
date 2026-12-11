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

/** The saved key, or '' if there is none. TMDB_API_KEY takes precedence. */
export async function loadKey() {
  if (process.env.TMDB_API_KEY) return process.env.TMDB_API_KEY.trim();
  try {
    return JSON.parse(await fs.readFile(configPath(), 'utf8')).tmdb_api_key ?? '';
  } catch {
    return '';
  }
}

export async function saveKey(key) {
  const file = configPath();
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await fs.writeFile(file, JSON.stringify({ tmdb_api_key: key }, null, 2), { mode: 0o600 });
  return file;
}
