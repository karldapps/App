// Offline sun & moon calculations for solunar fishing forecasts.
// Low-precision algorithms (Paul Schlyter / Meeus) — accurate to a few minutes,
// which is plenty for planning a fishing trip.

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const norm = (x) => ((x % 360) + 360) % 360;
const sin = (d) => Math.sin(d * RAD);
const cos = (d) => Math.cos(d * RAD);

const SYNODIC = 29.530588853;
const KNOWN_NEW_MOON_JD = 2451550.25972; // 2000-01-06 18:14 UTC

function julian(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

// Schlyter's day number
function dayNum(date) {
  return julian(date) - 2451543.5;
}

function sunElements(d) {
  const w = 282.9404 + 4.70935e-5 * d;
  const M = norm(356.047 + 0.9856002585 * d);
  return { w, M, L: norm(M + w) };
}

function obliquity(d) {
  return 23.4393 - 3.563e-7 * d;
}

function eclToEq(lon, lat, ecl) {
  const xe = cos(lat) * cos(lon);
  const ye = cos(ecl) * cos(lat) * sin(lon) - sin(ecl) * sin(lat);
  const ze = sin(ecl) * cos(lat) * sin(lon) + cos(ecl) * sin(lat);
  return {
    ra: norm(Math.atan2(ye, xe) * DEG),
    dec: Math.atan2(ze, Math.hypot(xe, ye)) * DEG,
  };
}

function sunPosition(d) {
  const { w, M } = sunElements(d);
  const v = M + 1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M);
  return eclToEq(norm(v + w), 0, obliquity(d));
}

function moonPosition(d) {
  const N = norm(125.1228 - 0.0529538083 * d);
  const i = 5.1454;
  const w = norm(318.0634 + 0.1643573223 * d);
  const a = 60.2666;
  const e = 0.0549;
  const M = norm(115.3654 + 13.0649929509 * d);

  let E = M + e * DEG * sin(M) * (1 + e * cos(M));
  for (let k = 0; k < 5; k++) {
    E = E - (E - e * DEG * sin(E) - M) / (1 - e * cos(E));
  }
  const xv = a * (cos(E) - e);
  const yv = a * Math.sqrt(1 - e * e) * sin(E);
  const v = Math.atan2(yv, xv) * DEG;
  let r = Math.hypot(xv, yv);

  const xh = r * (cos(N) * cos(v + w) - sin(N) * sin(v + w) * cos(i));
  const yh = r * (sin(N) * cos(v + w) + cos(N) * sin(v + w) * cos(i));
  const zh = r * sin(v + w) * sin(i);
  let lon = Math.atan2(yh, xh) * DEG;
  let lat = Math.atan2(zh, Math.hypot(xh, yh)) * DEG;

  const sun = sunElements(d);
  const Ms = sun.M;
  const Ls = sun.L;
  const Lm = norm(M + w + N);
  const D = Lm - Ls;
  const F = Lm - N;

  lon +=
    -1.274 * sin(M - 2 * D) +
    0.658 * sin(2 * D) -
    0.186 * sin(Ms) -
    0.059 * sin(2 * M - 2 * D) -
    0.057 * sin(M - 2 * D + Ms) +
    0.053 * sin(M + 2 * D) +
    0.046 * sin(2 * D - Ms) +
    0.041 * sin(M - Ms) -
    0.035 * sin(D) -
    0.031 * sin(M + Ms) -
    0.015 * sin(2 * F - 2 * D) +
    0.011 * sin(M - 4 * D);
  lat +=
    -0.173 * sin(F - 2 * D) -
    0.055 * sin(M - F - 2 * D) -
    0.046 * sin(M + F - 2 * D) +
    0.033 * sin(F + 2 * D) +
    0.017 * sin(2 * M + F);
  r += -0.58 * cos(M - 2 * D) - 0.46 * cos(2 * D);

  return { ...eclToEq(norm(lon), lat, obliquity(d)), r };
}

function altitude(date, latObs, lonObs, body) {
  const d = dayNum(date);
  const { L } = sunElements(d);
  const ut = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  const lst = norm(L + 180 + ut * 15 + lonObs);
  const pos = body === 'moon' ? moonPosition(d) : sunPosition(d);
  const ha = lst - pos.ra;
  let alt = Math.asin(sin(latObs) * sin(pos.dec) + cos(latObs) * cos(pos.dec) * cos(ha)) * DEG;
  if (body === 'moon') {
    // topocentric parallax correction
    alt -= Math.asin(1 / pos.r) * DEG * cos(alt);
  }
  return alt;
}

