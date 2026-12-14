# Legend Pro · Big Beautiful League

Live page: https://dhpa69.github.io/legend-pro/

A static page for the Big Beautiful League (24 teams, 3 Sleeper best-ball leagues). It reads live from the public Sleeper API in the browser and refreshes every 60 seconds. It has standings, live matchups, the playoff bracket, and player points for each team.

- `bbl-core.js`: the playoff rules engine. It ignores Sleeper's own brackets and its records after week 13.
- `app.js`, `index.html`, `style.css`: the page itself.
- `players.json`: a small name map, refreshed daily by `.github/workflows/players.yml`.
- `tools/test-core.mjs`: a rules test that replays real Sleeper data.

The main Legend Pro app lives at https://ocean-giant-shale-eagle.grok.me/ . It's a grok.com server-rendered app and can't be re-hosted here.

## Cache busting / versions
`tools/stamp_version.py` hashes the JS/CSS/players files and writes that version into `version.json`, the `?v=` query on every JS/CSS reference in `index.html`, and the `app-version` meta tag.
The "Stamp version" GitHub Action runs it on every push to `main` and commits the result as `Stamp version [stamp-version]` (that commit is skipped by the action, so there is no loop).
`app.js` fetches `version.json` with `cache: 'no-store'` on every load, Refresh and 60s auto-refresh, and reloads the page (once per new version) when the deployed version differs.
If you edit files by hand and the action is unavailable, run `python3 tools/stamp_version.py` and commit `index.html` and `version.json`.
