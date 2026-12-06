// אתרי התרעות נוספים (דצמבר 2026): כל אחד מקור נפרד, בדיוק כמו צופר וטלגרם.
// חיבור חי: tzevadom.com, attack.co.il ו-malleralert.com (WebSocket), redalertil.live ו-rocketalert.live (SSE). בדיקה חוזרת: כל 3 שניות (רשימות אחרונות - כל 5).
// חסימה / שגיאה - המקור נח 30 שניות, שלא ייחסם השרת. התרעה שכבר נשלחה (אותו מזהה) - לא שוב.
const https = require('https');
const WebSocket = require('ws');
const { get, once, fail, log } = require('../lib/util');
const { send } = require('../lib/push');
const { ok, setOpen } = require('../lib/health');
const P = require('../lib/parse');   // הפענוח עצמו (נבדק בבדיקות)

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';
const hdr = site => ({ 'User-Agent': UA, Accept: 'application/json, text/plain, */*', Origin: site, Referer: site + '/' });

// מזהים שכבר נשלחו מכל מקור (עד 300 אחרונים)
const seenIds = {};
function fresh(key, id) {
  const s = seenIds[key] = seenIds[key] || new Set();
  if (s.has(id)) return false;
  s.add(id); if (s.size > 300) s.delete(s.values().next().value);
  return true;
}
// בדיקה ראשונה של כל מקור (אחרי הפעלה / חיבור מחדש) - רק מסמנים את מה שקיים, בלי לשלוח;
// והתרעה עם שעה ישנה מ-90 שניות לא נשלחת (תקלת 6.12.2026: התרעות ישנות נשלחו כחדשות)
const primed = new Set();
const MAX_AGE_MS = 90 * 1000;
// prime - רק במקורות בבדיקה חוזרת (רשימה); בחיבור חי (WebSocket / SSE) כל הודעה היא חדשה
function out(key, list, at, prime = false) {
  const first = prime && !primed.has(key); if (prime) primed.add(key);
  for (const a of list || []) {
    if (!a || !fresh(key, String(a.id || a.title + '|' + a.at)) || first) continue;
    const t = a.at || at || Date.now();
    if (Date.now() - t > MAX_AGE_MS) continue;
    send(a.title, a.areas, key, t);
  }
}

// ---- בדיקה חוזרת ----
// [מפתח, כתובת, אתר (לכותרות), כל כמה זמן, פענוח: טקסט -> רשימת התרעות או null (תשובה לא תקינה)]
const json = t => { try { return JSON.parse(t); } catch (_) { return undefined; } };
const POLL = [
  // oref-map.org: מעבר ציבורי לקובץ החי של פיקוד העורף - עוד דרך אל פיקוד העורף. oref-map.org/api/alerts תמיד מפנה
  // (302) לשרת המעבר שלהם, ולכן פונים אליו ישירות
  ['orefmap', 'https://orefproxy5.oref-map.org/api2/alerts', 'https://oref-map.org', 3000, t => t ? P.orefAny(t) : []],
  ['missileeye', 'https://missileeye.com/api/alerts', 'https://missileeye.com', 3000, t => t ? P.orefAny(t) : []],
  ['alertmap', 'https://oref.gurutv.online/oref-proxy.php?type=alerts', 'https://alertmap.online', 3000, t => t ? P.orefAny(t) : []],
  ['wizzo', 'https://redalert.wizzo.media/redAlert.json', 'https://redalert.wizzo.media', 3000, t => t ? P.orefAny(t) : []],
  ['mivzaklive', 'https://www.mivzaklive.co.il/wp-json/mpha/v1/banner', 'https://www.mivzaklive.co.il', 3000,
    t => { const j = json(t); return j && j.success ? [P.mivzak(j)].filter(Boolean) : null; }],
  ['rocketil', 'https://api.rocketil.live/api/alerts', 'https://rocketil.live', 5000,
    t => { const j = json(t); return j && Array.isArray(j.alerts) ? P.rocketil(j) : null; }],
  ['threats', 'https://threats.co.il/serve-alerts.php', 'https://threats.co.il', 3000, t => P.threats(json(t))],
  // כורה (kore.co.il) - קובץ ההתרעות שלהם מתעדכן כל כמה שניות; 'null' כשאין התרעה. הפענוח כמו של פיקוד העורף (דצמבר 2026)
  ['kore', 'https://www.kore.co.il/redAlert.json', 'https://www.kore.co.il', 3000, t => t && t.trim() !== 'null' ? P.orefAny(t) : []],
  // צופר בבדיקה חוזרת (ההתרעות הפעילות) - דרך נוספת לצופר, אם החיבור החי נופל (דצמבר 2026)
  ['tzofarnow', 'https://api.tzevaadom.co.il/notifications', 'https://www.tzevaadom.co.il', 3000, t => P.tzofarNow(json(t))],
  // אפליקציית "צבע אדום" (redalert.me) - ההתרעות האחרונות, כולל מקדימות וסיום (דצמבר 2026)
  // כתובות גיבוי של אותו שרת (מהקוד הפתוח של האפליקציה) - נחסמת אחת, עוברים לבאה
  ['redalertme', ['https://redalert.me/alerts/all', 'https://api.redalert.me/alerts/all', 'https://api.tzevaadom.app/alerts/all', 'https://tzevaadom.app/alerts/all'], 'https://redalert.me', 3000, t => { const j = json(t); return Array.isArray(j) ? P.redalertme(j) : null; }],
];
const lastPoll = {}, restUntil = {};
// אתרים שחוסמים (403) כתובת עם פרמטר - בלי ?t= (redalert.me, דצמבר 2026)
const NO_BUST = new Set(['redalertme']);
const urlAt = {};
function pollAll() {
  for (const [key, url, site, every, parse] of POLL) {
    if (Date.now() < (restUntil[key] || 0) || Date.now() - (lastPoll[key] || 0) < every) continue;
    lastPoll[key] = Date.now();
    once(key, async () => {
      try {
        // כמה כתובות לאותו מקור - מתחילים מזו שעבדה אחרונה
        const urls = Array.isArray(url) ? url : [url], u = urls[(urlAt[key] || 0) % urls.length];
        try {
          const t = await get(NO_BUST.has(key) ? u : u + (u.includes('?') ? '&' : '?') + 't=' + Date.now(), hdr(site));
          const list = parse(t);
          if (!list) throw new Error('תשובה לא תקינה: ' + t.slice(0, 80));
          ok(key);
          out(key, list, undefined, true);
        } catch (e) {
          urlAt[key] = ((urlAt[key] || 0) + 1) % urls.length;
          if (urlAt[key] === 0) { fail(key, e); restUntil[key] = Date.now() + 30 * 1000; }   // כל הכתובות נכשלו
          else log(key + ': ' + u + ' לא עונה (' + e.message + ') - עוברים ל-' + urls[urlAt[key]]);
        }
      } catch (e) { fail(key, e); restUntil[key] = Date.now() + 30 * 1000; }
    });
  }
}

