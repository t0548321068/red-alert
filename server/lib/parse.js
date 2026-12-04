// פענוח ההתרעות מכל המקורות, ומניעת כפילויות - בלי צד-השפעות (בלי רשת, Firebase או קבצים),
// כדי שאפשר לבדוק אותם בבדיקות האוטומטיות (test/) לפני כל עדכון של השרת
const { ilTime } = require('./util');

const THREATS = { 0: 'ירי רקטות וטילים', 1: 'אירוע חומרים מסוכנים', 2: 'חדירת מחבלים', 3: 'רעידת אדמה', 4: 'חשש לצונאמי',
  5: 'חדירת כלי טיס עוין', 6: 'חשש לאירוע רדיולוגי', 7: 'חשש לאירוע כימי', 8: 'התרעות פיקוד העורף' };
const PRE = 'בדקות הקרובות צפויות להתקבל התרעות באזורך', END = 'האירוע הסתיים';

// ---- טלגרם ----
const decodeHtml = h => h.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
// שורת תאריך בסוגריים (למשל "(30/11/2026 - 17:44:18)" בערוץ פאץ') - לא יישוב
const DATE_LINE_RE = /^\(?\s*\d{1,2}[\/.]\d{1,2}[\/.]\d{2,4}/;
const SECONDS_RE = /\(\s*[\d\s]*(שניות|דקות|מיידי)[^)]*\)/g, DATE_RE = /\(\d{1,2}\/\d{1,2}\/\d{4}\).*$/, ENDED_IN_RE = /הסתיים ב(.+)/;
// מילים שמופיעות רק בחתימה / בכותרת של ערוץ ("צופר - צבע אדום", "רדאר 📡") - אף פעם לא ביישוב
const NOT_AREA = /צבע אדום|רדאר|כומתה|פיקוד העורף|התרעה|התראה|יישובים|ישובים|טלגרם/;
const skip = l => l.startsWith('אזור') || /מרחב המוגן|השוהים|הסתיים|הוסר החשש|החשש הוסר|בדקות הקרובות|\.|היכנסו|בהמשך ל|נעלו|הישארו|\|/.test(l) ||
  l.startsWith('עדכון') || l.startsWith('על תושבי');

