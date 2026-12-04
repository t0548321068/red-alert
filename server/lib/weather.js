// מזג אוויר מ-OpenWeather: המפתח רק כאן בשרת (הקובץ openweather.key, לא נכנס לגיט).
// הקוד מתורגם לקודי WMO שהאפליקציה מכירה. שמור 5 דקות לכל ~100 מטר, עם שם המקום מ-OpenStreetMap
const fs = require('fs');
const path = require('path');
const { get, log } = require('./util');

const wxCache = new Map();
function wmo(id) {
  if (id >= 200 && id < 300) return 95;
  if (id >= 300 && id < 400) return 51;
  if (id === 511) return 66;
  if (id >= 520 && id < 600) return 80;
  if (id >= 500 && id < 600) return 61;
  if (id >= 600 && id < 700) return 71;
  if (id >= 700 && id < 800) return 45;
  if (id === 800) return 0;
  if (id === 801) return 1;
  if (id === 802) return 2;
  return 3;
}

// מכסה: עד 40 פניות בדקה ל-OpenWeather (החינמי - 60). מעבר לזה הטלפון עובר ל-Open-Meteo
const owm = { start: 0, n: 0 };
async function serve(res, lat, lon) {
  const fail = c => { res.writeHead(c); res.end(); };
  let key = '';
  try { key = fs.readFileSync(path.join(__dirname, '..', 'openweather.key'), 'utf8').trim(); } catch (_) {}
  if (!key || !isFinite(lat) || !isFinite(lon)) return fail(503);
  const ck = lat.toFixed(4) + ',' + lon.toFixed(4);   // ~11 מטר - כמו שם המקום (ב-100 מטר נשמר שם של נקודה אחרת במשבצת)
  const hit = wxCache.get(ck);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(hit.body); }
  const now = Date.now();
  if (now - owm.start > 60 * 1000) { owm.start = now; owm.n = 0; }
  if (++owm.n > 40) return fail(503);
  try {
    const j = JSON.parse(await get(`https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&lang=he&appid=${encodeURIComponent(key)}`));
    const w = (j.weather || [])[0] || {};
    const place = await placeName(lat, lon);
    const body = JSON.stringify({ temp: Math.round(j.main.temp), code: wmo(w.id || 800), isDay: String(w.icon || 'd').endsWith('d'), desc: w.description || '', place });
    wxCache.set(ck, { at: Date.now(), body });
    if (wxCache.size > 500) wxCache.delete(wxCache.keys().next().value);
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(body);
  } catch (e) { log('weather failed', e.message); fail(502); }
}

// ---- שם המקום ("שכונה, עיר") ----
const placeCache = new Map();
let nomNext = 0;
async function placeName(lat, lon) {
  // זוכרים שם לכל ~11 מטר (4 ספרות). קודם 3 ספרות (~110 מטר) - ליד גבול בין שכונות נשמר שם של נקודה אחרת במשבצת
  const k = lat.toFixed(4) + ',' + lon.toFixed(4);
  if (placeCache.has(k)) return placeCache.get(k);
  // OpenStreetMap: לכל היותר פנייה אחת בשנייה (הכלל שלהם). תור ארוך מדי - בלי שם הפעם
  const now = Date.now(), wait = Math.max(0, nomNext - now);
  if (wait > 5000) return '';
  nomNext = Math.max(now, nomNext) + 1000;
  if (wait) await new Promise(r => setTimeout(r, wait));
  let name = '';
  try {
    // רמת פירוט 17 - כמו שהטלפון שאל לפני שהשם עבר לשרת (ב-18 חזרה לפעמים השכונה הסמוכה)
    const a = (JSON.parse(await get(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=17&lat=${lat}&lon=${lon}&accept-language=he`,
      { 'User-Agent': 'TzofarHerumServer/1.0 (t0548321068 red-alert)' })).address) || {};
    const city = ['city', 'town', 'village', 'municipality'].map(x => a[x]).find(x => x && !x.startsWith('מועצה אזורית'));   // מועצה אזורית = השטח שמסביב, לא המקום
    let hood = ['neighbourhood', 'suburb', 'quarter', 'residential'].map(x => a[x]).find(x => x && x !== city);
    // תת-שכונה ("פסגת זאב מערב") - לפי נקודת השכונה הקרובה ביותר, ולא לפי הרחוב (ראו nearestHood)
    if (a.suburb && a.neighbourhood && a.neighbourhood !== a.suburb && a.neighbourhood.startsWith(a.suburb)) {
      try { hood = nearestHood(lat, lon, a.suburb, await hoodNodes(lat, lon, a.suburb)) || hood; } catch (_) {}
    }
    name = [hood, city].filter(Boolean).join(', ');
  } catch (_) {}
  if (name) { placeCache.set(k, name); if (placeCache.size > 5000) placeCache.delete(placeCache.keys().next().value); }
  return name;
}

// ---- תת-שכונות: בחלק מהשכונות (למשל פסגת זאב מזרח / מערב) אין במפה גבולות - רק נקודה לכל תת-שכונה,
// ו-OpenStreetMap משייך כל רחוב לאחת מהן לפי הרחוב כולו. ליד האמצע השם מתחלף בתזוזה קטנה של המיקום.
// במקום זה: תת-השכונה שהנקודה שלה הכי קרובה למיקום עצמו ----
const hoodCache = new Map();   // שם השכונה -> { at, nodes: [{ name, lat, lon }] }
const SIDES = ['מזרח', 'מערב', 'צפון', 'דרום', 'מרכז'];
async function hoodNodes(lat, lon, suburb) {
  const c = hoodCache.get(suburb);
  if (c && Date.now() - c.at < 24 * 3600 * 1000) return c.nodes;
  // הנקודות של תת-השכונות ("<שכונה> מזרח" וכו') - מ-OpenStreetMap (Nominatim), פעם ביום לכל שכונה.
  // לכל היותר פנייה אחת בשנייה (הכלל שלהם) - כמו בשם המקום
  const nodes = [];
  for (const side of SIDES) {
    const wait = Math.max(0, nomNext - Date.now());
    nomNext = Math.max(Date.now(), nomNext) + 1000;
    if (wait) await new Promise(r => setTimeout(r, wait));
    const r = JSON.parse(await get(`https://nominatim.openstreetmap.org/search?format=json&limit=3&accept-language=he&q=${encodeURIComponent(suburb + ' ' + side)}`,
      { 'User-Agent': 'TzofarHerumServer/1.0 (t0548321068 red-alert)' }));
    for (const e of r) {
      const n = { name: e.name || '', lat: +e.lat, lon: +e.lon };
      // רק נקודת שכונה בשם המדויק, ולא רחוקה (שם זהה בעיר אחרת)
      if (e.type === 'neighbourhood' && n.name === suburb + ' ' + side && Math.hypot(n.lat - lat, n.lon - lon) < 0.05) { nodes.push(n); break; }
    }
  }
  hoodCache.set(suburb, { at: Date.now(), nodes });
  return nodes;
}

/** תת-השכונה הקרובה ביותר (מאותה שכונה) למיקום; null - אין */
function nearestHood(lat, lon, suburb, nodes) {
  let best = null, bd = Infinity;
  const k = Math.cos(lat * Math.PI / 180);
  for (const n of nodes || []) {
    if (!n.name.startsWith(suburb) || n.name === suburb) continue;
    const d = Math.hypot(n.lat - lat, (n.lon - lon) * k);
    if (d < bd) { bd = d; best = n.name; }
  }
  return best;
}

module.exports = { serve, nearestHood };