/** Scan a local calendar day for rise/set and transit events. */
function scanDay(day, lat, lon, body, horizon) {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const STEP = 5 * 60000;
  const steps = (24 * 60) / 5;
  const samples = [];
  for (let k = -1; k <= steps + 1; k++) {
    const t = new Date(start.getTime() + k * STEP);
    samples.push({ t, alt: altitude(t, lat, lon, body) });
  }
  const dayEnd = start.getTime() + 86400000;
  const inDay = (t) => t.getTime() >= start.getTime() && t.getTime() < dayEnd;
  const res = { rise: null, set: null, upper: null, lower: null };

  for (let k = 1; k < samples.length - 1; k++) {
    const p = samples[k - 1];
    const c = samples[k];
    const n = samples[k + 1];
    // horizon crossings (linear interpolation)
    const a0 = p.alt - horizon;
    const a1 = c.alt - horizon;
    if (a0 < 0 && a1 >= 0 && !res.rise) {
      const t = new Date(p.t.getTime() + (STEP * -a0) / (a1 - a0));
      if (inDay(t)) res.rise = t;
    } else if (a0 >= 0 && a1 < 0 && !res.set) {
      const t = new Date(p.t.getTime() + (STEP * a0) / (a0 - a1));
      if (inDay(t)) res.set = t;
    }
    // extrema → transits (parabolic refinement)
    const isMax = c.alt > p.alt && c.alt >= n.alt;
    const isMin = c.alt < p.alt && c.alt <= n.alt;
    if (isMax || isMin) {
      const denom = p.alt - 2 * c.alt + n.alt;
      const off = denom !== 0 ? (0.5 * (p.alt - n.alt)) / denom : 0;
      const t = new Date(c.t.getTime() + off * STEP);
      if (inDay(t)) {
        if (isMax && !res.upper) res.upper = t;
        if (isMin && !res.lower) res.lower = t;
      }
    }
  }
  return res;
}

export function moonPhase(date = new Date()) {
  const age = (((julian(date) - KNOWN_NEW_MOON_JD) % SYNODIC) + SYNODIC) % SYNODIC;
  const frac = age / SYNODIC;
  const illumination = (1 - Math.cos(2 * Math.PI * frac)) / 2;
  const names = [
    ['New Moon', '🌑'],
    ['Waxing Crescent', '🌒'],
    ['First Quarter', '🌓'],
    ['Waxing Gibbous', '🌔'],
    ['Full Moon', '🌕'],
    ['Waning Gibbous', '🌖'],
    ['Last Quarter', '🌗'],
    ['Waning Crescent', '🌘'],
  ];
  const idx = Math.round(frac * 8) % 8;
  // 0 at new/full, 1 at quarters — strong tides near new & full moons
  const quarterDistance = Math.abs(Math.sin(2 * Math.PI * frac));
  return {
    age,
    fraction: frac,
    illumination,
    name: names[idx][0],
    emoji: names[idx][1],
    strength: 1 - quarterDistance,
  };
}

export function sunTimes(day, lat, lon) {
  const r = scanDay(day, lat, lon, 'sun', -0.833);
  return { sunrise: r.rise, sunset: r.set, noon: r.upper };
}

export function moonTimes(day, lat, lon) {
  const r = scanDay(day, lat, lon, 'moon', -0.583);
  return { moonrise: r.rise, moonset: r.set, overhead: r.upper, underfoot: r.lower };
}

const MIN = 60000;

/**
 * Solunar forecast for a local calendar day.
 * Major periods: moon overhead/underfoot (±1h). Minor periods: moonrise/moonset (±30m).
 */
export function solunar(day, lat, lon) {
  const sun = sunTimes(day, lat, lon);
  const moon = moonTimes(day, lat, lon);
  const phase = moonPhase(new Date(new Date(day).setHours(12, 0, 0, 0)));

  const periods = [];
  const add = (center, type, label) => {
    if (!center) return;
    const half = type === 'major' ? 60 : 30;
    periods.push({
      type,
      label,
      center,
      start: new Date(center.getTime() - half * MIN),
      end: new Date(center.getTime() + half * MIN),
    });
  };
  add(moon.overhead, 'major', 'Moon overhead');
  add(moon.underfoot, 'major', 'Moon underfoot');
  add(moon.moonrise, 'minor', 'Moonrise');
  add(moon.moonset, 'minor', 'Moonset');
  periods.sort((a, b) => a.center - b.center);

  const activityAt = (t) => {
    const ms = t.getTime();
    let s = 12 + 13 * phase.strength;
    for (const p of periods) {
      const dt = Math.abs(ms - p.center.getTime()) / MIN;
      s += p.type === 'major' ? 55 * Math.max(0, 1 - dt / 100) : 32 * Math.max(0, 1 - dt / 70);
    }
    for (const sEvt of [sun.sunrise, sun.sunset]) {
      if (!sEvt) continue;
      const dt = Math.abs(ms - sEvt.getTime()) / MIN;
      s += 28 * Math.max(0, 1 - dt / 100);
    }
    return Math.max(0, Math.min(100, s));
  };

  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const hourly = Array.from({ length: 24 }, (_, h) =>
    activityAt(new Date(start.getTime() + (h * 60 + 30) * MIN))
  );

  // Day rating: phase + how many good windows coincide with dawn/dusk
  let overlap = 0;
  for (const p of periods) {
    for (const sEvt of [sun.sunrise, sun.sunset]) {
      if (sEvt && Math.abs(p.center - sEvt) < 90 * MIN) overlap += p.type === 'major' ? 1 : 0.5;
    }
  }
  const dayScore = Math.min(100, Math.round(40 + 35 * phase.strength + 15 * overlap));

  return { sun, moon, phase, periods, hourly, activityAt, dayScore };
}
