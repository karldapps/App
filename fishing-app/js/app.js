import { solunar, moonPhase } from './astro.js';
import { SPECIES, findSpecies } from './species.js';
import { db, uid } from './db.js';

/* ================= state & settings ================= */

const DEFAULT_LOC = { lat: 44.98, lon: -93.27, label: 'Default location', approx: true };
const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('tl:' + key);
      return v ? JSON.parse(v) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('tl:' + key, JSON.stringify(value));
    } catch {}
  },
};

const state = {
  settings: store.get('settings', {
    units: navigator.language === 'en-US' ? 'imperial' : 'metric',
    clock: undefined,
  }),
  loc: store.get('loc', DEFAULT_LOC),
  dayOffset: 0,
  weather: store.get('weather', null),
  catches: [],
  spots: [],
  logFilter: '',
};

const $view = document.getElementById('view');
const $sheet = document.getElementById('sheet');

/* ================= helpers ================= */

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—');
const fmtDate = (d, opts = { weekday: 'short', month: 'short', day: 'numeric' }) => new Date(d).toLocaleDateString([], opts);
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

const imperial = () => state.settings.units === 'imperial';
const units = {
  len: (cm) => (cm == null || cm === '' ? null : imperial() ? `${(cm / 2.54).toFixed(1)} in` : `${(+cm).toFixed(1)} cm`),
  wt: (kg) => {
    if (kg == null || kg === '') return null;
    if (!imperial()) return `${(+kg).toFixed(2)} kg`;
    const totalOz = kg * 35.274;
    const lb = Math.floor(totalOz / 16);
    const oz = Math.round(totalOz - lb * 16);
    if (oz === 16) return `${lb + 1} lb`;
    return lb ? `${lb} lb ${oz} oz` : `${oz} oz`;
  },
  temp: (c) => (c == null ? '—' : imperial() ? `${Math.round(c * 1.8 + 32)}°F` : `${Math.round(c)}°C`),
  speed: (kmh) => (kmh == null ? '—' : imperial() ? `${Math.round(kmh / 1.609)} mph` : `${Math.round(kmh)} km/h`),
  dist: (km) => (imperial() ? `${(km / 1.609).toFixed(1)} mi` : `${km.toFixed(1)} km`),
  lenInput: (cm) => (cm == null || cm === '' ? '' : imperial() ? +(cm / 2.54).toFixed(1) : +(+cm).toFixed(1)),
  wtInput: (kg) => (kg == null || kg === '' ? '' : imperial() ? +(kg * 2.20462).toFixed(2) : +(+kg).toFixed(2)),
  lenFromInput: (v) => (v === '' ? null : imperial() ? +v * 2.54 : +v),
  wtFromInput: (v) => (v === '' ? null : imperial() ? +v / 2.20462 : +v),
};

const compass = (deg) =>
  deg == null ? '' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((deg % 360) + 360) % 360 / 45) % 8];

function haversine(a, b) {
  const R = 6371;
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function nearestSpot(lat, lon, maxKm = 1) {
  let best = null;
  for (const s of state.spots) {
    const d = haversine({ lat, lon }, s);
    if (d <= maxKm && (!best || d < best.d)) best = { spot: s, d };
  }
  return best?.spot || null;
}

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Geolocation unavailable'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 120000 }
    );
  });
}

/* ================= weather (Open-Meteo, no key needed) ================= */

const WMO = {
  0: ['Clear', '☀️'], 1: ['Mostly clear', '🌤️'], 2: ['Partly cloudy', '⛅'], 3: ['Overcast', '☁️'],
  45: ['Fog', '🌫️'], 48: ['Fog', '🌫️'], 51: ['Drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Drizzle', '🌦️'],
  61: ['Light rain', '🌧️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'], 71: ['Snow', '🌨️'], 73: ['Snow', '🌨️'],
  75: ['Heavy snow', '❄️'], 80: ['Showers', '🌦️'], 81: ['Showers', '🌦️'], 82: ['Heavy showers', '⛈️'],
  95: ['Thunderstorm', '⛈️'], 96: ['Thunderstorm', '⛈️'], 99: ['Thunderstorm', '⛈️'],
};

async function fetchWeather(lat, lon) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
    '&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,pressure_msl,cloud_cover,weather_code' +
    '&hourly=pressure_msl&past_hours=6&forecast_hours=6&timezone=auto';
  const res = await fetch(url);
  if (!res.ok) throw new Error('Weather unavailable');
  const j = await res.json();
  const c = j.current;
  const times = j.hourly.time.map((t) => new Date(t).getTime());
  const nowMs = new Date(c.time).getTime();
  let idxNow = times.findIndex((t) => t >= nowMs);
  if (idxNow < 0) idxNow = times.length - 1;
  const p3 = j.hourly.pressure_msl[Math.max(0, idxNow - 3)];
  const w = {
    at: Date.now(),
    lat, lon,
    temp: c.temperature_2m,
    wind: c.wind_speed_10m,
    gust: c.wind_gusts_10m,
    windDir: c.wind_direction_10m,
    pressure: c.pressure_msl,
    trend: p3 != null ? c.pressure_msl - p3 : 0,
    cloud: c.cloud_cover,
    code: c.weather_code,
  };
  state.weather = w;
  store.set('weather', w);
  return w;
}

function pressureInfo(trend) {
  if (trend <= -3) return { label: 'Falling fast', mod: -4, note: 'A front is moving in — fish often feed hard just before it hits.' };
  if (trend <= -0.8) return { label: 'Falling', mod: 10, note: 'Falling pressure usually triggers active feeding.' };
  if (trend < 0.8) return { label: 'Steady', mod: 3, note: 'Stable pressure — fish keep to their normal patterns.' };
  if (trend < 3) return { label: 'Rising', mod: -6, note: 'Rising pressure after a front: slow down and fish tighter to cover.' };
  return { label: 'Rising fast', mod: -12, note: 'Post-front high pressure — expect a tough bite. Downsize your baits.' };
}

