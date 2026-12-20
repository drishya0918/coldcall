'use strict';
// Business logic shared by Lambda and the local server.
// deps: store {get(kind,id), put(kind,obj), list(kind), remove(kind,id)},
//       notifier {subscribe(email), send(worker, bulletin)}, weather {fetch(lat,lon)}, clock

const crypto = require('crypto');
const { AREAS, SAMPLE_SHELTERS, OCCUPATIONS } = require('./data');
const { summarise } = require('./weather');
const { buildBulletin } = require('./bulletin');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = m => new HttpError(400, m);
const FORECAST_TTL_MS = 30 * 60000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(v, name, { max = 60, required = false } = {}) {
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
    if (required) throw bad(`${name} is required`);
    return undefined;
  }
  if (typeof v !== 'string') throw bad(`${name} must be text`);
  const s = v.trim();
  if (s.length > max) throw bad(`${name} is too long`);
  if (/[\u0000-\u001f\u007f<>]/.test(s)) throw bad(`${name} contains invalid characters`);
  return s;
}

function int(v, name, { min = 0, max = 10000 } = {}) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isInteger(n)) throw bad(`${name} must be a whole number`);
  if (n < min || n > max) throw bad(`${name} must be between ${min} and ${max}`);
  return n;
}

/** Indian mobile: strip spaces, dashes, +91 / 0 prefix; must be 10 digits starting 6-9. */
function normalisePhone(v) {
  if (typeof v !== 'string' && typeof v !== 'number') throw bad('phone must be a 10-digit Indian mobile number');
  let p = String(v).replace(/[\s-]/g, '');
  if (p.startsWith('+91')) p = p.slice(3);
  else if (p.length === 12 && p.startsWith('91')) p = p.slice(2);
  else if (p.length === 11 && p.startsWith('0')) p = p.slice(1);
  if (!/^[6-9]\d{9}$/.test(p)) throw bad('phone must be a 10-digit Indian mobile number');
  return p;
}

