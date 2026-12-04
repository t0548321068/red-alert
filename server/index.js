// שרת ההתראות: בודק את כל המקורות - פיקוד העורף (חי, היסטוריה, ארכיון), צופר, 4 ערוצי טלגרם ו-8 אתרי התרעות -
// ושולח כל התרעה חדשה מיד לכל הטלפונים דרך Firebase, ופעם ב-10 דקות סימן חיים עם מצב המקורות.
// כשסימן החיים לא מגיע - הטלפון חוזר לבדוק בעצמו (גיבוי).
//
// lib/push.js      שליחה לטלפונים (התרעות, סימן חיים, תקלות) ומניעת כפילויות
// lib/health.js    מצב המקורות, והתראה כשמקור לא עונה
// sources/         פיקוד העורף, צופר, טלגרם, ואתרי התרעות נוספים (sites.js)
// lib/archive.js   התרעות אחרונות (שנה אחורה)
// lib/weather.js   מזג אוויר ושם המקום
// lib/shabbat.js   זמני שבת וחג
// lib/files.js     קבצי נתונים מתעדכנים ומכשירי בטא
// lib/versions.js  הודעה על גרסה חדשה
// lib/devices.js   המכשירים והקריסות (לאתר)
// lib/web.js       האתר
const { log } = require('./lib/util');
const push = require('./lib/push');
const health = require('./lib/health');
const archive = require('./lib/archive');
const relay = require('./lib/relay');
const weather = require('./lib/weather');
const shabbat = require('./lib/shabbat');
const files = require('./lib/files');
const versions = require('./lib/versions');
const web = require('./lib/web');
const devices = require('./lib/devices');

// תקלה לא צפויה - רושמים ביומן וממשיכים (שהבדיקה וההתרעות לא ייעצרו)
process.on('uncaughtException', e => log('uncaught', e && e.stack || e));
process.on('unhandledRejection', e => log('unhandled', e && e.stack || e));
// עצירה (systemctl restart / עדכון עצמי) - שומרים מיד מה שעוד מחכה לשמירה
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { push.saveNow(); devices.saveNow(); process.exit(0); });

// ---- סימן חיים ----
// בחמש הדקות הראשונות אחרי עלייה - המקורות עוד מתחברים
const chain = require('./lib/chain');
const tiles = require('./lib/tiles');   // מפת הרחובות מהשרת
const heartbeat = () => push.heartbeat(health.upList(), files.dataIndex.v, Date.now() - health.STARTED < 5 * 60 * 1000, chain.state());
setInterval(heartbeat, 10 * 60 * 1000);
setTimeout(heartbeat, 20 * 1000);
setTimeout(heartbeat, 5 * 60 * 1000 + 10 * 1000);   // סיום ההתחברות - מיד, בלי לחכות לסימן החיים הבא

// ---- הגנה: עד 60 בקשות בדקה מכל כתובת; מזג אוויר וזמני שבת רק למיקומים בישראל ----
const ipHits = new Map();
function tooMany(ip) {
  const now = Date.now(), h = ipHits.get(ip);
  if (!h || now - h.start > 60 * 1000) { ipHits.set(ip, { start: now, n: 1 }); return false; }
  return ++h.n > 60;
}
setInterval(() => { const now = Date.now(); for (const [ip, h] of ipHits) if (now - h.start > 60 * 1000) ipHits.delete(ip); }, 60 * 1000);
const inIsrael = (lat, lon) => lat > 29.3 && lat < 33.5 && lon > 34.2 && lon < 35.95;