function weatherIsFresh() {
  const w = state.weather;
  return w && Date.now() - w.at < 30 * 60000 && haversine(w, state.loc) < 10;
}

/* ================= router ================= */

const routes = { today: renderToday, log: renderLog, spots: renderSpots, species: renderSpecies, stats: renderStats };
let mapInstance = null;

function route() {
  const tab = (location.hash.slice(1) || 'today').split('/')[0];
  const fn = routes[tab] || renderToday;
  document.querySelectorAll('.tabbar a').forEach((a) => {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (mapInstance) {
    mapInstance.remove();
    mapInstance = null;
  }
  fn();
  window.scrollTo(0, 0);
}

/* ================= TODAY ================= */

function ratingWord(score) {
  if (score >= 80) return ['Excellent', 'Get out there — conditions are lining up.'];
  if (score >= 62) return ['Good', 'Solid chances, especially in the feeding windows.'];
  if (score >= 42) return ['Fair', 'Pick your windows and fish them hard.'];
  return ['Slow', 'Tough bite expected — slow down and fish finesse.'];
}

function gaugeSVG(score) {
  const r = 56;
  const C = 2 * Math.PI * r;
  return `<svg viewBox="0 0 132 132" aria-hidden="true">
    <circle cx="66" cy="66" r="${r}" fill="none" stroke="var(--surface-2)" stroke-width="12"/>
    <circle cx="66" cy="66" r="${r}" fill="none" stroke="var(--accent)" stroke-width="12" stroke-linecap="round"
      stroke-dasharray="${(C * score) / 100} ${C}"/>
  </svg>`;
}

function renderToday() {
  const now = new Date();
  const day = new Date();
  day.setDate(day.getDate() + state.dayOffset);
  const isToday = state.dayOffset === 0;
  const { lat, lon } = state.loc;
  const sol = solunar(day, lat, lon);

  const w = isToday && state.weather && haversine(state.weather, state.loc) < 10 ? state.weather : null;
  const p = w ? pressureInfo(w.trend) : null;

  let score;
  if (isToday) {
    const live = sol.activityAt(now);
    score = Math.round(0.55 * live + 0.45 * sol.dayScore + (p ? p.mod : 0));
    if (w && w.wind > 35) score -= 10;
  } else {
    score = sol.dayScore;
  }
  score = Math.max(3, Math.min(99, score));
  const [word, blurb] = ratingWord(score);

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    const s = solunar(d, lat, lon).dayScore;
    const color = s >= 80 ? 'var(--accent)' : s >= 62 ? 'var(--minor)' : 'var(--line)';
    return `<button data-day="${i}" aria-pressed="${i === state.dayOffset}">
      <small>${i === 0 ? 'Today' : fmtDate(d, { weekday: 'short' })}</small>
      <b>${d.getDate()}</b><i style="background:${color}"></i></button>`;
  }).join('');

  const nowHour = now.getHours();
  const max = Math.max(...sol.hourly, 1);
  const bars = sol.hourly
    .map((v, h) => {
      const cls = [v >= 60 ? 'hot' : '', isToday && h === nowHour ? 'now' : ''].join(' ');
      return `<div class="${cls}" style="height:${Math.max(4, (v / max) * 100)}%" title="${h}:00 — ${Math.round(v)}"></div>`;
    })
    .join('');

  const windows = sol.periods.length
    ? sol.periods
        .map((per) => {
          const live = isToday && now >= per.start && now <= per.end;
          return `<div class="window ${per.type} ${live ? 'live' : ''}">
            <span class="dot"></span>
            <div><b>${per.type === 'major' ? 'Major' : 'Minor'}</b>${live ? '<span class="badge">Now</span>' : ''}
              <div class="small muted">${per.label}</div></div>
            <span class="time">${fmtTime(per.start)} – ${fmtTime(per.end)}</span></div>`;
        })
        .join('')
    : '<p class="muted">No solunar periods for this day.</p>';

  const weatherCard = isToday
    ? w
      ? `<div class="card">
          <div class="card-title"><h3>Weather</h3><span class="small muted">${WMO[w.code]?.[1] || ''} ${WMO[w.code]?.[0] || ''}</span></div>
          <div class="stat-big">${units.temp(w.temp)}</div>
          <dl class="kv">
            <dt>Wind</dt><dd>${units.speed(w.wind)} ${compass(w.windDir)}</dd>
            <dt>Gusts</dt><dd>${units.speed(w.gust)}</dd>
            <dt>Clouds</dt><dd>${Math.round(w.cloud)}%</dd>
          </dl></div>
        <div class="card">
          <div class="card-title"><h3>Pressure</h3></div>
          <div class="stat-big">${imperial() ? (w.pressure * 0.02953).toFixed(2) + '<small class="small muted"> inHg</small>' : Math.round(w.pressure) + '<small class="small muted"> hPa</small>'}</div>
          <dl class="kv">
            <dt>3h trend</dt><dd class="${w.trend > 0.8 ? 'trend-up' : w.trend < -0.8 ? 'trend-down' : ''}">${w.trend > 0 ? '▲' : w.trend < 0 ? '▼' : '■'} ${p.label}</dd>
          </dl>
          <p class="small muted" style="margin:8px 0 0">${p.note}</p></div>`
      : `<div class="card" style="grid-column: 1 / -1"><div class="card-title"><h3>Weather</h3></div>
          <p class="muted small" style="margin:0" id="wx-status">Loading live weather…</p></div>`
    : '';

  const mp = sol.phase;
  $view.innerHTML = `
    <div class="daypicker" role="group" aria-label="Choose day">${days}</div>

    <section class="card hero">
      <div class="gauge">${gaugeSVG(score)}<div class="val"><b>${score}</b><span>Bite index</span></div></div>
      <div>
        <h2>${word} ${isToday ? 'right now' : 'on ' + fmtDate(day, { weekday: 'long' })}</h2>
        <p>${blurb}</p>
        <button class="chip loc-chip" id="loc-btn">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s7-6.4 7-12a7 7 0 1 0-14 0c0 5.6 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/></svg>
          ${esc(state.loc.label)}
        </button>
      </div>
    </section>

    <section class="card">
      <div class="card-title"><h3>Fish activity · ${isToday ? 'today' : fmtDate(day)}</h3>
        <span class="small muted"><span style="color:var(--major)">●</span> major&nbsp;&nbsp;<span style="color:var(--minor)">●</span> minor</span></div>
      <div class="bars">${bars}</div>
      <div class="bars-axis"><span>12a</span><span>6a</span><span>12p</span><span>6p</span><span>12a</span></div>
    </section>

    <section class="card">
      <div class="card-title"><h3>Feeding windows</h3></div>
      <div class="windows">${windows}</div>
    </section>

    <div class="grid-2" style="margin-bottom:14px">
      ${weatherCard}
      <div class="card">
        <div class="card-title"><h3>Moon</h3></div>
        <div class="stat-big">${mp.emoji} ${Math.round(mp.illumination * 100)}%</div>
        <div class="small" style="margin-bottom:6px;font-weight:600">${mp.name}</div>
        <dl class="kv">
          <dt>Rise</dt><dd>${fmtTime(sol.moon.moonrise)}</dd>
          <dt>Set</dt><dd>${fmtTime(sol.moon.moonset)}</dd>
        </dl>
      </div>
      <div class="card">
        <div class="card-title"><h3>Sun</h3></div>
        <dl class="kv">
          <dt>Sunrise</dt><dd>${fmtTime(sol.sun.sunrise)}</dd>
          <dt>Sunset</dt><dd>${fmtTime(sol.sun.sunset)}</dd>
          <dt>Solar noon</dt><dd>${fmtTime(sol.sun.noon)}</dd>
        </dl>
        <p class="small muted" style="margin:8px 0 0">Dawn and dusk are prime time for most species.</p>
      </div>
    </div>

    ${renderTipCard(sol, w)}
  `;

  $view.querySelectorAll('[data-day]').forEach((b) =>
    b.addEventListener('click', () => {
      state.dayOffset = +b.dataset.day;
      renderToday();
    })
  );
  document.getElementById('loc-btn').addEventListener('click', () => openLocationSheet());

  if (isToday && !weatherIsFresh()) {
    fetchWeather(lat, lon)
      .then(() => ['', '#today'].includes(location.hash) && state.dayOffset === 0 && renderToday())
      .catch(() => {
        const el = document.getElementById('wx-status');
        if (el) el.textContent = 'Live weather unavailable offline. Solunar forecast still works.';
      });
  }
}

