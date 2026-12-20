'use strict';
// Turns tonight's forecast into the ~30-second message a worker hears. Pure functions, no I/O.
// Thresholds: fog bands follow IMD visibility categories; cold levels are simple absolute bands.

const COLD = [
  { level: 3, max: 4, label: 'Severe cold', labelHi: 'भीषण ठंड' },
  { level: 2, max: 7, label: 'Very cold night', labelHi: 'बहुत ठंडी रात' },
  { level: 1, max: 10, label: 'Cold night', labelHi: 'ठंडी रात' },
];
const FOG = [
  { level: 3, max: 50, label: 'Very dense fog', labelHi: 'बहुत घना कोहरा' },
  { level: 2, max: 200, label: 'Dense fog', labelHi: 'घना कोहरा' },
  { level: 1, max: 500, label: 'Moderate fog', labelHi: 'हल्का कोहरा' },
];

function coldLevel(tempC) {
  for (const c of COLD) if (tempC <= c.max) return { level: c.level, label: c.label, labelHi: c.labelHi };
  return { level: 0, label: 'No cold warning', labelHi: 'ठंड की चेतावनी नहीं' };
}

function fogLevel(visM) {
  if (visM === null || visM === undefined) return { level: 0, label: 'No fog data', labelHi: 'कोहरे की जानकारी नहीं' };
  for (const f of FOG) if (visM < f.max) return { level: f.level, label: f.label, labelHi: f.labelHi };
  return { level: 0, label: 'No fog warning', labelHi: 'कोहरे की चेतावनी नहीं' };
}

function hourOf(t) { return Number(String(t).slice(11, 13)); }

function timeEn(t) {
  const h = hourOf(t);
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
}

function timeHi(t) {
  const h = hourOf(t);
  const part = h < 4 ? 'रात' : h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : h < 19 ? 'शाम' : 'रात';
  return `${part} ${h % 12 || 12} बजे`;
}

function visEn(m) { return m >= 1000 ? `${Math.round(m / 100) / 10} km` : `${Math.max(10, Math.round(m / 10) * 10)} metres`; }
function visHi(m) { return m >= 1000 ? `${Math.round(m / 100) / 10} किलोमीटर` : `${Math.max(10, Math.round(m / 10) * 10)} मीटर`; }

