/** Alle Texte der Oberfläche. Platzhalter stehen in {geschweiften Klammern}. */
const de = {
  // Hilfe und Argumente
  'help.text': `plexsort sortiert Filme und Serien im aktuellen Ordner für Plex.

Aufruf: plexsort [Ordner] [--lang de|en] [--dry-run]

Ohne Ordner wird der aktuelle Ordner sortiert.

Optionen:
  --lang <de|en>   Sprache für Titel und Folgennamen (Standard: de)
  --dry-run        nur anzeigen, was passieren würde (nichts verschieben)
  -h, --help       Hilfe anzeigen
  -v, --version    Version anzeigen

TMDB_API_KEY setzen oder den Schlüssel beim ersten Start eingeben (gespeichert in {config}).`,
  'err.lang': '--lang muss de oder en sein, nicht "{value}"',
  'err.arg': 'unerwartetes Argument "{value}" (es kann nur ein Ordner angegeben werden)',
  'err.dir': '"{value}" ist kein Ordner',
  'err.tty': 'plexsort braucht ein interaktives Terminal',
  'err.partial': '{moved} verschoben, {failed} konnten nicht verschoben werden',

  // Menü
  'menu.title': 'Was möchtest du tun?',
  'menu.movies': 'Im Ordner nach Filmen suchen',
  'menu.shows': 'Im Ordner nach Serien suchen',
  'menu.all': 'Filme und Serien scannen',
  'menu.undo': 'Letzte Sortierung rückgängig machen',
  'menu.folder': 'Ordner wechseln',
  'menu.folderHint': 'Aktuell: {dir}',
  'menu.dry': 'Trockenlauf umschalten',
  'menu.dryHint': 'Jetzt: {state}',
  'menu.dryOn': 'an (es wird nichts verschoben)',
  'menu.dryOff': 'aus',
  'menu.key': 'API-Key ändern',
  'menu.lang': 'Sprache der Titel ändern',
  'menu.help': 'Hilfe',
  'menu.quit': 'Beenden',
  'menu.langHint': 'Titel und Folgennamen: {lang}',
  'menu.keyHint': 'TMDB-Zugang prüfen und speichern',
  'menu.keyEnv': 'Hinweis: TMDB_API_KEY ist als Umgebungsvariable gesetzt und hat Vorrang.',
  'menu.langSet': 'Titel und Folgennamen auf {lang} gestellt.',
  'menu.bye': 'Bis bald!',
  'menu.nothing': 'Hier gibt es nichts zu sortieren.',
  'menu.nothingMovies': 'Keine Filme gefunden (lose Videodateien im Ordner).',
  'menu.nothingShows': 'Keine Serien gefunden (Ordner mit Staffelordnern wie S01).',

  // Ablauf
  'done': 'Fertig. {n} verschoben.',
  'cancelled': 'Abgebrochen. Es wurde nichts verschoben.',
  'bye': 'Tschüss.',
  'files': '{n} Datei|{n} Dateien',
  'episodes': '{n} Folge|{n} Folgen',
  'movies': '{n} Film|{n} Filme',
  'shows': '{n} Serie|{n} Serien',
  'subs': '{n} Untertitel|{n} Untertitel',
  'posters': '{n} Poster|{n} Poster',
  'summary.title': 'Zusammenfassung',
  'langName.de': 'Deutsch',
  'langName.en': 'Englisch',

  // TMDB / Schlüssel
  'key.rejected': 'TMDB hat den API-Key abgelehnt.',
  'key.hint': 'Kostenlos unter https://www.themoviedb.org/settings/api (API-Key oder Read Access Token)',
  'key.prompt': 'TMDB-API-Key',
  'key.empty': 'Bitte gib deinen Key ein.',
  'key.saved': 'Key gespeichert in {file}',
  'key.ok': 'Key ist gültig.',
  'search.running': 'Suche bei TMDB…',
  'search.done': 'TMDB durchsucht',
  'failed': '{message} fehlgeschlagen',

  // Auswahl
  'pick.manual': 'Manuell suchen',
  'pick.skip': 'Diesen überspringen',
  'pick.which': 'Welcher ist {name}?',
  'pick.none': 'Keine Treffer für {name}',
  'pick.titleYear': 'Titel und Jahr',
  'pick.placeholder': 'Tenet 2020',
  'pick.showName': 'Zu welcher Serie gehört „{name}“?',
  'pick.showPlaceholder': 'Die Nanny',
  'pick.showRequired': 'Bitte gib einen Serientitel ein.',

  // Vorschau
  'step.skipped': 'übersprungen',
  'review.skipped': 'übersprungen, bleibt wo es ist',
  'review.names': 'Namen: {names} · Poster: {poster}',
  'review.more': '… und {n} weitere',
  'review.preparing': 'Vorschau wird erstellt…',
  'review.ready': 'Vorschau fertig',
  'review.apply': 'Ausführen ({files} verschieben)',
  'review.correct': 'Eintrag korrigieren…',
  'review.quit': 'Beenden ohne Änderungen',
  'review.next': 'Wie weiter?',
  'review.nothing': 'Es wurde nichts verschoben.',
  'review.which': 'Welcher Eintrag?',
  'review.back': 'Zurück',
  'review.seasonFull': 'Staffel {season}: alle {n} Folgen',
  'review.seasonPending': 'Staffel {season}: nur {found} von {total} Folgen vorhanden, noch nicht freigegeben',
  'review.seasonApproved': 'Staffel {season}: {found} von {total} Folgen (freigegeben)',
  'review.approve': 'Unvollständige Staffel freigeben: {name}, Staffel {season} ({found} von {total} Folgen)',
  'review.tableFrom': 'Aktueller Name',
  'review.tableTo': 'Neuer Name',
  'correct.match': 'Anderen Treffer wählen / neu suchen',
  'correct.lang': '{lang}e Namen verwenden',
  'correct.poster': '{lang}es Poster verwenden',
  'correct.skip': 'Diesen überspringen',
  'correct.include': 'Wieder aufnehmen',

  // Ausführen
  'apply.dryRun': 'Trockenlauf',
  'apply.dryDone': 'Trockenlauf beendet: {n} wären verschoben worden.',
  'apply.historyFail': 'Protokoll für „Rückgängig“ konnte nicht geschrieben werden: {message}',
  'apply.remain': 'In {dir} sind Dateien übrig geblieben',
  'apply.poster': 'Poster wird geladen…',
  'apply.posterSaved': 'Poster gespeichert',
  'apply.posterFail': 'Poster: {message}',

  // Ordner und Rückgängig
  'folder.prompt': 'Welcher Ordner soll sortiert werden?',
  'folder.notDir': 'Das ist kein Ordner.',
  'folder.set': 'Arbeitsordner: {dir}',
  'undo.title': 'Letzte Sortierung',
  'undo.none': 'Es gibt nichts rückgängig zu machen.',
  'undo.count': '{n} würden zurückgeschoben',
  'undo.confirm': 'Diese Sortierung rückgängig machen?',
  'undo.done': 'Rückgängig gemacht: {n} zurückgeschoben.',
  'undo.failed': 'Nicht zurückgeschoben: {list}',

  // Bibliothek
  'lib.looksLikeEpisode': 'sieht nach einer Folge aus, bitte in <Serie>/S01/ legen',
  'lib.noMatch': 'kein Treffer ausgewählt',
  'lib.movieExists': 'dieser Film ist bereits in der Bibliothek',
  'lib.notOnTmdb': '{code} gibt es bei TMDB nicht',
  'lib.episodeExists': '{code} existiert bereits',
  'lib.noEpisodeNumber': 'keine Folgennummer (S01E01) im Namen',
  'lib.targetExists': 'Ziel existiert bereits: {path}',
  'lib.countMismatch': 'Staffel {season}: {files} Dateien, aber TMDB kennt nur {episodes} Folgen. Es wird nichts verschoben.',
  'lib.orderUnclear': 'Staffel {season}: Reihenfolge nicht eindeutig (nicht jede Datei hat eine eigene Nummer im Namen)',
  'lib.seasonUnknown': 'Staffel {season} gibt es bei TMDB nicht',

  // TMDB-Client
  'tmdb.rejected': 'TMDB hat den API-Key abgelehnt',
  'tmdb.unreachable': 'TMDB nicht erreichbar ({reason})',
  'tmdb.answered': 'TMDB antwortete {status} {text}',
  'tmdb.noPoster': 'kein Poster verfügbar',
  'tmdb.posterFail': 'Poster-Download fehlgeschlagen: {status} {text}',
};

const catalog = de;

/** Übersetzt einen Schlüssel. Mit `a|b` im Text wird bei {n} === 1 a, sonst b gewählt. */
export function t(key, params = {}) {
  let text = catalog[key];
  if (text === undefined) return key;
  if (text.includes('|') && typeof params.n === 'number') {
    const [one, many] = text.split('|');
    text = params.n === 1 ? one : many;
  }
  return text.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''));
}
