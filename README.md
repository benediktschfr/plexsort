# 🎬 plexsort

Ein kleines interaktives Kommandozeilenprogramm, das Filme und Serien in eine [Plex](https://www.plex.tv/)-freundliche Struktur sortiert.

Videodateien in einen Ordner legen, dort `plexsort` starten, im Menü auswählen, die Vorschau bestätigen: plexsort verschiebt und benennt alles um und lädt die Poster herunter.

## Funktionen

- Hauptmenü: Filme suchen, Serien suchen, alles scannen, letzte Sortierung rückgängig machen, Ordner wechseln, Trockenlauf, API-Key und Sprache ändern
- Filme und Serien, abgeglichen mit [The Movie Database (TMDB)](https://www.themoviedb.org/)
- Findet Titel über den deutschen oder englischen Namen
- Liest den Titel aus den Metadaten der Datei, mit dem Dateinamen als Ersatz
- Eindeutige Treffer werden automatisch übernommen, sonst gibt es bis zu 5 Ergebnisse oder eine manuelle Suche
- Durchnummerierte Staffeln: Liegen in einem Ordner wie `S02` Dateien wie `01.mkv` bis `15.mkv`, prüft plexsort bei TMDB, ob die Staffel genau so viele Folgen hat, und zeigt eine Tabelle „aktueller Name → neuer Name“
- Unvollständige Staffeln (z. B. 5 von 12 Folgen) lassen sich nach Kontrolle der Tabelle ausdrücklich freigeben
- Doppelfolgen (`S01E01-E02`) werden als `s01e01-e02` umbenannt, aber nur, wenn TMDB beide Folgen kennt
- Untertitel (`.srt`, `.ass`, `.de.srt`, `.en.forced.srt` …) werden mit dem Video umbenannt und verschoben
- Rückgängig-Protokoll der letzten 20 Sortierungen
- Zusammenfassung am Ende (Filme, Serien, Folgen, Untertitel, Poster, Dauer)
- Vorschau vor dem Verschieben, in der jeder Eintrag korrigiert werden kann
- Deutsche (Standard) oder englische Titel und Folgennamen
- Lädt `poster.jpg` / `poster.png`: Englisch als Standard, Deutsch bei deutschsprachigen Produktionen
- Überschreibt nie vorhandene Videodateien oder Poster

## Voraussetzungen

- [Node.js](https://nodejs.org/) 20 oder neuer
- Ein kostenloser [TMDB-API-Key](https://www.themoviedb.org/settings/api)
- Optional: [`ffprobe`](https://ffmpeg.org/download.html) im `PATH`, um Titel aus den Metadaten zu lesen

Entwickelt unter Windows. Der Code enthält nichts Windows-Spezifisches, macOS und Linux sind aber ungetestet.

## Installation

Global direkt von GitHub installieren:

```sh
npm install -g github:benediktschfr/plexsort
```

Danach `plexsort` in einem beliebigen Ordner starten. Zum Aktualisieren denselben Befehl erneut ausführen, zum Entfernen: `npm uninstall -g plexsort`.

Oder einmalig ohne Installation ausprobieren:

```sh
npx github:benediktschfr/plexsort
```

## Benutzung

Ein Terminal in dem Ordner öffnen, der sortiert werden soll:

```sh
plexsort                    # aktueller Ordner, Titel auf Deutsch
plexsort --lang en          # Titel auf Englisch
plexsort D:\Downloads       # anderen Ordner sortieren
plexsort --dry-run          # nur anzeigen, nichts verschieben
```

Es erscheint das Hauptmenü:

- **Im Ordner nach Filmen suchen**
- **Im Ordner nach Serien suchen**
- **Filme und Serien scannen**
- **API-Key ändern**
- **Letzte Sortierung rückgängig machen**: schiebt Dateien und Untertitel zurück, löscht die geladenen Poster und leere Zielordner
- **Ordner wechseln** und **Trockenlauf umschalten**
- **Sprache der Titel ändern** (wird gespeichert)
- **Hilfe** und **Beenden**

Beim ersten Sortieren fragt `plexsort` nach dem TMDB-API-Key (API-Key oder Read Access Token). Er wird unter Windows in `%AppData%\plexsort\config.json` gespeichert, sonst in `~/.config/plexsort/config.json`. Alternativ die Umgebungsvariable `TMDB_API_KEY` setzen.

> **Hinweis:** Dateien werden **verschoben**, nicht kopiert. Es passiert nichts, bevor du in der Vorschau **Ausführen** wählst. Rückgängig machen geht über das Menü, solange die Dateien noch an ihrem Zielort liegen.

In der Vorschau kannst du pro Eintrag:

- einen anderen Treffer wählen oder manuell suchen (z. B. `Tenet 2020`)
- zwischen deutschen und englischen Namen wechseln
- die Postersprache wechseln
- den Eintrag überspringen

## Eingabe

```
mein-ordner/
├── The.Man.from.Earth.2007.1080p.BluRay.mkv     ← Film: lose Videodatei
├── Die Nanny/                                   ← Serie: Ordner mit Staffelordnern
│   ├── S01/
│   │   ├── nanny.S01E01.mkv
│   │   └── nanny.S1E2.mkv
│   └── S02/                                     ← durchnummeriert: 01.mkv … 15.mkv
│       ├── 01.mkv
│       └── 02.mkv
└── S03/                                         ← einzelne Staffel: der Serienname wird erfragt
    ├── 1.mkv
    └── 2.mkv
```

- Staffelordner dürfen `S01`, `S1`, `Season 1` oder `Staffel 1` heißen.
- Folgendateien mit `SxxExx` oder `SxEx` im Namen werden direkt zugeordnet. Die Staffelnummer kommt dann aus dem Dateinamen.
- Haben **alle** Dateien eines Staffelordners keine Kennung, gelten sie als durchnummeriert: Die Staffel kommt aus dem Ordnernamen, die Reihenfolge aus der Zahl im Dateinamen (`2` vor `10`). Jede Datei braucht eine eigene Zahl. Hat die Staffel bei TMDB genau so viele Folgen wie Dateien, werden sie der Reihe nach zugeordnet. Sind es weniger Dateien (z. B. 5 von 12), gilt die Zahl im Namen als Folgennummer. plexsort zeigt die Tabelle und verschiebt erst, wenn du im Menü **Unvollständige Staffel freigeben** wählst. Mehr Dateien als Folgen werden nie verschoben.
- Liegt ein Staffelordner direkt im Arbeitsordner, fragt plexsort nach dem Serientitel.

## Ausgabe

```
mein-ordner/
├── Filme/
│   └── The Man from Earth (2007) {tmdb-13363}/
│       ├── The Man from Earth (2007) {tmdb-13363}.mkv
│       └── poster.jpg
└── Serien/
    └── Serienname (Jahr) {tmdb-ID}/
        ├── poster.jpg
        ├── Season 00/
        └── Season 01/
            └── Serienname (Jahr) - s01e01 - Folgentitel.mkv
```

Der Zusatz `{tmdb-ID}` lässt Plex jeden Titel eindeutig erkennen. Die Staffelordner heißen bewusst `Season 01`, weil Plex diese Schreibweise sicher erkennt.

### Plex einrichten

`Filme` als Filmbibliothek und `Serien` als Serienbibliothek hinzufügen. Damit Plex die geladenen Poster verwendet, bei diesen Bibliotheken **Lokale Medien-Assets** aktivieren.

## Einschränkungen

- Eine Datei pro Film oder Folge: keine mehrteiligen Filme oder Editionen. Doppelfolgen nur mit `SxxExx-Exx` im Namen, nicht bei durchnummerierten Dateien
- Extras werden nicht verschoben. Untertitel nur, wenn sie im selben Ordner liegen und genauso heißen wie das Video (`Name.de.srt`)
- Filme müssen lose Dateien im aktuellen Ordner sein, nicht in Unterordnern
- `Filme` und `Serien` (sowie die früheren `Movies` und `TV-Shows`) werden nicht erneut gescannt, ein fehlgeschlagener Poster-Download wird also nicht wiederholt

## Entwicklung

```sh
git clone https://github.com/benediktschfr/plexsort.git
cd plexsort
npm install
npm test
node bin/plexsort.js
```

| Datei            | Inhalt                                      |
|------------------|---------------------------------------------|
| `bin/plexsort.js`| Ausführbarer Einstiegspunkt                |
| `src/cli.js`     | Argumente, Hauptmenü und Gesamtablauf      |
| `src/ui.js`      | Interaktive Terminaloberfläche             |
| `src/library.js` | Ordner scannen, benennen, Dateien verschieben|
| `src/parse.js`   | Auswerten von Datei- und Ordnernamen       |
| `src/tmdb.js`    | TMDB-API-Client                             |
| `src/history.js` | Rückgängig-Protokoll                         |
| `src/i18n.js`    | Alle deutschen Texte                        |
| `src/logo.js`    | ASCII-Logo                                  |
| `src/config.js`  | Speichern von API-Key und Sprache          |

Der Code ist reines JavaScript (ES-Module) ohne Build-Schritt, deshalb lässt er sich direkt von GitHub installieren. Die Oberfläche basiert auf [@clack/prompts](https://github.com/bombshell-dev/clack).

## Lizenz

[MIT](LICENSE)

## Quellenangabe

Dieses Produkt nutzt die TMDB-API, wird von TMDB aber weder unterstützt noch zertifiziert.

Film- und Seriendaten sowie Poster stammen von [TMDB](https://www.themoviedb.org/).
