# Tightline — fishing app

A mobile-first, installable **Progressive Web App** for anglers. No build step, no accounts, no API keys — all data stays on the device.

## Features

- **Today / Bite forecast** – a 0–100 bite index combining solunar periods, moon phase, dawn/dusk, barometric pressure trend and wind. Includes a 24-hour fish-activity chart, major/minor feeding windows (highlighted live), and a 7-day outlook.
- **Live weather** – temperature, wind/gusts, cloud cover and 3-hour pressure trend from [Open-Meteo](https://open-meteo.com) (free, keyless).
- **Catch log** – species, length, weight, bait/lure, spot, photo (resized on-device), notes, catch & release. Conditions (moon, weather, pressure) are recorded automatically. Searchable; personal-best detection.
- **Spots** – private saved spots on an OpenStreetMap map (tap to drop a pin or use GPS), catches per spot, directions, and "forecast here".
- **Species guide** – 14 fresh- and saltwater species with habitat, top baits, best times, water temps and tips.
- **Stats** – totals, personal bests, top species and baits, catches by time of day and moon phase, release rate.
- **Settings** – imperial/metric, JSON backup export/import, erase data.
- Works **offline** (service worker), light & dark mode, add to home screen on iOS/Android.

Sun and moon times are calculated on-device (`js/astro.js`); verified against published times to within a few minutes.

## Run it

```bash
cd fishing-app
python3 -m http.server 8080
# open http://localhost:8080 — on a phone, use your computer's LAN IP
```

Geolocation and installation require HTTPS (or `localhost`). Deploy the folder as-is to any static host (GitHub Pages, Netlify, Cloudflare Pages).

## Project layout

```
index.html            app shell + tab bar
styles.css            theme (light/dark), layout
js/app.js             views, forms, routing, weather
js/astro.js           sun/moon positions, solunar periods, bite scoring
js/species.js         species guide data
js/db.js              IndexedDB storage
sw.js                 offline caching
manifest.webmanifest  install metadata
icons/                app icons
```

## Going native

To ship to the App Store / Play Store, wrap this folder with [Capacitor](https://capacitorjs.com): `npm i @capacitor/core @capacitor/cli && npx cap init && npx cap add ios android`, with `webDir` pointed at `fishing-app`.

> The species guide is general guidance only — always check local regulations for seasons, size and bag limits.