function renderTipCard(sol, w) {
  // Personal insight from the log beats generic tips
  const sameMonth = state.catches.filter((c) => new Date(c.time).getMonth() === new Date().getMonth());
  let tip;
  if (sameMonth.length >= 3) {
    const baits = tally(sameMonth.map((c) => c.bait).filter(Boolean));
    const spp = tally(sameMonth.map((c) => c.species));
    tip = `<span>📓</span><div>This month you've logged <b>${sameMonth.length}</b> catches — mostly <b>${esc(spp[0][0])}</b>${
      baits[0] ? `, best on <b>${esc(baits[0][0])}</b>` : ''
    }.</div>`;
  } else if (sol.phase.strength > 0.8) {
    tip = `<span>🌊</span><div>Near a ${sol.phase.fraction < 0.25 || sol.phase.fraction > 0.75 ? 'new' : 'full'} moon: stronger tides and current — fish moving water and points.</div>`;
  } else if (w && w.wind > 20) {
    tip = `<span>💨</span><div>Windy today. Fish the windblown shoreline — wind pushes baitfish and predators follow.</div>`;
  } else {
    tip = `<span>🎣</span><div>Plan your trip around the major windows above, and be on the water before sunrise.</div>`;
  }
  return `<section class="card"><div class="card-title"><h3>Tip</h3></div><div class="tip">${tip}</div></section>`;
}

/* ================= LOG ================= */

