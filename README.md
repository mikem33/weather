# weather

A small weather page: the expanded view of the weather dropdown in my desktop bar
(Quickshell). It shows the same information as the dropdown, from the same source
([Open-Meteo](https://open-meteo.com/)):

- now: icon, temperature, condition, "feels like", place;
- wind, humidity, sunrise and sunset;
- the next 24 hours;
- the next 6 days, with the chance of rain and a min–max bar on one scale for all days.

The browser calls the Open-Meteo API directly; there is no backend.

Based on [pandora-boilerplate](https://github.com/mikem33/pandora-boilerplate) 2.0.0
(Vite + Stylus).

## Usage

Live at <https://miguelmorera.com/projects/weather/> (canonical) and
<https://weather.miguelmorera.com> (same build). The desktop bar's dropdown links to the
bare address, without parameters, so the page asks for the visitor's location.

A place can still be given in the URL:

```
https://weather.miguelmorera.com/?lat=38.84078&lon=0.10574&place=Dénia&tz=Europe/Madrid
```

| Parameter | Required | Meaning |
|-----------|----------|---------|
| `lat`     | no¹      | Latitude |
| `lon`     | no¹      | Longitude |
| `place`   | no       | Name shown on the page (defaults to the coordinates) |
| `tz`      | no       | IANA time zone (defaults to `auto`) |

¹ Without `lat` and `lon` the page asks the browser for your location and names it with
[Nominatim](https://nominatim.org/) (OpenStreetMap). If you refuse, it fails, or there is
no answer within 10 seconds, it shows Dénia; a location that arrives later replaces it.

## Development

The project runs in a `create-docker` Vite environment: this repo is the `src/` folder of
`~/Dev/weather`, and pnpm runs inside the `vite` container (its `node_modules` are built
for Alpine). create-docker's `pnpm` wrapper forwards the commands there, so from this
folder:

```bash
start-docker weather   # start the containers
pnpm install           # dependencies
pnpm dev               # dev server, served at https://weather.test (Ctrl+C stops it)
pnpm build             # production build in build/
stop-docker weather    # stop the containers
```

Without the wrapper: `docker compose -f ~/Dev/weather/docker-compose.yml exec vite pnpm …`.

Never run `pnpm install` on the host: the container's `node_modules` are built for musl.

## Publishing

Two scripts from pandora-boilerplate, both run on the host by the wrapper (they commit and
push, and the container has no git or SSH keys):

```bash
pnpm release <major|minor|patch>   # bump package.json, date the [Unreleased] section of
                                   # CHANGELOG.md, commit "Release vX.Y.Z" and tag it
git push --follow-tags             # push main and the tag
pnpm prod                          # build into build/, commit it on the prod branch, push prod
```

`main` holds the source; `prod` is an orphan branch with only the build, checked out as a
git worktree in `build/` (`pnpm prod` creates it if missing). Both need a clean working
tree. The server's copy is a clone of `prod`: after `pnpm prod`, `git pull` there.

## Project structure

```
source/
├── index.html                      # Markup, with empty containers filled by the script
└── assets/
    ├── css/
    │   ├── style.styl              # Stylus entry point: imports the partials in order
    │   └── styl/
    │       ├── utilities/          # _variables (palette, sizes), _mixins (webfont()…)
    │       ├── components/         # _fonts, _typography, _header, _logo, _normalize…
    │       ├── general/_main.styl  # Reset, wrapper and layout helpers
    │       └── pages/_weather.styl # Every block of the weather page
    ├── fonts/                      # Self-hosted woff2 fonts
    ├── images/favicons/
    └── javascript/
        ├── main.js                 # Reads the URL, fetches the forecast, renders it
        └── scrollbar.js            # Custom scrollbar and drag/wheel scrolling for the hours
scripts/
├── release.mjs                     # pnpm release
└── prod.mjs                        # pnpm prod
build/                              # Worktree of the prod branch (not tracked on main)
vite.config.js
```

## Fonts

Tanker (from [Fontshare](https://www.fontshare.com/fonts/tanker)); Rubik 400/500/600,
Roboto Mono, Doto and Cherry Bomb One (from Google Fonts). All self-hosted as woff2 in
`source/assets/fonts/` and declared in `components/_fonts.styl` with the `webfont()` mixin;
the page never loads fonts from Google.

## Data

Weather data by [Open-Meteo](https://open-meteo.com/), under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The page footer credits it.

## License

ISC.