// ---- tzevadom.com: WebSocket, כמו צופר ----
function tzevadom() {
  const key = 'tzevadom';
  const ws = new WebSocket('wss://tzevadom.com/api/ws', { headers: hdr('https://tzevadom.com') });
  let isAlive = true;
  ws.on('pong', () => { isAlive = true; });
  const alive = setInterval(() => {
    if (!isAlive) { log('tzevadom no pong'); try { ws.terminate(); } catch (_) {} return; }
    isAlive = false;
    try { ws.ping(); } catch (_) {}
  }, 30000);
  ws.on('open', () => { setOpen(key, true); log('tzevadom connected'); });
  ws.on('message', buf => {
    try { const a = P.tzevadom(JSON.parse(buf.toString())); if (a) out(key, [a]); } catch (_) {}
  });
  let closed = false;
  const again = () => { if (closed) return; closed = true; setOpen(key, false); clearInterval(alive); setTimeout(tzevadom, 5000); };
  ws.on('close', again);
  ws.on('error', e => { fail(key, e); try { ws.terminate(); } catch (_) {} });
}

// ---- attack.co.il: WebSocket (דצמבר 2026). המפה שלהם שולחת "ping" כל 20 שניות; התרעות - הודעה מסוג alerts ----
// הודעת init (התרעות ישנות בחיבור) וזיהוי שיגורים (early_warning, לא של פיקוד העורף) - לא נשלחים
function attack() {
  const key = 'attack';
  const ws = new WebSocket('wss://attack.co.il/ws/alert-map', { headers: hdr('https://attack.co.il') });
  let lastMsg = Date.now();
  const alive = setInterval(() => {
    if (Date.now() - lastMsg > 90 * 1000) { log('attack idle'); try { ws.terminate(); } catch (_) {} return; }
    try { ws.send('ping'); } catch (_) {}
  }, 20000);
  ws.on('open', () => { setOpen(key, true); log('attack connected'); });
  ws.on('message', buf => {
    lastMsg = Date.now();
    try { out(key, P.attack(JSON.parse(buf.toString()))); } catch (_) {}
  });
  let closed = false;
  const again = () => { if (closed) return; closed = true; setOpen(key, false); clearInterval(alive); setTimeout(attack, 5000); };
  ws.on('close', again);
  ws.on('error', e => { fail(key, e); try { ws.terminate(); } catch (_) {} });
}