function tally(arr) {
  const m = new Map();
  for (const x of arr) m.set(x, (m.get(x) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

function catchItem(c) {
  const sp = findSpecies(c.species);
  const spot = state.spots.find((s) => s.id === c.spotId);
  const meas = [units.len(c.length), units.wt(c.weight)].filter(Boolean);
  return `<button class="item" data-catch="${c.id}">
    <div class="thumb">${c.photo ? `<img src="${c.photo}" alt="" loading="lazy">` : sp?.emoji || '🐟'}</div>
    <div><h3>${esc(c.species)}</h3>
      <p>${fmtTime(c.time)}${spot ? ' · ' + esc(spot.name) : ''}${c.bait ? ' · ' + esc(c.bait) : ''}</p>
      ${c.released ? '<p>↩︎ Released</p>' : ''}</div>
    <div class="meas">${meas[0] || ''}<small>${meas[1] || ''}</small></div>
  </button>`;
}

function renderLog() {
  const q = state.logFilter.trim().toLowerCase();
  const list = state.catches
    .filter((c) => !q || [c.species, c.bait, c.notes, state.spots.find((s) => s.id === c.spotId)?.name].join(' ').toLowerCase().includes(q))
    .sort((a, b) => new Date(b.time) - new Date(a.time));

  let html = `<div class="section-head"><h2>Catch log</h2><span class="muted small">${state.catches.length} total</span></div>`;
  if (!state.catches.length) {
    html += `<div class="empty"><div class="big">🎣</div><h3>No catches yet</h3>
      <p>Tap <b>+</b> to log your first fish. Weather, moon phase and location are saved automatically.</p></div>`;
    $view.innerHTML = html;
    return;
  }
  html += `<input class="search" type="search" placeholder="Search species, bait, spot…" value="${esc(state.logFilter)}" id="log-search">`;
  let lastDay = null;
  html += '<div class="list">';
  for (const c of list) {
    const d = new Date(c.time).toDateString();
    if (d !== lastDay) {
      html += `<div class="group-label">${sameDay(c.time, new Date()) ? 'Today' : fmtDate(c.time, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div>`;
      lastDay = d;
    }
    html += catchItem(c);
  }
  html += '</div>';
  if (!list.length) html += '<p class="muted" style="text-align:center">No matches.</p>';
  $view.innerHTML = html;

  const search = document.getElementById('log-search');
  search.addEventListener('input', () => {
    state.logFilter = search.value;
    const pos = search.selectionStart;
    renderLog();
    const s2 = document.getElementById('log-search');
    s2.focus();
    s2.setSelectionRange(pos, pos);
  });
  bindCatchItems();
}

function bindCatchItems(root = $view) {
  root.querySelectorAll('[data-catch]').forEach((el) =>
    el.addEventListener('click', () => openCatchDetail(el.dataset.catch))
  );
}

/* ================= SPOTS ================= */

function renderSpots() {
  const spots = [...state.spots].map((s) => ({
    ...s,
    count: state.catches.filter((c) => c.spotId === s.id).length,
    dist: haversine(state.loc, s),
  }));
  spots.sort((a, b) => a.dist - b.dist);

  $view.innerHTML = `
    <div class="section-head"><h2>Fishing spots</h2>
      <button class="btn small primary" id="add-spot">+ Add spot</button></div>
    <div id="map"><div class="map-fallback">Map loads when you're online.<br><span class="small">Your spots are still listed below.</span></div></div>
    ${
      spots.length
        ? `<div class="list">${spots
            .map(
              (s) => `<button class="item" data-spot="${s.id}">
          <div class="thumb">📍</div>
          <div><h3>${esc(s.name)}</h3><p>${units.dist(s.dist)} away${s.notes ? ' · ' + esc(s.notes.slice(0, 40)) : ''}</p></div>
          <div class="meas">${s.count}<small>catch${s.count === 1 ? '' : 'es'}</small></div></button>`
            )
            .join('')}</div>`
        : `<div class="empty"><div class="big">🗺️</div><h3>Save your secret spots</h3>
           <p>Add a spot at your current location, or tap the map to drop a pin. Spots stay private on your device.</p></div>`
    }`;

  document.getElementById('add-spot').addEventListener('click', () => openSpotForm());
  $view.querySelectorAll('[data-spot]').forEach((el) => el.addEventListener('click', () => openSpotDetail(el.dataset.spot)));
  initMap(spots);
}

function initMap(spots) {
  const L = window.L;
  const el = document.getElementById('map');
  if (!L || !el) {
    // Leaflet loads with `defer`; retry briefly
    if (!initMap.retries) initMap.retries = 0;
    if (initMap.retries++ < 20) setTimeout(() => location.hash === '#spots' && initMap(spots), 250);
    return;
  }
  el.innerHTML = '';
  mapInstance = L.map(el, { zoomControl: false, attributionControl: true }).setView([state.loc.lat, state.loc.lon], 11);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  }).addTo(mapInstance);
  L.circleMarker([state.loc.lat, state.loc.lon], { radius: 7, color: '#fff', weight: 2, fillColor: '#2a7de1', fillOpacity: 1 }).addTo(mapInstance);
  const pts = [];
  for (const s of spots) {
    const m = L.marker([s.lat, s.lon]).addTo(mapInstance);
    m.bindPopup(`<b>${esc(s.name)}</b><br>${s.count} catches`);
    m.on('click', () => setTimeout(() => openSpotDetail(s.id), 350));
    pts.push([s.lat, s.lon]);
  }
  if (pts.length) mapInstance.fitBounds([...pts, [state.loc.lat, state.loc.lon]], { padding: [30, 30], maxZoom: 13 });
  mapInstance.on('click', (e) => openSpotForm(null, { lat: e.latlng.lat, lon: e.latlng.lng }));
}

/* ================= SPECIES GUIDE ================= */

function renderSpecies() {
  const filter = renderSpecies.filter || 'All';
  const list = SPECIES.filter((s) => filter === 'All' || s.water.includes(filter));
  const counts = Object.fromEntries(tally(state.catches.map((c) => c.species)));
  $view.innerHTML = `
    <div class="section-head"><h2>Species guide</h2></div>
    <div class="chips" style="margin-bottom:12px">
      ${['All', 'Fresh', 'Salt'].map((f) => `<button class="chip" data-f="${f}" aria-pressed="${f === filter}">${f === 'All' ? 'All' : f + 'water'}</button>`).join('')}
    </div>
    <div class="list">
    ${list
      .map(
        (s) => `<details class="card species-card" style="margin:0">
        <summary><span class="emoji">${s.emoji}</span>
          <div><h3>${s.name}</h3><div class="small muted">${s.water}water${counts[s.name] ? ` · you've caught ${counts[s.name]}` : ''}</div></div>
          <svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m9 6 6 6-6 6"/></svg>
        </summary>
        <div class="body">
          <div><h4>Where to find them</h4><p>${s.habitat}</p></div>
          <div><h4>Top baits & lures</h4><div class="tags">${s.baits.map((b) => `<span class="tag">${b}</span>`).join('')}</div></div>
          <div class="row-2"><div><h4>Best time</h4><p>${s.bestTime}</p></div><div><h4>Water temp</h4><p>${s.waterTemp}</p></div></div>
          <div><h4>Pro tip</h4><p>${s.tip}</p></div>
          <button class="btn small" data-log="${esc(s.name)}">+ Log a ${s.name}</button>
        </div></details>`
      )
      .join('')}
    </div>
    <p class="small muted" style="margin-top:16px">General guidance only. Always check local regulations for seasons, size and bag limits.</p>`;

  $view.querySelectorAll('[data-f]').forEach((b) =>
    b.addEventListener('click', () => {
      renderSpecies.filter = b.dataset.f;
      renderSpecies();
    })
  );
  $view.querySelectorAll('[data-log]').forEach((b) => b.addEventListener('click', () => openCatchForm(null, { species: b.dataset.log })));
}

/* ================= STATS ================= */

function renderStats() {
  const cs = state.catches;
  if (!cs.length) {
    $view.innerHTML = `<div class="section-head"><h2>Stats</h2></div>
      <div class="empty"><div class="big">📊</div><h3>Your stats live here</h3>
      <p>Log a few catches to see personal bests, your top baits and when you catch the most fish.</p></div>`;
    return;
  }
  const year = new Date().getFullYear();
  const thisYear = cs.filter((c) => new Date(c.time).getFullYear() === year).length;
  const species = tally(cs.map((c) => c.species));
  const baits = tally(cs.map((c) => c.bait).filter(Boolean)).slice(0, 6);
  const released = cs.filter((c) => c.released).length;

  const pbs = species
    .map(([name]) => {
      const fish = cs.filter((c) => c.species === name);
      const best = fish.reduce((b, c) => {
        const k = (c.weight || 0) * 1000 + (c.length || 0);
        return !b || k > (b.weight || 0) * 1000 + (b.length || 0) ? c : b;
      }, null);
      return best;
    })
    .filter((c) => c && (c.weight || c.length));

  const hours = Array(8).fill(0); // 3-hour buckets
  cs.forEach((c) => hours[Math.floor(new Date(c.time).getHours() / 3)]++);
  const hmax = Math.max(...hours, 1);
  const phases = Array(4).fill(0);
  cs.forEach((c) => phases[Math.round(moonPhase(new Date(c.time)).fraction * 4) % 4]++);
  const pmax = Math.max(...phases, 1);

  const hbar = (label, n, max) =>
    `<div class="hbar"><span>${label}</span><div class="track"><div class="fill" style="width:${(n / max) * 100}%"></div></div><span>${n}</span></div>`;

  $view.innerHTML = `
    <div class="section-head"><h2>Stats</h2></div>
    <div class="kpis">
      <div class="kpi"><b>${cs.length}</b><span>Total catches</span></div>
      <div class="kpi"><b>${thisYear}</b><span>In ${year}</span></div>
      <div class="kpi"><b>${species.length}</b><span>Species</span></div>
    </div>

    ${pbs.length ? `<section class="card"><div class="card-title"><h3>🏆 Personal bests</h3></div><div class="list">${pbs.map(catchItem).join('')}</div></section>` : ''}

    <section class="card"><div class="card-title"><h3>Species</h3></div>
      ${species.slice(0, 8).map(([n, k]) => hbar(esc(n), k, species[0][1])).join('')}</section>

    ${baits.length ? `<section class="card"><div class="card-title"><h3>Top baits & lures</h3></div>
      ${baits.map(([n, k]) => hbar(esc(n), k, baits[0][1])).join('')}</section>` : ''}

    <section class="card"><div class="card-title"><h3>When you catch fish</h3></div>
      ${hours.map((n, i) => hbar(['12–3a', '3–6a', '6–9a', '9a–12p', '12–3p', '3–6p', '6–9p', '9p–12a'][i], n, hmax)).join('')}</section>

    <section class="card"><div class="card-title"><h3>By moon phase</h3></div>
      ${phases.map((n, i) => hbar(['🌑 New', '🌓 First qtr', '🌕 Full', '🌗 Last qtr'][i], n, pmax)).join('')}</section>

    <p class="small muted" style="text-align:center">${released} of ${cs.length} released (${Math.round((released / cs.length) * 100)}%) — nice work 🐟</p>`;
  bindCatchItems();
}

/* ================= sheets ================= */

function openSheet(title, body, onReady) {
  $sheet.innerHTML = `<div class="sheet-head"><h2>${title}</h2>
    <button class="icon-btn" data-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>
    <div class="sheet-body">${body}</div>`;
  $sheet.querySelector('[data-close]').addEventListener('click', closeSheet);
  if (!$sheet.open) $sheet.showModal();
  onReady?.($sheet);
}
function closeSheet() {
  if ($sheet.open) $sheet.close();
}
$sheet.addEventListener('click', (e) => {
  if (e.target === $sheet) closeSheet();
});

async function resizeImage(file, maxSide = 1280, quality = 0.78) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toLocalInput(d) {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 16);
}

