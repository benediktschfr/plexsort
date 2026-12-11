# 🎬 plexsort

A small interactive command line tool that sorts movies and TV shows into a [Plex](https://www.plex.tv/)-friendly structure.

Drop your video files into a folder, run `plexsort` there, confirm the preview, and it moves and renames everything and downloads the posters.

## Features

- Movies and TV shows, matched against [The Movie Database (TMDB)](https://www.themoviedb.org/)
- Finds titles by their German or English name
- Reads the title from the file's metadata, with the file name as a fallback
- Takes unambiguous matches automatically, otherwise offers up to 5 results or a manual search
- Shows a preview before anything is moved, where every entry can be corrected
- German (default) or English names and episode titles
- Downloads `poster.jpg` / `poster.png`: English by default, German for German-language productions
- Never overwrites existing video files or posters

## Requirements

- [Node.js](https://nodejs.org/) 20 or newer
- A free [TMDB API key](https://www.themoviedb.org/settings/api)
- Optional: [`ffprobe`](https://ffmpeg.org/download.html) on your `PATH`, to read titles from file metadata

Developed on Windows. It uses no Windows-specific code, but macOS and Linux are untested.

## Installation

Install it globally straight from GitHub:

```sh
npm install -g github:benediktschfr/plexsort
```

Then run `plexsort` in any folder. To update, run the same command again. To remove it: `npm uninstall -g plexsort`.

Or try it once without installing:

```sh
npx github:benediktschfr/plexsort
```

## Usage

Open a terminal in the folder you want to sort:

```sh
plexsort              # German names
plexsort --lang en    # English names
```

On the first run, `plexsort` asks for your TMDB API key (either the API key or the read access token). It is stored in `%AppData%\plexsort\config.json` on Windows and in `~/.config/plexsort/config.json` elsewhere. Alternatively, set the `TMDB_API_KEY` environment variable.

> **Note:** Files are **moved**, not copied. Nothing happens until you choose **Apply** in the preview. There is no undo.

In the preview you can, per entry:

- choose another match or search manually (e.g. `Tenet 2020`)
- switch between German and English names
- switch the poster language
- skip the entry

## Input

```
my-folder/
├── The.Man.from.Earth.2007.1080p.BluRay.mkv     ← movie: a loose video file
└── Die Nanny/                                   ← show: a folder with season folders
    ├── S01/
    │   ├── nanny.S01E01.mkv
    │   └── nanny.S1E2.mkv
    └── S00/
        └── nanny.S00E01.mkv                     ← special
```

- Season folders may be named `S01`, `S1`, `Season 1` or `Staffel 1`.
- Episode files need `SxxExx` or `SxEx` in their name. The season number is taken from the file name.

## Output

```
my-folder/
├── Movies/
│   └── The Man from Earth (2007) {tmdb-13363}/
│       ├── The Man from Earth (2007) {tmdb-13363}.mkv
│       └── poster.jpg
└── TV-Shows/
    └── Show Name (Year) {tmdb-ID}/
        ├── poster.jpg
        ├── Season 00/
        └── Season 01/
            └── Show Name (Year) - s01e01 - Episode Title.mkv
```

The `{tmdb-ID}` tag lets Plex identify each title unambiguously.

### Plex setup

Add `Movies` as a movie library and `TV-Shows` as a TV library. To have Plex use the downloaded posters, enable **local media assets** for those libraries.

## Limitations

- One file per movie or episode: no multi-part movies, double episodes or editions
- External subtitle files and extras are not moved or renamed
- Movies must be loose files in the current folder, not inside subfolders
- `Movies` and `TV-Shows` are not scanned again, so a poster that failed to download is not retried

## Development

```sh
git clone https://github.com/benediktschfr/plexsort.git
cd plexsort
npm install
npm test
node bin/plexsort.js
```

| File             | Content                                     |
|------------------|---------------------------------------------|
| `bin/plexsort.js`| Executable entry point                      |
| `src/cli.js`     | Arguments and overall flow                  |
| `src/ui.js`      | Interactive terminal interface              |
| `src/library.js` | Folder scanning, naming, moving files       |
| `src/parse.js`   | Parsing of file and folder names            |
| `src/tmdb.js`    | TMDB API client                             |
| `src/config.js`  | Storing the API key                         |

The code is plain JavaScript (ES modules) with no build step, which is why it can be installed directly from GitHub. The interface is built with [@clack/prompts](https://github.com/bombshell-dev/clack).

## License

[MIT](LICENSE)

## Attribution

This product uses the TMDB API but is not endorsed or certified by TMDB.

Movie and TV data and posters are provided by [TMDB](https://www.themoviedb.org/).