// ---- redalertil.live: SSE (הודעות הערוץ). רק הודעות רשמיות של פיקוד העורף ----
function redalertil() {
  const key = 'redalertil';
  let closed = false, gotData = false;
  const again = () => { if (closed) return; closed = true; setOpen(key, false); setTimeout(redalertil, gotData ? 5000 : 30000); };
  const req = https.get('https://redalertil.live/events', { headers: { ...hdr('https://redalertil.live'), Accept: 'text/event-stream' } }, res => {
    if (res.statusCode !== 200) { fail(key, new Error('HTTP ' + res.statusCode)); res.resume(); return again(); }
    setOpen(key, true); log('redalertil connected');
    res.setEncoding('utf8');
    let buf = '', idle;
    const touch = () => { clearTimeout(idle); idle = setTimeout(() => { log('redalertil idle'); req.destroy(); }, 90 * 1000); };
    touch();
    res.on('data', d => {
      touch(); gotData = true;
      buf += d;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        let ev = 'message', data = '';
        for (const l of block.split('\n')) {
          if (l.startsWith('event:')) ev = l.slice(6).trim();
          else if (l.startsWith('data:')) data += l.slice(5).trim();
        }
        // initialMessages = הודעות ישנות בחיבור - לא שולחים (רק מסמנים שנראו)
        if (ev !== 'newMessage' && ev !== 'initialMessages') continue;
        const j = json(data); if (!j) continue;
        for (const m of Array.isArray(j) ? j : [j]) {
          if (!m || !fresh(key, String(m.id)) || ev === 'initialMessages') continue;
          const a = P.redalertil(m);
          if (a) send(a.title, a.areas, key, m.date ? m.date * 1000 : Date.now());
        }
      }
    });
    res.on('end', () => { clearTimeout(idle); again(); });
    res.on('error', () => { clearTimeout(idle); again(); });
  });
  req.on('error', e => { fail(key, e); again(); });
}

// ---- rocketalert.live: SSE (דצמבר 2026), לפי הקוד הפתוח שלהם (github.com/ErezNagar/rocket-alert). רק רקטות וכלי טיס ----
function rocketalert() {
  const key = 'rocketalert';
  let closed = false, gotData = false;
  const again = () => { if (closed) return; closed = true; setOpen(key, false); setTimeout(rocketalert, gotData ? 5000 : 30000); };
  const req = https.get('https://agg.rocketalert.live/api/v2/alerts/real-time', { headers: { ...hdr('https://rocketalert.live'), Accept: 'text/event-stream' } }, res => {
    if (res.statusCode !== 200) { fail(key, new Error('HTTP ' + res.statusCode)); res.resume(); return again(); }
    setOpen(key, true); log('rocketalert connected');
    res.setEncoding('utf8');
    let buf = '', idle;
    const touch = () => { clearTimeout(idle); idle = setTimeout(() => { log('rocketalert idle'); req.destroy(); }, 90 * 1000); };
    touch();
    res.on('data', d => {
      touch(); gotData = true;
      buf += d;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i); buf = buf.slice(i + 2);
        const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('');
        if (data) out(key, P.rocketalert(json(data)));
      }
    });
    res.on('end', () => { clearTimeout(idle); again(); });
    res.on('error', () => { clearTimeout(idle); again(); });
  });
  req.on('error', e => { fail(key, e); again(); });
}

// ---- malleralert.com: socket.io (EIO4) על WebSocket (דצמבר 2026). רק התרעות מקדימות וסיומים - לאזעקה שלהם אין סוג איום ----
function maller() {
  const key = 'maller';
  const ws = new WebSocket('wss://malleralert.com/socket.io/?EIO=4&transport=websocket', { headers: hdr('https://malleralert.com') });
  let lastMsg = Date.now();
  const alive = setInterval(() => {
    if (Date.now() - lastMsg > 90 * 1000) { log('maller idle'); try { ws.terminate(); } catch (_) {} }
  }, 20000);
  ws.on('message', buf => {
    lastMsg = Date.now();
    const m = buf.toString();
    if (m[0] === '0') return ws.send('40');                 // פתיחה -> מתחברים
    if (m === '2') return ws.send('3');                     // ping -> pong
    if (m.startsWith('40')) { setOpen(key, true); log('maller connected'); return; }
    if (!m.startsWith('42')) return;
    const j = json(m.slice(2)); if (!Array.isArray(j)) return;
    const a = P.maller(j[0], j[1]); if (!a) return;
    const now = Date.now();
    out(key, [{ ...a, id: a.title + '|' + a.areas.slice().sort().join(',') + '|' + Math.floor(now / 60000), at: now }]);
  });
  let closed = false;
  const again = () => { if (closed) return; closed = true; setOpen(key, false); clearInterval(alive); setTimeout(maller, 5000); };
  ws.on('close', again);
  ws.on('error', e => { fail(key, e); try { ws.terminate(); } catch (_) {} });
}

function start() {
  setInterval(pollAll, 1000);
  tzevadom();
  attack();
  redalertil();
  rocketalert();
  maller();
}

module.exports = { start };