function openCatchForm(existing = null, preset = {}) {
  const c = existing || { species: preset.species || '', spotId: preset.spotId || null, time: new Date().toISOString(), released: true };
  const lenU = imperial() ? 'in' : 'cm';
  const wtU = imperial() ? 'lb' : 'kg';
  const baitsUsed = tally(state.catches.map((x) => x.bait).filter(Boolean)).map(([b]) => b);
  const speciesNames = [...new Set([...SPECIES.map((s) => s.name), ...state.catches.map((x) => x.species)])];
  const defaultSpot = c.spotId || nearestSpot(state.loc.lat, state.loc.lon)?.id || '';

  openSheet(
    existing ? 'Edit catch' : 'Log a catch',
    `<form id="catch-form" autocomplete="off">
      <label class="photo-drop" id="photo-drop">
        ${c.photo ? `<img src="${c.photo}" alt="">` : '<div>📷<br><b>Add a photo</b><br><span class="small">Take one or choose from library</span></div>'}
        <input type="file" accept="image/*" name="photo">
      </label>
      <div style="height:14px"></div>
      <div class="field"><label for="f-species">Species *</label>
        <input id="f-species" name="species" list="species-list" required value="${esc(c.species)}" placeholder="e.g. Largemouth Bass">
        <datalist id="species-list">${speciesNames.map((n) => `<option value="${esc(n)}">`).join('')}</datalist></div>
      <div class="row-2">
        <div class="field"><label for="f-len">Length (${lenU})</label><input id="f-len" name="length" type="number" inputmode="decimal" step="0.1" min="0" value="${units.lenInput(c.length)}"></div>
        <div class="field"><label for="f-wt">Weight (${wtU})</label><input id="f-wt" name="weight" type="number" inputmode="decimal" step="0.01" min="0" value="${units.wtInput(c.weight)}"></div>
      </div>
      <div class="field"><label for="f-bait">Bait / lure</label>
        <input id="f-bait" name="bait" list="bait-list" value="${esc(c.bait)}" placeholder="e.g. Green pumpkin worm">
        <datalist id="bait-list">${baitsUsed.map((b) => `<option value="${esc(b)}">`).join('')}</datalist></div>
      <div>
        <div class="field"><label for="f-time">When</label><input id="f-time" name="time" type="datetime-local" value="${toLocalInput(c.time)}"></div>
        <div class="field"><label for="f-spot">Spot</label>
          <select id="f-spot" name="spotId"><option value="">— None —</option>
          ${state.spots.map((s) => `<option value="${s.id}" ${s.id === defaultSpot ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
      </div>
      <label class="toggle"><span><b>Released</b><br><span class="small muted">Catch & release</span></span><input type="checkbox" name="released" ${c.released ? 'checked' : ''}></label>
      <div class="field"><label for="f-notes">Notes</label><textarea id="f-notes" name="notes" placeholder="Depth, structure, water clarity…">${esc(c.notes)}</textarea></div>
      <div class="actions">
        <button class="btn primary block" type="submit">${existing ? 'Save changes' : 'Save catch'}</button>
        ${existing ? '<button class="btn danger block" type="button" id="del-catch">Delete catch</button>' : ''}
      </div>
    </form>`,
    (root) => {
      let photo = c.photo || null;
      const drop = root.querySelector('#photo-drop');
      const input = drop.querySelector('input');
      input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        try {
          photo = await resizeImage(file);
          drop.querySelector('img')?.remove();
          drop.querySelector('div')?.remove();
          drop.insertAdjacentHTML('afterbegin', `<img src="${photo}" alt="">`);
        } catch {
          toast('Could not read that image');
        }
      });

      root.querySelector('#del-catch')?.addEventListener('click', async () => {
        if (!confirm('Delete this catch?')) return;
        await db.delete('catches', c.id);
        state.catches = state.catches.filter((x) => x.id !== c.id);
        closeSheet();
        toast('Catch deleted');
        route();
      });

      root.querySelector('#catch-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const btn = e.target.querySelector('[type=submit]');
        btn.disabled = true;
        const time = f.get('time') ? new Date(f.get('time')).toISOString() : new Date().toISOString();
        const record = {
          ...c,
          id: c.id || uid(),
          species: String(f.get('species')).trim(),
          length: units.lenFromInput(f.get('length')),
          weight: units.wtFromInput(f.get('weight')),
          bait: String(f.get('bait') || '').trim(),
          time,
          spotId: f.get('spotId') || null,
          released: f.get('released') === 'on',
          notes: String(f.get('notes') || '').trim(),
          photo,
        };
        if (!existing) {
          const spot = state.spots.find((s) => s.id === record.spotId);
          record.lat = spot ? spot.lat : state.loc.lat;
          record.lon = spot ? spot.lon : state.loc.lon;
          const ph = moonPhase(new Date(time));
          record.conditions = { moon: ph.name };
          if (state.weather && Date.now() - state.weather.at < 3 * 3600000 && Math.abs(new Date(time) - Date.now()) < 3 * 3600000) {
            const w = state.weather;
            Object.assign(record.conditions, { temp: w.temp, wind: w.wind, windDir: w.windDir, pressure: w.pressure, trend: w.trend, code: w.code });
          }
        }
        await db.put('catches', record);
        state.catches = state.catches.filter((x) => x.id !== record.id).concat(record);
        closeSheet();
        const isPB = isPersonalBest(record);
        toast(existing ? 'Catch updated' : isPB ? '🏆 New personal best!' : 'Catch logged 🎣');
        route();
      });
    }
  );
}

function isPersonalBest(rec) {
  if (!rec.weight && !rec.length) return false;
  const others = state.catches.filter((c) => c.species === rec.species && c.id !== rec.id);
  if (!others.length) return false;
  return others.every((c) => (rec.weight || 0) > (c.weight || 0) || (!rec.weight && (rec.length || 0) > (c.length || 0)));
}

function openCatchDetail(id) {
  const c = state.catches.find((x) => x.id === id);
  if (!c) return;
  const spot = state.spots.find((s) => s.id === c.spotId);
  const k = c.conditions || {};
  openSheet(
    esc(c.species),
    `${c.photo ? `<img class="detail-photo" src="${c.photo}" alt="${esc(c.species)}">` : ''}
    <div class="detail-hero">
      <div><div class="stat-big">${[units.len(c.length), units.wt(c.weight)].filter(Boolean).join(' · ') || 'Not measured'}</div>
        <div class="muted small">${fmtDate(c.time, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })} · ${fmtTime(c.time)}</div></div>
      ${c.released ? '<span class="tag">Released</span>' : ''}
    </div>
    <div class="card"><dl class="kv">
      <dt>Bait / lure</dt><dd>${esc(c.bait) || '—'}</dd>
      <dt>Spot</dt><dd>${spot ? esc(spot.name) : '—'}</dd>
      ${k.moon ? `<dt>Moon</dt><dd>${esc(k.moon)}</dd>` : ''}
      ${k.temp != null ? `<dt>Air temp</dt><dd>${units.temp(k.temp)}</dd>` : ''}
      ${k.wind != null ? `<dt>Wind</dt><dd>${units.speed(k.wind)} ${compass(k.windDir)}</dd>` : ''}
      ${k.pressure != null ? `<dt>Pressure</dt><dd>${Math.round(k.pressure)} hPa · ${pressureInfo(k.trend).label}</dd>` : ''}
    </dl></div>
    ${c.notes ? `<div class="card"><div class="card-title"><h3>Notes</h3></div><p style="margin:0;white-space:pre-wrap">${esc(c.notes)}</p></div>` : ''}
    <div class="actions">
      <button class="btn block" id="edit-catch">Edit</button>
      ${navigator.share ? '<button class="btn block" id="share-catch">Share</button>' : ''}
    </div>`,
    (root) => {
      root.querySelector('#edit-catch').addEventListener('click', () => openCatchForm(c));
      root.querySelector('#share-catch')?.addEventListener('click', () => {
        const text = `Caught a ${c.species}${c.weight || c.length ? ' — ' + [units.wt(c.weight), units.len(c.length)].filter(Boolean).join(', ') : ''}${c.bait ? ' on ' + c.bait : ''} 🎣 #Tightline`;
        navigator.share({ title: 'My catch', text }).catch(() => {});
      });
    }
  );
}

