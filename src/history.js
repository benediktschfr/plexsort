import fs from 'node:fs/promises';
import path from 'node:path';
import { configPath } from './config.js';
import { removeEmpty } from './library.js';

const KEEP = 20;

/** Ordner mit den Protokollen der letzten Sortierungen (eine JSON-Datei pro Lauf). */
export const historyDir = () => path.join(path.dirname(configPath()), 'history');

/**
 * Schreibt das Protokoll eines Laufs.
 * @param {{ root: string, moves: {from:string,to:string}[], posters: string[], folders: string[] }} entry
 */
export async function record(entry) {
  const dir = historyDir();
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const time = new Date();
  const file = path.join(dir, `${time.getTime()}.json`);
  await fs.writeFile(file, JSON.stringify({ ...entry, time: time.toISOString() }, null, 2), { mode: 0o600 });
  const old = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort().slice(0, -KEEP);
  await Promise.all(old.map((f) => fs.rm(path.join(dir, f), { force: true })));
  return file;
}

/** Das jüngste Protokoll oder null. */
export async function latest() {
  try {
    const dir = historyDir();
    const name = (await fs.readdir(dir)).filter((f) => f.endsWith('.json')).sort().at(-1);
    if (!name) return null;
    const file = path.join(dir, name);
    return { file, entry: JSON.parse(await fs.readFile(file, 'utf8')) };
  } catch {
    return null;
  }
}

const exists = (file) => fs.lstat(file).then(() => true, () => false);

/**
 * Macht einen Lauf rückgängig: verschiebt Dateien zurück (nie über Vorhandenes),
 * löscht die geladenen Poster und räumt leere Zielordner auf.
 * @returns {Promise<{ restored: number, failed: string[] }>}
 */
export async function undo({ file, entry }) {
  let restored = 0;
  const failed = [];
  for (const mv of [...entry.moves].reverse()) {
    try {
      if (!(await exists(mv.to))) throw new Error('nicht mehr vorhanden');
      if (await exists(mv.from)) throw new Error('Ursprungsort ist belegt');
      await fs.mkdir(path.dirname(mv.from), { recursive: true });
      await fs.rename(mv.to, mv.from);
      restored++;
    } catch (err) {
      failed.push(`${path.basename(mv.to)}: ${err.message}`);
    }
  }
  for (const poster of entry.posters ?? []) await fs.rm(poster, { force: true });
  for (const folder of entry.folders ?? []) await removeEmpty(folder);
  for (const dir of new Set((entry.folders ?? []).map((f) => path.dirname(f)))) await fs.rmdir(dir).catch(() => {});
  if (failed.length === 0) await fs.rm(file, { force: true });
  return { restored, failed };
}