function createService({ store, notifier, weather, clock = () => Date.now(), newId } = {}) {
  const makeId = prefix => (newId ? newId(prefix) : prefix + crypto.randomBytes(4).toString('hex'));
  const nowIso = () => new Date(clock()).toISOString();
  const forecastCache = new Map(); // areaId -> { at, hourly }

  const areaById = id => AREAS.find(a => a.id === id);

  async function hourlyFor(area) {
    const hit = forecastCache.get(area.id);
    if (hit && clock() - hit.at < FORECAST_TTL_MS) return hit.hourly;
    let hourly;
    try {
      hourly = await weather.fetch(area.lat, area.lon);
    } catch (err) {
      if (hit) return hit.hourly; // stale forecast beats no bulletin
      throw new HttpError(502, `Weather service unavailable: ${err.message}`);
    }
    forecastCache.set(area.id, { at: clock(), hourly });
    return hourly;
  }

  async function listShelters() {
    let shelters = await store.list('shelter');
    if (!shelters.length) {
      const at = nowIso();
      shelters = SAMPLE_SHELTERS.map(s => ({ ...s, demo: true, bedsUpdatedAt: at }));
      for (const s of shelters) await store.put('shelter', s);
    }
    return shelters.sort((a, b) => a.name.localeCompare(b.name));
  }

  async function addShelter(body = {}) {
    const area = areaById(body.areaId);
    if (!area) throw bad('areaId is not a known area');
    const capacity = int(body.capacity, 'capacity', { min: 1, max: 2000 });
    const bedsFree = int(body.bedsFree, 'bedsFree', { min: 0, max: capacity });
    const shelter = {
      id: makeId('s_'),
      name: text(body.name, 'name', { required: true }),
      nameHi: text(body.nameHi, 'nameHi'),
      areaId: area.id, lat: area.lat, lon: area.lon,
      capacity, bedsFree, bedsUpdatedAt: nowIso(), demo: false,
    };
    await listShelters(); // make sure samples are seeded first, so they don't vanish later
    await store.put('shelter', shelter);
    return shelter;
  }

  async function setBeds(id, body = {}) {
    await listShelters();
    const shelter = await store.get('shelter', String(id));
    if (!shelter) throw new HttpError(404, 'Shelter not found');
    shelter.bedsFree = int(body.bedsFree, 'bedsFree', { min: 0, max: shelter.capacity });
    shelter.bedsUpdatedAt = nowIso();
    await store.put('shelter', shelter);
    return shelter;
  }

  async function listWorkers() {
    return (await store.list('worker')).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async function addWorker(body = {}) {
    const area = areaById(body.areaId);
    if (!area) throw bad('areaId is not a known area');
    if (!OCCUPATIONS.includes(body.occupation)) throw bad(`occupation must be one of ${OCCUPATIONS.join(', ')}`);
    const phone = normalisePhone(body.phone);
    if ((await store.list('worker')).some(w => w.phone === phone)) throw bad('This phone number is already registered');
    const lang = body.lang === undefined || body.lang === '' ? 'hi' : body.lang;
    if (lang !== 'hi' && lang !== 'en') throw bad('lang must be hi or en');
    const contactEmail = text(body.contactEmail, 'contactEmail', { max: 254 });
    if (contactEmail && !EMAIL_RE.test(contactEmail)) throw bad('contactEmail looks invalid');
    const worker = {
      id: makeId('w_'),
      name: text(body.name, 'name', { required: true, max: 40 }),
      phone,
      areaId: area.id,
      occupation: body.occupation,
      lang,
      contactEmail,
      createdAt: nowIso(),
    };
    if (contactEmail) {
      try { await notifier.subscribe(contactEmail); } catch (err) { console.error('subscribe failed', err.message); }
    }
    await store.put('worker', worker);
    return worker;
  }

  async function removeWorker(id) {
    const w = await store.get('worker', String(id));
    if (!w) throw new HttpError(404, 'Worker not found');
    await store.remove('worker', w.id);
    return { ok: true };
  }

  async function bulletinFor(worker) {
    const area = areaById(worker.areaId);
    if (!area) throw new HttpError(500, 'Worker has an unknown area');
    const hourly = await hourlyFor(area);
    let forecast;
    try { forecast = summarise(hourly, clock()); } catch (err) { throw new HttpError(502, err.message); }
    return buildBulletin({ worker, area, forecast, shelters: await listShelters(), generatedAt: nowIso() });
  }

  async function bulletin(id) {
    const w = await store.get('worker', String(id));
    if (!w) throw new HttpError(404, 'Worker not found');
    return bulletinFor(w);
  }

  async function log(entry) {
    const e = { id: makeId('l_'), at: nowIso(), ...entry };
    await store.put('log', e);
    return e;
  }

  async function listLog() {
    return (await store.list('log')).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
  }

  /** A worker gives a missed call: look them up by number and play their bulletin. */
  async function ivrCall(body = {}) {
    let phone;
    try { phone = normalisePhone(body.phone); } catch { phone = null; }
    const worker = phone && (await store.list('worker')).find(w => w.phone === phone);
    if (!worker) {
      const message = 'This number is not registered with ColdCall. Please ask your local NGO volunteer to register you.';
      const messageHi = 'यह नंबर कोल्डकॉल में दर्ज नहीं है। कृपया अपने इलाके की संस्था के किसी स्वयंसेवक से अपना नाम दर्ज करवाइए।';
      await log({ workerId: null, workerName: phone || 'invalid number', channel: 'ivr', status: 'skipped', detail: 'unregistered caller', message: messageHi });
      return { registered: false, message, messageHi };
    }
    const b = await bulletinFor(worker);
    await log({ workerId: worker.id, workerName: worker.name, channel: 'ivr', status: 'sent', detail: 'missed call answered', message: b.message });
    return { registered: true, bulletin: b, message: b.text, messageHi: b.textHi };
  }

  /** Nightly run (EventBridge at 6 PM IST) or "send now" from the dashboard. One failure never stops the rest. */
  async function broadcast() {
    const workers = await listWorkers();
    const out = { sent: 0, skipped: 0, failed: 0, log: [] };
    for (const w of workers) {
      let entry;
      try {
        const b = await bulletinFor(w);
        if (w.contactEmail) {
          await notifier.send(w, b);
          entry = await log({ workerId: w.id, workerName: w.name, channel: 'email', status: 'sent', detail: `to ${w.contactEmail}`, message: b.message });
          out.sent++;
        } else {
          entry = await log({ workerId: w.id, workerName: w.name, channel: 'voice-preview', status: 'skipped', detail: 'no phone line connected in demo; bulletin ready for missed call', message: b.message });
          out.skipped++;
        }
      } catch (err) {
        entry = await log({ workerId: w.id, workerName: w.name, channel: w.contactEmail ? 'email' : 'voice-preview', status: 'failed', detail: err.message, message: '' });
        out.failed++;
      }
      out.log.push(entry);
    }
    return out;
  }

  return {
    areas: async () => AREAS,
    listShelters, addShelter, setBeds,
    listWorkers, addWorker, removeWorker,
    bulletin, ivrCall, broadcast, listLog,
  };
}

module.exports = { createService, HttpError, normalisePhone };