function openSpotForm(existing = null, at = null) {
  const s = existing || { name: '', notes: '', ...(at || state.loc) };
  openSheet(
    existing ? 'Edit spot' : 'New spot',
    `<form id="spot-form">
      <div class="field"><label for="s-name">Name *</label><input id="s-name" name="name" required value="${esc(s.name)}" placeholder="e.g. North cove dock"></div>
      <div class="row-2">
        <div class="field"><label for="s-lat">Latitude</label><input id="s-lat" name="lat" type="number" step="any" required value="${(+s.lat).toFixed(5)}"></div>
        <div class="field"><label for="s-lon">Longitude</label><input id="s-lon" name="lon" type="number" step="any" required value="${(+s.lon).toFixed(5)}"></div>
      </div>
      ${at ? '' : '<button class="btn block small" type="button" id="use-gps" style="margin-bottom:14px">📍 Use my current GPS position</button>'}
      <div class="field"><label for="s-notes">Notes</label><textarea id="s-notes" name="notes" placeholder="Access, depth, structure, best tide…">${esc(s.notes)}</textarea></div>
      <div class="actions">
        <button class="btn primary block" type="submit">Save spot</button>
        ${existing ? '<button class="btn danger block" type="button" id="del-spot">Delete spot</button>' : ''}
      </div></form>`,
    (root) => {
      root.querySelector('#use-gps')?.addEventListener('click', async (e) => {
        e.target.textContent = 'Locating…';
        try {
          const p = await getPosition();
          root.querySelector('#s-lat').value = p.lat.toFixed(5);
          root.querySelector('#s-lon').value = p.lon.toFixed(5);
          e.target.textContent = '✓ Position set';
        } catch {
          e.target.textContent = 'Location unavailable';
        }
      });
      root.querySelector('#del-spot')?.addEventListener('click', async () => {
        if (!confirm('Delete this spot? Catches logged here are kept.')) return;
        await db.delete('spots', s.id);
        state.spots = state.spots.filter((x) => x.id !== s.id);
        closeSheet();
        route();
      });
      root.querySelector('#spot-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const rec = {
          id: s.id || uid(),
          created: s.created || new Date().toISOString(),
          name: String(f.get('name')).trim(),
          lat: +f.get('lat'),
          lon: +f.get('lon'),
          notes: String(f.get('notes') || '').trim(),
        };
        await db.put('spots', rec);
        state.spots = state.spots.filter((x) => x.id !== rec.id).concat(rec);
        closeSheet();
        toast('Spot saved 📍');
        route();
      });
    }
  );
}

