// הפוש של אפליקציית פיקוד העורף (דצמבר 2026): אותו ערוץ שממנו האפליקציה הרשמית מקבלת התרעות.
// השרת נרשם בשירות הפוש שלהם (Pushy, pushy.ioref.app) כמו טלפון, נרשם לנושאים (כל היישובים), ומאזין ב-MQTT.
// ההתרעות נדחפות אלינו ברגע שהן יוצאות - כל סוגי האיום, מקדימות וסיומים. לפי github.com/YogevKr/red-alerts-notifier.
// פרטי הרישום נשמרים בבית של השרת (oref_push.json) ומשמשים שוב בכל הפעלה. רשימת היישובים (מזהה -> שם) - מפיקוד העורף
// דרך אותה דרך של הקובץ החי (ישירות / Cloudflare), עם עותק שמור (oref_cities.json) למקרה שלא עונה.
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const mqtt = require('mqtt');
const { log, fail } = require('../lib/util');
const { send } = require('../lib/push');
const { setOpen } = require('../lib/health');
const P = require('../lib/parse');

const KEY = 'orefpush';
const API = 'https://pushy.ioref.app';
const APP_ID = '66c20ac875260a035a3af7b2';
const CITIES_URL = 'https://www.oref.org.il/districts/cities_heb.json';
const CRED_FILE = path.join(os.homedir(), 'oref_push.json');
const CITIES_FILE = path.join(os.homedir(), 'oref_cities.json');
const BASE_TOPIC = 'com.alert.meserhadash';
const ROTATE_MS = 5 * 60 * 1000;   // כמו האפליקציה: מתחברים מחדש לשרת MQTT אחר כל 5 דקות

let cityMap = new Map(), cityList = [];
let cred = null, client = null, rotateTimer = null;
const seen = new Set();

function post(p, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = https.request(API + p, { method: 'POST', timeout: 15000, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, res => {
      const bufs = [];
      res.on('data', d => bufs.push(d));
      res.on('end', () => {
        const t = Buffer.concat(bufs).toString('utf8').trim();
        let j = {}; try { j = t ? JSON.parse(t) : {}; } catch (_) {}
        res.statusCode === 200 ? resolve(j) : reject(Object.assign(new Error('HTTP ' + res.statusCode + ' ' + t.slice(0, 120)), { status: res.statusCode }));
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(data);
  });
}
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; } };
const writeJson = (f, o) => { try { fs.writeFileSync(f + '.tmp', JSON.stringify(o), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); } catch (e) { log('orefpush save', e.message); } };
const device = androidId => ({ app: null, appId: APP_ID, platform: 'android', sdk: 10117, androidId });

// ---- רשימת היישובים ----
async function loadCities() {
  try {
    const t = await require('./oref').orefGet('cities', CITIES_URL + '?t=' + Date.now());
    const list = JSON.parse(t);
    if (!Array.isArray(list) || list.length < 500) throw new Error('short list');
    cityList = list; writeJson(CITIES_FILE, list);
  } catch (e) {
    log('orefpush: רשימת יישובים לא נטענה', e.message);
    if (!cityList.length) cityList = readJson(CITIES_FILE) || [];
  }
  cityMap = P.orefCityMap(cityList);
}

// ---- רישום ----
async function credentials() {
  const c = readJson(CRED_FILE);
  if (c && c.token && c.auth) {
    try { const r = await post('/devices/auth', { ...device(c.androidId), token: c.token, auth: c.auth }); if (r.success) return c; }
    catch (e) { if (e.status === 403) return c; log('orefpush: רישום ישן לא תקין', e.message); }
  }
  const androidId = crypto.randomBytes(8).toString('hex') + '-Google-Android-SDK-built-for-x86_64';
  const r = await post('/register', device(androidId));
  if (!r.token || !r.auth) throw new Error('register: no token');
  const n = { token: r.token, auth: r.auth, androidId };
  writeJson(CRED_FILE, n); log('orefpush: נרשם מחדש');
  return n;
}
async function subscribe() {
  const topics = new Set([BASE_TOPIC]);
  for (const c of cityList) {
    const id = String(c.id || '').trim(), area = String(c.areaid || '').trim();
    if (id) { topics.add(id); topics.add('500' + id); }
    if (area) topics.add(area);
  }
  await post('/devices/subscribe', { token: cred.token, auth: cred.auth, topics: [...topics] });
  log('orefpush: נרשם ל-' + topics.size + ' נושאים');
}

// ---- MQTT ----
function connect() {
  const old = client;
  const url = 'mqtts://mqtt-' + Math.floor(Date.now() / 1000) + '.ioref.io:443';
  const c = mqtt.connect(url, { clientId: cred.token, username: cred.token, password: cred.auth, clean: false, keepalive: 300, protocolVersion: 4, reconnectPeriod: 5000 });
  client = c;
  c.on('connect', () => {
    if (client !== c) return;
    if (old) old.end(true);
    c.subscribe(cred.token, { qos: 1 }, err => {
      if (err) { fail(KEY, err); return; }
      setOpen(KEY, true);
      clearTimeout(rotateTimer); rotateTimer = setTimeout(connect, ROTATE_MS);
    });
  });
  c.on('message', (topic, buf) => {
    if (client !== c) return;
    let m; try { m = JSON.parse(buf.toString('utf8')); } catch (_) { return; }
    const a = P.orefPush(m, cityMap);
    if (!a || seen.has(a.id)) return;
    seen.add(a.id); if (seen.size > 300) seen.delete(seen.values().next().value);
    send(a.title, a.areas, KEY, a.at);
  });
  c.on('close', () => { if (client === c) setOpen(KEY, false); });
  c.on('error', e => { if (client === c) { fail(KEY, e); if (old) old.end(true); } });
}

async function start() {
  try {
    await loadCities();
    cred = await credentials();
    await subscribe();
    connect();
    log('orefpush started,', cityMap.size, 'יישובים');
    // פעם ביום: רשימת יישובים ונושאים מעודכנים
    setInterval(async () => { try { await loadCities(); await subscribe(); } catch (e) { fail(KEY, e); } }, 24 * 3600 * 1000);
  } catch (e) {
    fail(KEY, e); setOpen(KEY, false);
    log('orefpush: לא התחבר, ננסה שוב בעוד 5 דקות -', e.message);
    setTimeout(start, 5 * 60 * 1000);
  }
}

module.exports = { start };