/** הודעת טלגרם -> { title, areas } או null */
function telegram(text) {
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  let title;
  if (/הסתיים|הוסר החשש|החשש הוסר|ניתן לצאת|סיום אירוע/.test(text)) title = END;
  else if (text.includes('בדקות הקרובות')) title = PRE;
  else if (text.includes('כלי טיס')) title = 'חדירת כלי טיס עוין';
  else if (text.includes('מחבלים')) title = 'חדירת מחבלים';
  else if (/צבע אדום|רקטות|אזעקה/.test(text)) title = 'ירי רקטות וטילים';
  else title = lines[0].replace(DATE_RE, '').replace(/[^\p{L}\p{N} '"-]/gu, '').trim();
  if (!title) return null;
  const hasBullets = lines.some(l => l.includes('•'));
  let under = false;
  const areas = lines.flatMap((l, i) => {
    const ended = ENDED_IN_RE.exec(l), bullet = l.includes('•');
    const afterBullet = l.split('•').slice(1).join('•');
    const ci = afterBullet.lastIndexOf(':'), afterColon = ci >= 0 ? afterBullet.slice(ci + 1).trim() : '';
    if (ended) return ended[1].split(',');
    if (bullet && l.includes(' - ')) { under = false; return l.slice(l.indexOf(' - ') + 3).split(','); }
    if (bullet && afterColon) { under = false; return afterColon.split(','); }
    if (bullet) { under = true; return []; }
    if (i > 0 && (!hasBullets || under) && !skip(l)) return l.split(',');
    return [];
  }).map(a => a.replace(SECONDS_RE, '').trim().replace(/\.+$/, '')).filter(a => a && a.length <= 40 && !NOT_AREA.test(a) && !DATE_LINE_RE.test(a));
  return areas.length ? { title, areas } : null;
}

// ---- צופר ----
/** הודעה של צופר -> { title, areas } או null. cityIds: מזהה עיר של צופר -> שם אזור */
function tzofar(m, cityIds) {
  const d = m && m.data; if (!d) return null;
  if (m.type === 'ALERT' && !d.isDrill && THREATS[d.threat ?? 0] && Array.isArray(d.cities))
    return { title: THREATS[d.threat ?? 0], areas: d.cities };
  if (m.type === 'SYSTEM_MESSAGE' && (d.instructionType === 0 || d.instructionType === 1)) {
    const areas = (d.citiesIds || []).map(i => cityIds[i]).filter(Boolean);
    if (areas.length) return { title: d.instructionType === 0 ? PRE : END, areas };
  }
  return null;
}

// ---- פיקוד העורף ----
/** הקובץ החי -> { id, title, areas } או null (ריק / בלי מזהה / בלי יישובים / לא JSON) */
function orefLive(txt) {
  let j; try { j = JSON.parse(txt); } catch (_) { return null; }
  if (!j || !j.id) return null;
  return { id: String(j.id), title: j.title || 'התראה', areas: Array.isArray(j.data) ? j.data : [] };
}

/** הארכיון החדש (מקובץ לפי ימים) -> שורות בפורמט ההיסטוריה, או null אם זו לא תשובה בפורמט שלו */
function archiveRows(t) {
  if (!t.startsWith('{')) return null;
  const rows = [];
  for (const day of JSON.parse(t).alarmsGroupedByDate || []) for (const o of day.value || []) {
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(String(o.date || '')), tm = String(o.time || '');
    rows.push({ data: o.data, category_desc: o.category_Desc, date: o.date, time: o.time,
      alertDate: m && tm.length >= 8 ? `${m[3]}-${m[2]}-${m[1]}T${tm.slice(0, 8)}` : o.dateTime });
  }
  return rows;
}

/** שורות היסטוריה -> התרעות מ-90 השניות האחרונות, מקובצות לפי סוג + זמן: [{ title, at, areas }] */
function historyGroups(rows, now = Date.now()) {
  const by = new Map();
  for (const o of rows) {
    const at = ilTime(String(o.alertDate || ''));
    if (!at || now - at > 90 * 1000) continue;
    const title = o.title || o.category_desc || 'התראה';
    const k = title + '|' + at;
    if (!by.has(k)) by.set(k, { title, at, areas: [] });
    by.get(k).areas.push(o.data);
  }
  return [...by.values()];
}

// ---- כפילויות ושליחה ----
const DEDUP_MS = 2 * 60 * 1000;
/**
 * אותה התרעה מכמה מקורות נשלחת פעם אחת: יישוב שכבר נשלח עם אותה כותרת ב-2 הדקות האחרונות - לא שוב,
 * אלא אם זה מטח חדש (מזהה אחר של פיקוד העורף). sentAt / lastEid - המצב (Map), מתעדכן כאן.
 * מחזיר את היישובים לשליחה
 */
function fresh(sentAt, lastEid, title, areas, eid, now = Date.now()) {
  for (const [k, t] of sentAt) if (now - t > DEDUP_MS) { sentAt.delete(k); lastEid.delete(k); }
  const out = [...new Set(areas.map(a => String(a).trim()).filter(Boolean))].filter(a => {
    const k = title + '|' + a;
    if (!sentAt.has(k)) return true;
    if (!eid) return false;
    // כבר נשלח ממקור אחר (בלי מזהה) - זה אותו אירוע; זוכרים את המזהה שלו למטח הבא
    if (!lastEid.has(k)) { lastEid.set(k, eid); return false; }
    return lastEid.get(k) !== eid;
  });
  for (const a of out) { const k = title + '|' + a; sentAt.set(k, now); if (eid) lastEid.set(k, eid); }
  return out;
}

/** הודעה ל-Firebase מוגבלת בגודל - הרבה יישובים (כל הארץ) מתחלקים לכמה הודעות */
function chunks(areas, max = 3000) {
  const out = []; let cur = [];
  for (const a of areas) {
    if (Buffer.byteLength(JSON.stringify([...cur, a])) > max) { out.push(cur); cur = []; }
    cur.push(a);
  }
  if (cur.length) out.push(cur);
  return out;
}


// ---- אתרי התרעות נוספים (דצמבר 2026) ----
/** תשובה בפורמט הקובץ החי של פיקוד העורף - אובייקט אחד או רשימה (alertmap). -> [{ id, title, areas }] */
function orefAny(txt) {
  let j; try { j = JSON.parse(txt); } catch (_) { return null; }
  const list = Array.isArray(j) ? j : [j];
  return list.map(o => o && typeof o === 'object' ? orefLive(JSON.stringify(o)) : null).filter(x => x && x.areas.length);
}
/** tzevadom.com (חיבור חי / התרעות אחרונות): { id, type, cities, description }. סוגים כמו צופר; 11 = הודעת טקסט של פיקוד העורף */
function tzevadom(m) {
  if (!m || !Array.isArray(m.cities) || !m.cities.length) return null;
  const title = m.type === 11 ? String(m.description || '').trim() : THREATS[m.type];
  if (!title) return null;
  return { id: String(m.id || m.type + '|' + m.startTime), title, areas: m.cities };
}
/** rocketil.live: { alerts: [{ id, timestamp(ms), region_name, payload_json }] } -> התרעות מ-90 השניות האחרונות */
function rocketil(j, now = Date.now()) {
  const by = new Map();
  for (const a of (j && j.alerts) || []) {
    if (!a || now - +a.timestamp > 90 * 1000) continue;
    let p = {}; try { p = JSON.parse(a.payload_json || '{}'); } catch (_) {}
    const title = p.oref_title, area = p.oref_city || a.region_name;
    if (!title || !area) continue;
    const at = Math.round(+a.timestamp / 1000) * 1000, k = title + '|' + at;
    if (!by.has(k)) by.set(k, { id: k, title, at, areas: [] });
    by.get(k).areas.push(area);
  }
  return [...by.values()];
}
/** mivzaklive.co.il (באנר): { has_alert, alert: { banner_key, title, cities, started_at_ms, expires_at_ms } } */
function mivzak(j, now = Date.now()) {
  const a = j && j.has_alert && j.alert;
  if (!a || !Array.isArray(a.cities) || !a.cities.length || (a.expires_at_ms && now > a.expires_at_ms)) return null;
  const title = String(a.title || a.banner_title || '').trim();
  return title ? { id: a.banner_key + '|' + a.started_at_ms, title, areas: a.cities } : null;
}
/** threats.co.il: [{ id, alertDate (שעון ישראל), title, data }] -> התרעות מ-90 השניות האחרונות */
function threats(rows, now = Date.now()) {
  if (!Array.isArray(rows)) return null;
  const flat = [];
  for (const r of rows) for (const a of String((r && r.data) || '').split(',')) if (a.trim()) flat.push({ ...r, data: a.trim() });
  return historyGroups(flat, now);
}
/** redalertil.live (הודעת ערוץ): רק הודעות רשמיות - { msgType: 'official', text } -> { title, areas } */
function redalertil(o) {
  if (!o || o.msgType !== 'official' || !o.text) return null;
  return telegram(String(o.text).replace(/\*\*/g, ''));
}

/** ערוץ הטלגרם @red_color (HTML של ההודעה): היישובים בתוך blockquote, שורת ההנחיה אחריהם ("ירי רקטות וטילים - היכנסו...") */
function redColor(html) {
  const areas = [...String(html).matchAll(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi)]
    .flatMap(m => decodeHtml(m[1]).split(/[,\n]/)).map(a => a.trim()).filter(a => a && a.length <= 40 && !NOT_AREA.test(a));
  if (!areas.length) return null;
  const lines = decodeHtml(String(html)).split('\n').map(l => l.trim()).filter(Boolean);
  const head = lines[0] || '';
  const last = String(html).toLowerCase().lastIndexOf('</blockquote>');
  const after = decodeHtml(String(html).slice(last + 13)).split('\n').map(l => l.trim())
    .filter(l => l && !/^\d{1,2}\/\d{1,2}\/\d{4}/.test(l) && !/@red_color|ערוץ התרעות|תרומות|לתרומות|מערכת פרטית/.test(l));
  const instr = after[after.length - 1] || '';
  let title;
  if (/סיום אירוע/.test(head) || /הסתיים|הוסר החשש|החשש הוסר|הנחיות חזרה|ניתן לצאת/.test(instr)) title = END;
  else if (/בדקות הקרובות|מקדימה/.test(head + ' ' + instr)) title = PRE;
  else {
    const t = instr.split(' - ')[0].trim();
    title = Object.values(THREATS).includes(t) ? t : (/כלי טיס/.test(instr) ? 'חדירת כלי טיס עוין' : /מחבלים/.test(instr) ? 'חדירת מחבלים' : 'ירי רקטות וטילים');
  }
  return { title, areas };
}

/** attack.co.il (חיבור חי): { type: 'alerts', data: [{ location, title, alertDate }] } -> התרעות מ-90 השניות האחרונות, מקובצות לפי סוג + זמן */
function attack(m, now = Date.now()) {
  if (!m || m.type !== 'alerts' || !Array.isArray(m.data)) return [];
  const by = new Map();
  for (const e of m.data) {
    if (!e || !e.location || !e.title || e.state === 'gray') continue;
    let at = new Date(String(e.alertDate || '').replace(/(\.\d{3})\d+/, '$1')).getTime();
    if (isNaN(at)) at = now;
    if (now - at > 90 * 1000) continue;
    at = Math.round(at / 1000) * 1000;
    const k = e.title + '|' + at;
    if (!by.has(k)) by.set(k, { id: k, title: String(e.title).trim(), at, areas: [] });
    by.get(k).areas.push(String(e.location).trim());
  }
  return [...by.values()];
}

/** rocketalert.live (SSE): { alerts: [{ name, alertTypeId, timeStamp }] }. רק רקטות (1) וכלי טיס (2), בלי הודעות "KEEP_ALIVE" */
function rocketalert(j) {
  const by = new Map();
  for (const a of (j && j.alerts) || []) {
    const title = a && { 1: 'ירי רקטות וטילים', 2: 'חדירת כלי טיס עוין' }[a.alertTypeId];
    if (!title || !a.name || a.name === 'KEEP_ALIVE') continue;
    const k = title + '|' + (a.timeStamp || '');
    if (!by.has(k)) by.set(k, { id: k, title, areas: [] });
    by.get(k).areas.push(String(a.name).trim());
  }
  return [...by.values()];
}

/** redalert.me (אפליקציית "צבע אדום"), /alerts/all: [{ id, date (שניות), area, threat }] -> התרעות מ-120 השניות האחרונות */
const RA_THREAT = { missiles: THREATS[0], hazardousMaterials: THREATS[1], terroristInfiltration: THREATS[2], earthQuake: THREATS[3],
  tsunami: THREATS[4], hostileAircraftIntrusion: THREATS[5], radiologicalEvent: THREATS[6], earlyWarning: PRE, leaveShelter: END };
function redalertme(arr, now = Date.now()) {
  const by = new Map();
  for (const a of Array.isArray(arr) ? arr : []) {
    const title = a && RA_THREAT[a.threat];   // תרגילים, בדיקות והודעות מערכת - לא
    const at = a && +a.date * 1000;
    if (!title || !a.area || !at || now - at > 120 * 1000) continue;
    const k = a.threat + '|' + a.date;
    if (!by.has(k)) by.set(k, { id: k, title, at, areas: [] });
    by.get(k).areas.push(String(a.area).trim());
  }
  return [...by.values()];
}

/** צופר, ההתרעות הפעילות (api.tzevaadom.co.il/notifications): [{ notificationId, time (שניות), threat, isDrill, cities }] - כמו בחיבור החי */
function tzofarNow(arr, now = Date.now()) {
  if (!Array.isArray(arr)) return null;
  return arr.map(d => {
    const r = tzofar({ type: 'ALERT', data: d }, {});
    if (!r || (d.time && now - d.time * 1000 > 120 * 1000)) return null;
    return { id: String(d.notificationId || d.threat + '|' + d.time), ...r };
  }).filter(Boolean);
}


// malleralert.com (socket.io): alert {type: alarm|warning, cities:[{name,coords}]} ו-release {cities}.
// לאזעקה אין סוג איום - לא נכנסת. רק התרעה מקדימה (warning) וסיום (release).
function maller(ev, d) {
  if (!d || !Array.isArray(d.cities)) return null;
  const areas = d.cities.map(c => typeof c === 'string' ? c : c && c.name).filter(Boolean).map(s => String(s).trim()).filter(Boolean);
  if (!areas.length) return null;
  if (ev === 'release') return { title: END, areas };
  if (ev === 'alert' && d.type === 'warning') return { title: PRE, areas };
  return null;
}

// ---- הפוש של אפליקציית פיקוד העורף (MQTT, דצמבר 2026) ----
/** רשימת היישובים של פיקוד העורף (cities_heb.json) -> מזהה יישוב -> שם */
function orefCityMap(list) {
  const m = new Map();
  for (const c of Array.isArray(list) ? list : []) {
    const id = String((c && c.id) || '').trim(), name = String((c && c.label) || '').split('|')[0].trim();
    if (id && name) m.set(id, name);
  }
  return m;
}
/** הודעת פוש: { id, title, citiesIds: "5001405,5001234", threatId, time } -> { id, title, areas, at } או null.
 *  הודעה ישנה מ-maxAgeMs (למשל שנשמרה בזמן ניתוק) - null */
function orefPush(m, cityMap, now = Date.now(), maxAgeMs = 120 * 1000) {
  if (!m || typeof m !== 'object') return null;
  const raw = String(m.title || '').trim();
  const id = String(m.id || m.msgId || '').trim();
  if (!raw || !id) return null;
  const at = m.time ? Date.parse(String(m.time).replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : now;
  if (Number.isFinite(at) && now - at > maxAgeMs) return null;
  const areas = [...new Set(String(m.citiesIds || '').split(',').map(x => x.trim().replace(/^500/, '')).map(x => cityMap.get(x)).filter(Boolean))];
  if (!areas.length) return null;
  const title = /הסתיים/.test(raw) ? END : /בדקות הקרובות/.test(raw) ? PRE : raw;
  return { id, title, areas, at: Number.isFinite(at) ? at : now };
}

/** הפוש של אפליקציית "צבע אדום" (RedAlert, Pushy, נושא all): { id, type: alert|test..., threat, cities: "א|ב", leaveShelter } */
function redalertPush(m) {
  if (!m || typeof m !== 'object' || (m.type !== 'alert' && m.type !== 'secondary_alert')) return null;
  const title = String(m.leaveShelter) === '1' ? END : RA_THREAT[m.threat];   // תרגילים והודעות מערכת - לא
  const areas = [...new Set(String(m.cities || '').split('|').map(x => x.trim()).filter(Boolean))];
  if (!title || !areas.length) return null;
  return { id: String(m.id || (m.threat + '|' + areas.join(','))), title, areas };
}

module.exports = { redalertPush, orefCityMap, orefPush, maller, tzofarNow, redalertme, rocketalert, redColor, attack, orefAny, tzevadom, rocketil, mivzak, threats, redalertil, NOT_AREA, THREATS, PRE, END, decodeHtml, telegram, tzofar, orefLive, archiveRows, historyGroups, fresh, chunks, DEDUP_MS };