// ---- בקשות מהאפליקציה ----
let lastManualHb = 0;
function route(req, res) {
  const u = new URL(req.url, 'http://x');
  const q = k => u.searchParams.get(k);
  // דרך האתר (Caddy על אותו שרת) - הכתובת האמיתית בכותרת X-Forwarded-For
  const local = /^(::ffff:)?127\.0\.0\.1$|^::1$/.test(req.socket.remoteAddress || '');
  const ip = local ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'local' : req.socket.remoteAddress || '';
  // הממסר בבית (צופר ממסר) - מפתח משלו, בלי מגבלת הקצב
  // בדיקת גיבוי: השרת "לא עונה" לשרת המשני ולממסר
  if (u.pathname === '/relay/ping') relay.touch(req);   // הממסר חי - גם כשבדיקת הגיבוי עונה לו "לא זמין"
  if ((u.pathname === '/alive' && chain.blocks('alive')) || (u.pathname === '/relay/ping' && chain.blocks('ping'))) {
    res.writeHead(503, { 'Content-Type': 'application/json' }); return res.end('{"drill":true}');
  }
  // השרת המשני והממסר בודקים כאן כל דקה שהשרת חי (בלי לשלוח סימן חיים לטלפונים כמו /status)
  if (u.pathname === '/alive') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"ok":true}'); }
  if (u.pathname.startsWith('/relay/')) return relay.handle(req, res, u);
  // מפת הרחובות (אריחים, גופנים) - הרבה בקשות קטנות, בלי מגבלת הקצב
  if (u.pathname.startsWith('/tiles/')) return tiles.serve(req, res, decodeURIComponent(u.pathname.slice(7)));
  if (tooMany(ip)) { res.writeHead(429); return res.end(); }
  // האתר (רק לך, עם קוד כניסה)
  if (web.handle(req, res, u, () => ({ up: health.upList(), started: health.STARTED, now: Date.now(), version: versions.latest, data: files.dataIndex.v, chain: chain.state(), via: health.viaList() }))) return;
  if ((u.pathname === '/weather' || u.pathname === '/shabbat') && !inIsrael(+q('lat'), +q('lon'))) { res.writeHead(400); return res.end(); }
  switch (u.pathname) {
    case '/archive': return archive.serve(req, res, +(q('since') || 0));
    case '/weather': return weather.serve(res, +q('lat'), +q('lon'));
    case '/shabbat': return shabbat.serve(res, +q('lat'), +q('lon'));
    case '/ping': return devices.ping(res, q);
    case '/crash': if (req.method === 'POST') return devices.crash(req, res); break;
    case '/report': if (req.method === 'POST') return devices.report(req, res); break;
    case '/beta': return files.serveBeta(res, String(q('code') || '').trim().toUpperCase());
    // שעון אחיד: השעה של השרת (מסונכרן ל-NTP) - הטלפונים והאתר מציגים לפיה
    case '/time': res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }); return res.end(String(Date.now()));
    // ניהול צופר: בדיקת עדכון לו ולעריכת צופר דרך השרת
    case '/apps': res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify(versions.apps));
    case '/status':
      // כפתור "בדוק את השרתים": מצב המקורות, וסימן חיים דרך Firebase - כך נבדקת כל הדרך עד הטלפון.
      // לכל היותר פעם בדקה (שלא יוכלו להציף את המכשירים מבחוץ)
      if (Date.now() - lastManualHb > 60 * 1000) { lastManualHb = Date.now(); heartbeat(); }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      // relayAt - מתי הממסר בבית שלח סימן אחרון (לעמוד הרשת באפליקציה: הטלפון לא מגיע לממסר בעצמו)
      const rs = relay.status().seen;
      return res.end(JSON.stringify({ up: health.upList(), started: health.STARTED, now: Date.now(), version: versions.latest, shabbat: require('./lib/itim').status(),
        relayAt: Math.max(rs.live || 0, rs.ping || 0) }));
  }
  if (u.pathname === '/data' || u.pathname.startsWith('/data/')) return files.serveData(res, decodeURIComponent(u.pathname.slice(6)));
  res.writeHead(404); res.end();
}
require('http').createServer((req, res) => {
  // בקשה פגומה (כתובת לא תקינה וכד') - עונים 400, לא מפילים את השרת
  try { route(req, res); } catch (e) { log('bad request', e.message); try { res.writeHead(400); res.end(); } catch (_) {} }
}).listen(8080);

// ---- הפעלה ----
require('./sources/oref').start();
require('./sources/tzofar').start();
require('./sources/telegram').start();
require('./sources/sites').start();   // אתרי התרעות נוספים (דצמבר 2026)
require('./sources/orefpush').start();
require('./sources/redalertpush').start();   // הפוש של אפליקציית צבע אדום (RedAlert)   // הפוש של אפליקציית פיקוד העורף (דצמבר 2026)
archive.start();
versions.start();
health.watchDown();
relay.watchRelay();   // התראה לך כשהממסר בבית מפסיק להתחבר / חוזר
health.watchDisk();   // התראה לך כשהדיסק בשרת מתמלא
log('red-alert push server started');
