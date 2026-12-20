'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarise, tonightWindow } = require('../src/core/weather');
const { buildBulletin, coldLevel, fogLevel, pickShelter, timeHi } = require('../src/core/bulletin');
const { AREAS, SAMPLE_SHELTERS } = require('../src/core/data');

// 20 Dec 2026, 8:00 PM IST = 14:30 UTC
const EVENING = Date.parse('2026-12-20T14:30:00Z');
// 21 Dec 2026, 3:00 AM IST = 20 Dec 21:30 UTC
const NIGHT = Date.parse('2026-12-20T21:30:00Z');
// 20 Dec 2026, 11:00 AM IST
const MORNING = Date.parse('2026-12-20T05:30:00Z');

/** Hourly series for 20-22 Dec IST, with overrides { 'YYYY-MM-DDTHH:00': [temp, vis] }. */
function hourly(over = {}) {
  const time = [], temperature_2m = [], visibility = [];
  for (let d = 20; d <= 22; d++) for (let h = 0; h < 24; h++) {
    const t = `2026-12-${d}T${String(h).padStart(2, '0')}:00`;
    const [temp, vis] = over[t] || [14, 6000];
    time.push(t); temperature_2m.push(temp); visibility.push(vis);
  }
  return { time, temperature_2m, visibility };
}

test('tonight window: evening, during the night, and daytime', () => {
  assert.deepEqual(tonightWindow(EVENING), { start: '2026-12-20T20:00', end: '2026-12-21T09:00' });
  assert.deepEqual(tonightWindow(NIGHT), { start: '2026-12-21T03:00', end: '2026-12-21T09:00' });
  assert.deepEqual(tonightWindow(MORNING), { start: '2026-12-20T18:00', end: '2026-12-21T09:00' });
});

test('summary finds min temperature, min visibility and the dense-fog window', () => {
  const s = summarise(hourly({
    '2026-12-21T03:00': [6, 180], '2026-12-21T04:00': [5, 90], '2026-12-21T05:00': [4.2, 40],
    '2026-12-21T06:00': [3.6, 150], '2026-12-21T07:00': [5, 400],
    '2026-12-21T12:00': [-5, 10], // outside the window: ignored
  }), EVENING);
  assert.equal(s.minTempC, 3.6);
  assert.equal(s.minTempAt, '2026-12-21T06:00');
  assert.equal(s.minVisibilityM, 40);
  assert.equal(s.fogStart, '2026-12-21T03:00');
  assert.equal(s.fogEnd, '2026-12-21T07:00');
});

test('no fog: fog window is null', () => {
  const s = summarise(hourly(), EVENING);
  assert.equal(s.fogStart, null);
  assert.equal(s.fogEnd, null);
});

test('summary fails clearly when there is no data for tonight', () => {
  assert.throws(() => summarise({ time: [], temperature_2m: [], visibility: [] }, EVENING), /No forecast/);
});

test('cold and fog levels follow the thresholds', () => {
  assert.equal(coldLevel(3.9).level, 3);
  assert.equal(coldLevel(4).level, 3);
  assert.equal(coldLevel(6).level, 2);
  assert.equal(coldLevel(10).level, 1);
  assert.equal(coldLevel(10.1).level, 0);
  assert.equal(fogLevel(49).level, 3);
  assert.equal(fogLevel(50).level, 2);
  assert.equal(fogLevel(199).level, 2);
  assert.equal(fogLevel(499).level, 1);
  assert.equal(fogLevel(500).level, 0);
  assert.equal(fogLevel(null).level, 0);
});

test('Hindi times use the right part of day', () => {
  assert.equal(timeHi('2026-12-21T02:00'), 'रात 2 बजे');
  assert.equal(timeHi('2026-12-21T05:00'), 'सुबह 5 बजे');
  assert.equal(timeHi('2026-12-21T00:00'), 'रात 12 बजे');
  assert.equal(timeHi('2026-12-20T18:00'), 'शाम 6 बजे');
});

test('shelter: nearest with a free bed, skipping full ones; flags full when all are full', () => {
  const chandni = AREAS.find(a => a.id === 'chandni-chowk');
  const s = pickShelter(chandni, SAMPLE_SHELTERS);
  assert.notEqual(s.id, 's_00000002'); // Jama Masjid is nearest but full
  assert.ok(s.bedsFree > 0);
  const allFull = pickShelter(chandni, SAMPLE_SHELTERS.map(x => ({ ...x, bedsFree: 0 })));
  assert.equal(allFull.full, true);
  assert.equal(pickShelter(chandni, []), null);
});

const worker = { id: 'w_1', name: 'Ramesh', occupation: 'rickshaw', lang: 'hi' };
const area = AREAS[0];

test('severe night bulletin: cold + fog + job advice + angithi + 112 + shelter', () => {
  const forecast = summarise(hourly({ '2026-12-21T05:00': [3, 40], '2026-12-21T04:00': [4, 100] }), EVENING);
  const b = buildBulletin({ worker, area, forecast, shelters: SAMPLE_SHELTERS, generatedAt: 'x' });
  assert.equal(b.cold.level, 3);
  assert.equal(b.fog.level, 3);
  for (const part of ['3 डिग्री', 'भीषण ठंड', 'बहुत घना कोहरा', 'रिक्शा', 'अंगीठी', '112', 'रैन बसेरा', 'मिस्ड कॉल']) {
    assert.ok(b.textHi.includes(part), `missing ${part}`);
  }
  assert.equal(b.message, b.textHi);
});

test('mild night bulletin has no false alarms', () => {
  const b = buildBulletin({ worker: { ...worker, lang: 'en' }, area, forecast: summarise(hourly(), EVENING), shelters: SAMPLE_SHELTERS, generatedAt: 'x' });
  assert.equal(b.cold.level, 0);
  assert.ok(!b.text.includes('angithi'));
  assert.ok(b.text.includes('No cold or fog warning'));
  assert.equal(b.message, b.text);
});

test('same forecast always gives the same message (deterministic)', () => {
  const forecast = summarise(hourly({ '2026-12-21T05:00': [6, 150] }), EVENING);
  const a = buildBulletin({ worker, area, forecast, shelters: SAMPLE_SHELTERS, generatedAt: 'x' });
  const b = buildBulletin({ worker, area, forecast, shelters: SAMPLE_SHELTERS, generatedAt: 'x' });
  assert.equal(a.textHi, b.textHi);
});

test('between 6 and 9 AM, the bulletin is about the coming night, not the one ending', () => {
  const SEVEN_AM = Date.parse('2026-12-20T01:30:00Z');
  assert.deepEqual(tonightWindow(SEVEN_AM), { start: '2026-12-20T18:00', end: '2026-12-21T09:00' });
});

test('visibility is rounded once, so level and fog window agree; missing temperature keeps the fog hour', () => {
  const h = hourly({ '2026-12-21T04:00': [null, 199.6] });
  const s = summarise(h, EVENING);
  assert.equal(s.minVisibilityM, 200);
  assert.equal(s.fogStart, null);
  assert.equal(fogLevel(s.minVisibilityM).level, 1);
});

test('one free bed is singular in both languages', () => {
  const shelters = [{ ...SAMPLE_SHELTERS[0], bedsFree: 1 }];
  const b = buildBulletin({ worker, area, forecast: summarise(hourly(), EVENING), shelters, generatedAt: 'x' });
  assert.ok(b.textHi.includes('एक बिस्तर खाली है'));
  assert.ok(b.text.includes('1 bed is free'));
});