function openSpotDetail(id) {
  const s = state.spots.find((x) => x.id === id);
  if (!s) return;
  const here = state.catches.filter((c) => c.spotId === id).sort((a, b) => new Date(b.time) - new Date(a.time));
  const sol = solunar(new Date(), s.lat, s.lon);
  const next = sol.periods.find((p) => p.end > new Date());
  openSheet(
    esc(s.name),
    `<div class="card"><dl class="kv">
      <dt>Coordinates</dt><dd>${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}</dd>
      <dt>Distance</dt><dd>${units.dist(haversine(state.loc, s))}</dd>
      <dt>Catches</dt><dd>${here.length}</dd>
      ${next ? `<dt>Next window</dt><dd>${next.type === 'major' ? 'Major' : 'Minor'} ${fmtTime(next.start)}</dd>` : ''}
    </dl>${s.notes ? `<p class="small" style="margin:10px 0 0;white-space:pre-wrap">${esc(s.notes)}</p>` : ''}</div>
    <div class="actions" style="grid-template-columns:1fr 1fr;margin-bottom:14px">
      <a class="btn" href="https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}" target="_blank" rel="noopener">Directions</a>
      <button class="btn" id="spot-forecast">Forecast here</button>
      <button class="btn" id="edit-spot">Edit</button>
      <button class="btn primary" id="log-here">+ Log catch</button>
    </div>
    ${here.length ? `<div class="list" id="spot-catches">${here.map(catchItem).join('')}</div>` : '<p class="muted small" style="text-align:center">No catches logged here yet.</p>'}`,
    (root) => {
      root.querySelector('#edit-spot').addEventListener('click', () => openSpotForm(s));
      root.querySelector('#log-here').addEventListener('click', () => openCatchForm(null, { spotId: s.id }));
      root.querySelector('#spot-forecast').addEventListener('click', () => {
        setLocation({ lat: s.lat, lon: s.lon, label: s.name });
        closeSheet();
        location.hash = '#today';
      });
      bindCatchItems(root);
    }
  );
}

