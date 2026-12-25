# Wahoo finder, live version

This folder is the whole app. It needs no server code and no API keys. Put it on any web host that uses https, and it loads live data by itself.

## Put it online (free)

1. Go to https://app.netlify.com/drop and sign in.
2. Drag this unzipped folder onto the page.
3. Open the address it gives you on your phone.

GitHub Pages and Cloudflare Pages work too.

## Put it on your phone

- iPhone: open the address in Safari, tap Share, then Add to Home Screen.
- Android: open it in Chrome, tap the menu, then Add to Home screen or Install app.

Open it once on shore before you leave. It keeps the last data it loaded, so it still opens with no signal.

## Good to know

- Trips are saved on each phone. Use "Move the log to another phone" on the Trips page to copy them across.
- Opening index.html straight from a file does not work. It has to be on a web host.
- Open-Meteo's free service is for non-commercial use. Selling the app would need their paid plan.
- model.js holds the scoring formula, live.js the data sources, app.js the screens.
