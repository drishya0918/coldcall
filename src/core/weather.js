'use strict';
// Live hourly forecast from Open-Meteo (free, no key), summarised for "tonight" in IST.

const IST_OFFSET_MIN = 330;

/** "YYYY-MM-DDTHH:00" in IST for a given instant. */
function istHourString(ms) {
  const d = new Date(ms + IST_OFFSET_MIN * 60000);
  const p = n => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:00`;
}

/** Tonight's window in IST local strings: 6 PM today to 9 AM tomorrow, starting no earlier than now. */
function tonightWindow(nowMs) {
  const now = istHourString(nowMs);
  const hour = Number(now.slice(11, 13));
  const day = ms => istHourString(ms).slice(0, 10);
  const DAY = 86400000;
  let start, end;
  if (hour < 6) {            // already in the night: rest of it
    start = now;
    end = `${day(nowMs)}T09:00`;
  } else {                   // this evening to tomorrow morning
    start = hour >= 18 ? now : `${day(nowMs)}T18:00`;
    end = `${day(nowMs + DAY)}T09:00`;
  }
  return { start, end };
}

async function fetchForecast(lat, lon, fetchImpl = fetch) {
  const url = 'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,visibility` +
    '&timezone=Asia%2FKolkata&forecast_days=3';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
    const json = await res.json();
    if (!json.hourly || !Array.isArray(json.hourly.time)) throw new Error('Open-Meteo: no hourly data');
    return json.hourly;
  } finally {
    clearTimeout(timer);
  }
}

/** Summarise hourly data over tonight's window. Times stay as IST local strings. */
function summarise(hourly, nowMs) {
  const { start, end } = tonightWindow(nowMs);
  const rows = [];
  for (let i = 0; i < hourly.time.length; i++) {
    const t = hourly.time[i];
    if (t < start || t >= end) continue;
    const temp = hourly.temperature_2m[i];
    const vis = hourly.visibility ? hourly.visibility[i] : null;
    // Round visibility once, so the fog level and the fog window always agree.
    rows.push({ t, temp: Number.isFinite(temp) ? temp : null, vis: Number.isFinite(vis) ? Math.round(vis) : null });
  }
  const withTemp = rows.filter(r => r.temp !== null);
  if (!withTemp.length) throw new Error('No forecast hours for tonight');

  let minT = withTemp[0];
  for (const r of withTemp) if (r.temp < minT.temp) minT = r;
  const withVis = rows.filter(r => r.vis !== null);
  let minV = withVis[0] || null;
  for (const r of withVis) if (r.vis < minV.vis) minV = r;
  const foggy = withVis.filter(r => r.vis < 200);
  const addHour = t => {
    const ms = Date.parse(t + ':00Z') + 3600000;
    return new Date(ms).toISOString().slice(0, 16);
  };

  return {
    windowStart: start,
    windowEnd: end,
    minTempC: Math.round(minT.temp * 10) / 10,
    minTempAt: minT.t,
    minVisibilityM: minV ? minV.vis : null,
    minVisibilityAt: minV ? minV.t : null,
    fogStart: foggy.length ? foggy[0].t : null,
    fogEnd: foggy.length ? addHour(foggy[foggy.length - 1].t) : null,
    source: 'Open-Meteo',
  };
}

module.exports = { fetchForecast, summarise, tonightWindow, istHourString };
