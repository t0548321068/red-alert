// הפוש של אפליקציית "צבע אדום" (RedAlert, redalert.me, דצמבר 2026) - לפי הקוד הפתוח של האפליקציה (eladnava/redalert-android).
// האפליקציה מקבלת התרעות דרך Pushy (api.pushy.me). השרת נרשם כמו טלפון, נרשם לנושא "all" (כל הארץ) ומאזין ב-MQTT.
// בהודעה אין שעה - לכן חיבור "נקי" (clean) בכל פעם, כדי שלא יגיעו הודעות ישנות מזמן ניתוק.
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

const KEY = 'redalertpush';
const API = 'https://api.pushy.me';
const APP = 'com.red.alert';
const CRED_FILE = path.join(os.homedir(), 'redalert_push.json');
const TOPICS = ['all'];
const ROTATE_MS = 5 * 60 * 1000;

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
const writeJson = (f, o) => { try { fs.writeFileSync(f + '.tmp', JSON.stringify(o), { mode: 0o600 }); fs.renameSync(f + '.tmp', f); } catch (e) { log('redalertpush save', e.message); } };
const device = androidId => ({ app: APP, platform: 'android', sdk: 10127, androidId });

async function credentials() {
  const c = readJson(CRED_FILE);
  if (c && c.token && c.auth) {
    try { const r = await post('/devices/auth', { ...device(c.androidId), token: c.token, auth: c.auth }); if (r.success) return c; }
    catch (e) { if (e.status === 403) return c; log('redalertpush: רישום ישן לא תקין', e.message); }
  }
  const androidId = crypto.randomBytes(8).toString('hex');
  const r = await post('/register', device(androidId));
  if (!r.token || !r.auth) throw new Error('register: no token');
  const n = { token: r.token, auth: r.auth, androidId };
  writeJson(CRED_FILE, n); log('redalertpush: נרשם מחדש');
  return n;
}

function connect() {
  const old = client;
  const c = mqtt.connect('mqtts://mqtt-' + Math.floor(Date.now() / 1000) + '.pushy.io:443',
    { clientId: cred.token, username: cred.token, password: cred.auth, clean: true, keepalive: 300, protocolVersion: 4, reconnectPeriod: 5000 });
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
    const a = P.redalertPush(m && m.data && typeof m.data === 'object' ? m.data : m);
    if (!a || seen.has(a.id + '|' + a.title)) return;
    seen.add(a.id + '|' + a.title); if (seen.size > 300) seen.delete(seen.values().next().value);
    send(a.title, a.areas, KEY, Date.now());
  });
  c.on('close', () => { if (client === c) setOpen(KEY, false); });
  c.on('error', e => { if (client === c) { fail(KEY, e); if (old) old.end(true); } });
}

async function start() {
  try {
    cred = await credentials();
    await post('/devices/subscribe', { token: cred.token, auth: cred.auth, topics: TOPICS });
    connect();
    log('redalertpush started');
  } catch (e) {
    fail(KEY, e); setOpen(KEY, false);
    log('redalertpush: לא התחבר, ננסה שוב בעוד 5 דקות -', e.message);
    setTimeout(start, 5 * 60 * 1000);
  }
}

module.exports = { start };
