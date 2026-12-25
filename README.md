# Wahoo finder

A phone app that ranks wahoo spots off Florida. Live at https://benrocks8599.github.io/wahoo-finder/

On iPhone, open it in Safari and use Share, then Add to Home Screen. On Android, open it in Chrome and choose Add to Home screen.

| File | What it does |
|---|---|
| `model.js` | The scoring formula and how it learns from trips |
| `live.js` | Live data: waves, wind, current, tides, alerts, satellites, weedlines |
| `app.js`, `index.html` | The screens and the map |
| `structure.json` | Charted wrecks (NOAA charts) and artificial reefs (NOAA list), 75 to 700 ft |
| `tools/build_data.py` | Finds weedlines in satellite passes. Runs three times a day under Actions and saves to the `data` branch |

If the weedline date in the app stops moving, open the Actions tab, choose Ocean data and press Run workflow. GitHub pauses scheduled jobs in projects that go 60 days with no changes.

Trips are saved on each phone and are not sent here. Open-Meteo's free service is for non-commercial use.
