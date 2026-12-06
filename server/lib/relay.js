// הממסר בבית: טלפון ישן עם האפליקציה "ממסר צופר" בודק את פיקוד העורף מהאינטרנט הביתי
// (פיקוד העורף חוסם שרתי ענן מנובמבר 2026) ומעביר לכאן את התשובות כמו שהן. השרת מעבד אותן כאילו בדק בעצמו.
// רק מי שיש לו מפתח הממסר (מופיע באתר) יכול לשלוח - שאף אחד לא ישלח התרעות מזויפות לכל הטלפונים.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { log } = require('./util');
const { ok, STARTED } = require('./health');
const { adminPush } = require('./push');

const KEY_FILE = path.join(__dirname, '..', 'relay.key');   // לא נכנס לגיט
let key = '';
try { key = fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch (_) {}
if (!key) {
  // 12 תווים בלי אותיות דומות (0/O, 1/I) - נוח להקליד בטלפון
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  key = [...crypto.randomBytes(12)].map(b => A[b % A.length]).join('').replace(/(.{4})(?=.)/g, '$1-');
  fs.writeFileSync(KEY_FILE, key + '\n', { mode: 0o600 });
}
const norm = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const keyOk = k => { const a = Buffer.from(norm(k)), b = Buffer.from(norm(key)); return a.length === b.length && crypto.timingSafeEqual(a, b); };

const seen = { live: 0, history: 0, archive: 0, ping: 0, fcm: 0, itim: 0 };
let forwarded = 0, firstSeen = 0, lastLogged = false;

function body(req, max, done) {
  const bufs = []; let n = 0;
  req.on('data', d => { n += d.length; if (n > max) req.destroy(); else bufs.push(d); });
  req.on('end', () => done(Buffer.concat(bufs).toString('utf8').replace(/^﻿/, '').replace(/\u0000/g, '').trim()));
}

/** /relay/... - מהאפליקציה "ממסר צופר" */
function handle(req, res, u) {
  const kind = u.pathname.slice(7);
  if (!(kind in seen) || req.method !== 'POST') { res.writeHead(404); return res.end(); }
  if (!keyOk(req.headers['x-relay-key'])) { res.writeHead(401); return res.end(); }
  body(req, 3 * 1024 * 1024, t => {
    const now = Date.now();
    if (kind !== 'fcm' && (!lastLogged || now - Math.max(seen.live, seen.ping) > 10 * 60 * 1000)) { log('relay: הממסר בבית מחובר'); firstSeen = now; lastLogged = true; }
    seen[kind] = now;
    // השרת המשני (Cloudflare) והממסר שומרים אצלם את מפתח Firebase - כדי לשלוח לטלפונים כשהשרת הזה לא עונה
    if (kind === 'fcm') {
      let sa = '';
      try { sa = fs.readFileSync(path.join(__dirname, '..', 'service-account.json'), 'utf8'); } catch (_) {}
      res.writeHead(sa ? 200 : 404, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(sa);
    }
    // זמני שבת מעתים לבינה, שהממסר טען מהבית (השרת ו-Cloudflare חסומים שם)
    if (kind === 'itim') {
      let r = { ok: false };
      try { r = require('./itim').relayResult(JSON.parse(t)); } catch (_) { }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(r));
    }
    let sent = 0;
    const oref = require('../sources/oref');
    try {
      if (kind === 'live') {
        if (!t) ok('oref', 'relay');
        else { JSON.parse(t); ok('oref', 'relay'); if (oref.liveText(t)) sent = 1; }
      } else if (kind === 'history' || kind === 'archive') sent = oref.historyText(kind, t, 'relay') || 0;
    } catch (_) { /* תשובה לא תקינה */ }
    forwarded += sent;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    // feed: השרת לא מגיע לפיקוד העורף (ישירות ולא דרך Cloudflare) - הממסר מעביר אליו את פיקוד העורף
    // itim: כתובות זמני השבת לטעינה מהבית (רק כשהשרת ו-Cloudflare חסומים שם)
    const itim = require('./itim').relayPaths();
    res.end(JSON.stringify({ ok: true, sent, now, feed: oref.needRelay(), ...(itim ? { itim } : {}) }));
  });
}

/** הממסר פנה לבדוק את השרת (גם בזמן בדיקת גיבוי, כשהשרת עונה לו "לא זמין") */
let pingAt = 0;
const touch = req => { if (keyOk(req.headers['x-relay-key'])) pingAt = Date.now(); };

// הממסר מודיע לבד כשהשרתים לא עונים - אבל כשהטלפון בבית כבוי או בלי אינטרנט, הוא לא יכול להודיע כלום.
// לכן השרת עוקב: הממסר פונה כל דקה. 10 דקות בלי שמיעה ממנו - התראה לך, וכשהוא חוזר - עוד התראה
let relayDown = false;
function watchRelay() {
  setInterval(() => {
    const last = Math.max(pingAt, seen.ping, seen.live);
    if (!last || Date.now() - STARTED < 5 * 60 * 1000) return;   // לא היה מחובר מאז שהשרת עלה / רק עלה
    const gone = Date.now() - last;
    if (!relayDown && gone > 10 * 60 * 1000) {
      relayDown = true;
      adminPush('⚠️ הממסר בבית לא מחובר כבר 10 דקות – הטלפון כבוי, בלי אינטרנט או שהאפליקציה נעצרה');
    } else if (relayDown && gone < 2 * 60 * 1000) {
      relayDown = false;
      adminPush('✅ הממסר בבית חזר להתחבר');
    }
  }, 60 * 1000);
}

/** לאתר: המפתח ומצב הממסר */
function status() { return { key, seen, forwarded, since: firstSeen, now: Date.now() }; }

module.exports = { handle, status, key: () => key, touch, watchRelay };