function setLocation(loc) {
  state.loc = loc;
  store.set('loc', loc);
}

async function locateMe({ quiet = false } = {}) {
  try {
    const p = await getPosition();
    const spot = nearestSpot(p.lat, p.lon, 0.5);
    setLocation({ ...p, label: spot ? spot.name : 'My location' });
    if (!quiet) toast('Location updated');
    return true;
  } catch {
    if (!quiet) toast('Could not get your location');
    return false;
  }
}

function openLocationSheet() {
  openSheet(
    'Forecast location',
    `<div class="actions" style="margin:0 0 16px"><button class="btn primary block" id="gps">📍 Use my current location</button></div>
    ${state.spots.length ? `<div class="group-label">Your spots</div><div class="list" style="margin-bottom:16px">${state.spots
      .map((s) => `<button class="item" style="grid-template-columns:40px 1fr" data-pick="${s.id}"><div class="thumb" style="width:40px;height:40px;font-size:1.2rem">📍</div><div><h3>${esc(s.name)}</h3></div></button>`)
      .join('')}</div>` : ''}
    <div class="group-label">Enter coordinates</div>
    <form id="coord-form" class="row-2" style="align-items:end">
      <div class="field"><label for="c-lat">Latitude</label><input id="c-lat" name="lat" type="number" step="any" required value="${state.loc.lat.toFixed(4)}"></div>
      <div class="field"><label for="c-lon">Longitude</label><input id="c-lon" name="lon" type="number" step="any" required value="${state.loc.lon.toFixed(4)}"></div>
      <button class="btn block" type="submit" style="grid-column:1/-1">Use these coordinates</button>
    </form>`,
    (root) => {
      root.querySelector('#gps').addEventListener('click', async () => {
        if (await locateMe()) {
          closeSheet();
          route();
        }
      });
      root.querySelectorAll('[data-pick]').forEach((b) =>
        b.addEventListener('click', () => {
          const s = state.spots.find((x) => x.id === b.dataset.pick);
          setLocation({ lat: s.lat, lon: s.lon, label: s.name });
          closeSheet();
          route();
        })
      );
      root.querySelector('#coord-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        setLocation({ lat: +f.get('lat'), lon: +f.get('lon'), label: `${(+f.get('lat')).toFixed(2)}, ${(+f.get('lon')).toFixed(2)}` });
        closeSheet();
        route();
      });
    }
  );
}

function openSettings() {
  openSheet(
    'Settings',
    `<div class="field"><span class="label">Units</span>
      <div class="chips">${['imperial', 'metric']
        .map((u) => `<button class="chip" data-units="${u}" aria-pressed="${state.settings.units === u}">${u === 'imperial' ? 'Imperial (lb, in, °F)' : 'Metric (kg, cm, °C)'}</button>`)
        .join('')}</div></div>
    <div class="group-label">Your data</div>
    <p class="small muted" style="margin:4px 4px 12px">Everything is stored privately on this device. Back up regularly.</p>
    <div class="actions">
      <button class="btn block" id="export">⬇️ Export backup (.json)</button>
      <label class="btn block" style="cursor:pointer">⬆️ Import backup<input type="file" accept="application/json,.json" id="import" hidden></label>
      <button class="btn danger block" id="wipe">Erase all data</button>
    </div>
    <p class="small muted" style="margin-top:20px">Weather: Open-Meteo · Maps: © OpenStreetMap contributors · Solunar times are calculated on-device.</p>`,
    (root) => {
      root.querySelectorAll('[data-units]').forEach((b) =>
        b.addEventListener('click', () => {
          state.settings.units = b.dataset.units;
          store.set('settings', state.settings);
          root.querySelectorAll('[data-units]').forEach((x) => x.setAttribute('aria-pressed', x === b));
          route();
        })
      );
      root.querySelector('#export').addEventListener('click', () => {
        const blob = new Blob([JSON.stringify({ app: 'tightline', version: 1, exported: new Date().toISOString(), catches: state.catches, spots: state.spots }, null, 1)], { type: 'application/json' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `tightline-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      });
      root.querySelector('#import').addEventListener('change', async (e) => {
        try {
          const data = JSON.parse(await e.target.files[0].text());
          if (data.app !== 'tightline') throw new Error();
          for (const c of data.catches || []) await db.put('catches', c);
          for (const s of data.spots || []) await db.put('spots', s);
          await loadData();
          toast(`Imported ${data.catches?.length || 0} catches, ${data.spots?.length || 0} spots`);
          closeSheet();
          route();
        } catch {
          toast('That file is not a Tightline backup');
        }
      });
      root.querySelector('#wipe').addEventListener('click', async () => {
        if (!confirm('Erase all catches and spots from this device? This cannot be undone.')) return;
        await db.clear('catches');
        await db.clear('spots');
        await loadData();
        closeSheet();
        toast('All data erased');
        route();
      });
    }
  );
}

/* ================= boot ================= */

async function loadData() {
  [state.catches, state.spots] = await Promise.all([db.all('catches'), db.all('spots')]);
}

document.getElementById('fab').addEventListener('click', () => openCatchForm());
document.getElementById('btn-settings').addEventListener('click', openSettings);
window.addEventListener('hashchange', route);

(async function boot() {
  try {
    await loadData();
  } catch (err) {
    console.error(err);
  }
  route();
  if (state.loc.approx) {
    if (await locateMe({ quiet: true })) route();
  }
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
