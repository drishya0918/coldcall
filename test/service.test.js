'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createService, normalisePhone } = require('../src/core/service');
const { createRouter } = require('../src/core/router');

const EVENING = Date.parse('2026-12-20T14:30:00Z');

function hourly(cold) {
  const time = [], temperature_2m = [], visibility = [];
  for (let d = 20; d <= 22; d++) for (let h = 0; h < 24; h++) {
    time.push(`2026-12-${d}T${String(h).padStart(2, '0')}:00`);
    temperature_2m.push(cold ? 3 : 14);
    visibility.push(cold ? 120 : 6000);
  }
  return { time, temperature_2m, visibility };
}

function setup({ weatherFails = false } = {}) {
  const db = new Map();
  const store = {
    async get(k, id) { const v = db.get(`${k}#${id}`); return v ? structuredClone(v) : null; },
    async put(k, o) { db.set(`${k}#${o.id}`, structuredClone(o)); },
    async remove(k, id) { db.delete(`${k}#${id}`); },
    async list(k) { return [...db.entries()].filter(([key]) => key.startsWith(k + '#')).map(([, v]) => structuredClone(v)); },
  };
  const emails = [];
  const notifier = { async subscribe() {}, async send(w, b) { if (w.name === 'Broken') throw new Error('SNS down'); emails.push([w.contactEmail, b.cold.level]); } };
  let calls = 0;
  const weather = { async fetch() { calls++; if (weatherFails) throw new Error('timeout'); return hourly(true); } };
  let n = 0;
  const service = createService({ store, notifier, weather, clock: () => EVENING, newId: p => p + String(n++).padStart(8, '0') });
  return { route: createRouter(service), emails, weatherCalls: () => calls };
}

const ramesh = { name: 'Ramesh', phone: '98765 43210', areaId: 'kashmere-gate', occupation: 'rickshaw' };

test('phone numbers are normalised and validated', () => {
  assert.equal(normalisePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalisePhone('09876543210'), '9876543210');
  assert.throws(() => normalisePhone('12345'));
  assert.throws(() => normalisePhone('5876543210')); // Indian mobiles start 6-9
});

test('register -> bulletin -> missed call -> broadcast', async () => {
  const { route, emails } = setup();
  const w = await route('POST', '/workers', { ...ramesh, contactEmail: 'ngo@example.org' });
  assert.equal(w.status, 201);
  assert.equal(w.body.phone, '9876543210');

  const b = await route('GET', `/workers/${w.body.id}/bulletin`);
  assert.equal(b.status, 200);
  assert.equal(b.body.cold.level, 3);
  assert.ok(b.body.shelter.bedsFree > 0);

  const call = await route('POST', '/ivr/call', { phone: '+919876543210' });
  assert.equal(call.body.registered, true);
  assert.ok(call.body.messageHi.includes('Ramesh'));

  const stranger = await route('POST', '/ivr/call', { phone: '9000000000' });
  assert.equal(stranger.body.registered, false);

  await route('POST', '/workers', { ...ramesh, name: 'Sita', phone: '9123456789', occupation: 'guard' }); // no email
  const r = await route('POST', '/broadcast');
  assert.deepEqual([r.body.sent, r.body.skipped, r.body.failed], [1, 1, 0]);
  assert.deepEqual(emails, [['ngo@example.org', 3]]);

  const log = await route('GET', '/log');
  assert.equal(log.body.length, 4);
});

test('one failing delivery does not stop the broadcast', async () => {
  const { route } = setup();
  await route('POST', '/workers', { ...ramesh, name: 'Broken', contactEmail: 'a@b.co' });
  await route('POST', '/workers', { ...ramesh, name: 'Ok', phone: '9123456789', contactEmail: 'c@d.co' });
  const r = await route('POST', '/broadcast');
  assert.deepEqual([r.body.sent, r.body.failed], [1, 1]);
});

test('validation and not-found errors', async () => {
  const { route } = setup();
  assert.equal((await route('POST', '/workers', {})).status, 400);
  assert.equal((await route('POST', '/workers', { ...ramesh, areaId: 'mars' })).status, 400);
  assert.equal((await route('POST', '/workers', { ...ramesh, occupation: 'pilot' })).status, 400);
  assert.equal((await route('POST', '/workers', { ...ramesh, name: '<script>' })).status, 400);
  assert.equal((await route('POST', '/workers', null)).status, 400);
  await route('POST', '/workers', ramesh);
  assert.equal((await route('POST', '/workers', ramesh)).status, 400); // duplicate phone
  assert.equal((await route('GET', '/workers/w_nope/bulletin')).status, 404);
  assert.equal((await route('DELETE', '/workers/w_nope')).status, 404);
  assert.equal((await route('POST', '/speak', { text: 'x' })).status, 501);
  assert.equal((await route('GET', '/nothing')).status, 404);
});

test('shelters: samples seeded, caretaker updates beds within capacity, NGO adds new', async () => {
  const { route } = setup();
  const list = (await route('GET', '/shelters')).body;
  assert.ok(list.length >= 5);
  const s = list.find(x => x.id === 's_00000001');
  assert.equal((await route('POST', `/shelters/${s.id}/beds`, { bedsFree: 3 })).body.bedsFree, 3);
  assert.equal((await route('POST', `/shelters/${s.id}/beds`, { bedsFree: s.capacity + 1 })).status, 400);
  assert.equal((await route('POST', '/shelters/s_nope/beds', { bedsFree: 1 })).status, 404);
  const added = await route('POST', '/shelters', { name: 'New Shelter', areaId: 'okhla', capacity: 20, bedsFree: 5 });
  assert.equal(added.status, 201);
  assert.equal((await route('GET', '/shelters')).body.length, list.length + 1);
});

test('weather failure is a 502, and the forecast is cached per area', async () => {
  const bad = setup({ weatherFails: true });
  const w = await bad.route('POST', '/workers', ramesh);
  assert.equal((await bad.route('GET', `/workers/${w.body.id}/bulletin`)).status, 502);

  const ok = setup();
  const w2 = await ok.route('POST', '/workers', ramesh);
  await ok.route('GET', `/workers/${w2.body.id}/bulletin`);
  await ok.route('GET', `/workers/${w2.body.id}/bulletin`);
  assert.equal(ok.weatherCalls(), 1);
});

test('strict types: bad lang, boolean beds, object name are rejected', async () => {
  const { route } = setup();
  assert.equal((await route('POST', '/workers', { ...ramesh, lang: 'fr' })).status, 400);
  assert.equal((await route('POST', '/workers', { ...ramesh, name: { a: 1 } })).status, 400);
  assert.equal((await route('POST', '/shelters/s_00000001/beds', { bedsFree: true })).status, 400);
  assert.equal((await route('POST', '/ivr/call', { phone: { x: 1 } })).body.registered, false);
});