function distanceKm(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Nearest shelter that has a free bed; if every shelter is full, the nearest one (flagged full). */
function pickShelter(area, shelters) {
  const ranked = shelters
    .filter(s => Number.isFinite(s.lat) && Number.isFinite(s.lon))
    .map(s => ({ s, d: distanceKm(area, s) }))
    .sort((a, b) => a.d - b.d); // sort on exact distance; round only for display
  if (!ranked.length) return null;
  const pick = ranked.find(x => x.s.bedsFree > 0);
  const out = x => ({ ...x.s, distanceKm: Math.round(x.d * 10) / 10 });
  return pick ? out(pick) : { ...out(ranked[0]), full: true };
}

const ADVICE = {
  rickshaw: {
    fog: ['Drive slowly in the fog. Keep your light on and make sure the red rear reflector is visible.', 'कोहरे में रिक्शा धीरे चलाइए, लाइट और पीछे लाल रिफ्लेक्टर लगाकर रखिए।'],
    cold: ['While waiting for passengers, don\'t sit out in the open; keep your head and ears covered.', 'सवारी के इंतज़ार में खुले में मत बैठिए, सिर और कान ढक कर रखिए।'],
  },
  guard: {
    fog: ['Keep a torch with you on night duty; visibility will be very low.', 'रात की ड्यूटी में टॉर्च साथ रखिए, दिखाई बहुत कम देगा।'],
    cold: ['On night duty wear several layers, cover your head, ears and feet, and keep drinking something warm.', 'रात की ड्यूटी में कई परतों में कपड़े पहनिए, सिर, कान और पैर ढक कर रखिए, और गरम पानी या चाय पीते रहिए।'],
  },
  vendor: {
    fog: ['If you go to the mandi early, walk on the side of the road and carry a light.', 'सुबह जल्दी मंडी जाएँ तो सड़क के किनारे चलिए और रोशनी साथ रखिए।'],
    cold: ['If you start early, wear full warm clothes and dry wet hands and feet right away.', 'सुबह जल्दी निकलें तो पूरे गरम कपड़े पहनिए, और गीले हाथ-पैर तुरंत सुखाइए।'],
  },
  construction: {
    fog: ['Do not work at height in the morning fog.', 'सुबह के कोहरे में ऊँचाई पर काम मत कीजिए।'],
    cold: ['Change out of wet clothes immediately and don\'t sleep on the bare floor at the site.', 'गीले कपड़े तुरंत बदलिए, और साइट पर ठंडी ज़मीन पर सीधे मत सोइए।'],
  },
  other: {
    fog: ['Walk carefully in the fog and carry a light.', 'कोहरे में संभलकर चलिए और रोशनी साथ रखिए।'],
    cold: ['Wear warm layers and keep your head, ears and feet covered.', 'कई परतों में कपड़े पहनिए, सिर, कान और पैर ढक कर रखिए।'],
  },
};

/**
 * Build the bulletin. Every sentence comes from the forecast numbers and fixed rules,
 * so the same forecast always produces the same message.
 */
function buildBulletin({ worker, area, forecast, shelters, generatedAt }) {
  const cold = coldLevel(forecast.minTempC);
  const fog = fogLevel(forecast.minVisibilityM);
  const shelter = pickShelter(area, shelters || []);
  const en = [], hi = [];
  const t = Math.round(forecast.minTempC);

  en.push(`Namaste ${worker.name}. This is ColdCall, with tonight's update for ${area.name}.`);
  hi.push(`नमस्ते ${worker.name} जी। ये कोल्डकॉल है, ${area.nameHi} के लिए आज रात की ख़बर।`);

  en.push(`Tonight the temperature will fall to ${t} ${Math.abs(t) === 1 ? 'degree' : 'degrees'}, around ${timeEn(forecast.minTempAt)}.`);
  hi.push(`आज रात तापमान ${t} डिग्री तक गिरेगा, ${timeHi(forecast.minTempAt)} के आसपास।`);
  if (cold.level === 3) { en.push('This is severe cold.'); hi.push('ये भीषण ठंड है।'); }
  else if (cold.level === 2) { en.push('It will be a very cold night.'); hi.push('बहुत ठंडी रात रहेगी।'); }
  else if (cold.level === 1) { en.push('It will be a cold night.'); hi.push('रात ठंडी रहेगी।'); }

  if (fog.level >= 2 && forecast.fogStart) {
    en.push(`${fog.label} from ${timeEn(forecast.fogStart)} to ${timeEn(forecast.fogEnd)}. You may not see beyond ${visEn(forecast.minVisibilityM)}.`);
    hi.push(`${timeHi(forecast.fogStart)} से ${timeHi(forecast.fogEnd)} तक ${fog.labelHi} रहेगा। ${visHi(forecast.minVisibilityM)} से आगे दिखाई नहीं देगा।`);
  } else if (fog.level === 1) {
    en.push(`Some fog around ${timeEn(forecast.minVisibilityAt)}.`);
    hi.push(`${timeHi(forecast.minVisibilityAt)} के आसपास हल्का कोहरा रहेगा।`);
  }

  const advice = ADVICE[worker.occupation] || ADVICE.other;
  if (fog.level >= 2) { en.push(advice.fog[0]); hi.push(advice.fog[1]); }
  if (cold.level >= 1) { en.push(advice.cold[0]); hi.push(advice.cold[1]); }
  if (cold.level >= 1) {
    en.push('Never sleep with a coal angithi or heater burning in a closed room. It can kill.');
    hi.push('बंद कमरे में अंगीठी या कोयला जलाकर कभी मत सोइए, इससे जान जा सकती है।');
  }
  if (cold.level === 3) {
    en.push('If someone is shivering badly or seems confused, call 112 right away.');
    hi.push('अगर कोई बहुत काँप रहा हो या होश में न लगे, तो तुरंत 112 पर फ़ोन कीजिए।');
  }
  if (cold.level === 0 && fog.level === 0) {
    en.push('No cold or fog warning tonight, but keep warm clothes with you.');
    hi.push('आज रात ठंड या कोहरे की चेतावनी नहीं है, फिर भी गरम कपड़े साथ रखिए।');
  }

  if (shelter && !shelter.full) {
    const one = shelter.bedsFree === 1;
    en.push(`The nearest night shelter with space is ${shelter.name}, ${shelter.distanceKm} km away. ${one ? '1 bed is' : `${shelter.bedsFree} beds are`} free right now.`);
    hi.push(`जहाँ जगह है, वहाँ का सबसे नज़दीकी रैन बसेरा है ${shelter.nameHi || shelter.name}, ${shelter.distanceKm} किलोमीटर दूर। अभी ${one ? 'एक बिस्तर खाली है' : `${shelter.bedsFree} बिस्तर खाली हैं`}।`);
  } else if (shelter) {
    en.push(`All nearby night shelters are full right now. The nearest is ${shelter.name}, ${shelter.distanceKm} km away; ask there about other places.`);
    hi.push(`अभी पास के सभी रैन बसेरे भरे हुए हैं। सबसे नज़दीकी है ${shelter.nameHi || shelter.name}, ${shelter.distanceKm} किलोमीटर दूर, वहाँ दूसरी जगह के बारे में पूछिए।`);
  }

  en.push('To hear this again, give a missed call to this number.');
  hi.push('दोबारा सुनने के लिए इसी नंबर पर मिस्ड कॉल दीजिए।');

  const text = en.join(' ');
  const textHi = hi.join(' ');
  return {
    workerId: worker.id,
    generatedAt,
    area,
    forecast,
    cold,
    fog,
    shelter,
    text,
    textHi,
    message: worker.lang === 'en' ? text : textHi,
  };
}

module.exports = { buildBulletin, coldLevel, fogLevel, pickShelter, distanceKm, timeHi, timeEn };
