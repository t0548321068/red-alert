// מצב המקורות: מתי כל מקור ענה לאחרונה (נשלח בסימן החיים), והתראה לך כשמקור לא עונה 10 דקות
const { adminPush } = require('./push');

const STARTED = Date.now();
const okAt = {};
// מאיפה כל מקור מחובר: direct (ישירות מהשרת) / cf (דרך Cloudflare) / relay (דרך הממסר בבית)
const viaOf = {};
const ok = (k, via = 'direct') => { okAt[k] = Date.now(); viaOf[k] = via; };
/** לסימן החיים: מקורות שלא מחוברים ישירות - "oref=cf,history=cf" */
const viaList = () => Object.keys(viaOf).filter(k => viaOf[k] !== 'direct' && Date.now() - okAt[k] < 5 * 60 * 1000).map(k => k + '=' + viaOf[k]).join(',');
// מקורות עם חיבור פתוח קבוע (צופר, tzevadom, redalertil) - מחוברים כל עוד החיבור פתוח
const open = {};
const setOpen = (k, v) => { open[k] = v; };
const setTzofar = v => setOpen('tzofar', v);
function upList() {
  const up = Object.keys(okAt).filter(k => Date.now() - okAt[k] < 5 * 60 * 1000);
  for (const k in open) if (open[k] && !up.includes(k)) up.push(k);
  return up;
}

const ALL_SOURCES = ['oref', 'history', 'archive', 'alertmap', 'wizzo', 'mivzaklive', 'rocketil', 'tzofar', 'tzevadom', 'threats', 'missileeye',
  'tg:PikudHaOref_all', 'tg:tzevaadomm', 'tg:CumtaAlertsChannel', 'tg:Radar_Alerts', 'redalertil', 'attack', 'tg:red_color', 'rocketalert', 'tg:PikudHaOref_1', 'tg:PikudHaOref_2', 'tg:PikudHaOref_3', 'redalertme', 'kore', 'tzofarnow', 'maller', 'orefpush', 'orefmap', 'tg:orefclick', 'redalertpush'];
const SRC_NAMES = { oref: 'פיקוד העורף – חי', history: 'פיקוד העורף – היסטוריה', archive: 'פיקוד העורף – ארכיון',
  alertmap: 'פיקוד העורף – AlertMap', wizzo: 'פיקוד העורף – Wizzo', mivzaklive: 'פיקוד העורף – מבזק לייב', rocketil: 'פיקוד העורף – RocketLive',
  tzofar: 'צופר', tzevadom: 'צופר – צבע אדום מפה', threats: 'צופר – Threats', missileeye: 'MissileEye',
  'tg:PikudHaOref_all': 'טלגרם – פיקוד העורף', 'tg:tzevaadomm': 'טלגרם – צופר', 'tg:CumtaAlertsChannel': 'טלגרם – כומתה', 'tg:Radar_Alerts': 'טלגרם – רדאר',
  redalertil: 'טלגרם – RedAlert Live', attack: 'פיקוד העורף – Attack', 'tg:red_color': 'טלגרם – צבע אדום',
  rocketalert: 'פיקוד העורף – RocketAlert', 'tg:PikudHaOref_1': 'טלגרם – פיקוד העורף דרום', 'tg:PikudHaOref_2': 'טלגרם – פיקוד העורף מרכז', 'tg:PikudHaOref_3': 'טלגרם – פיקוד העורף צפון',
  redalertme: 'צבע אדום (RedAlert)', kore: 'פיקוד העורף – כורה', tzofarnow: 'צופר – התרעות פעילות', maller: 'MallerAlert (מקדימות וסיומים)',
  orefpush: 'פיקוד העורף – פוש האפליקציה', orefmap: 'פיקוד העורף – oref-map', 'tg:orefclick': 'טלגרם – פאץ\'', redalertpush: 'צבע אדום (RedAlert) – פוש' };
const downSince = {}, alerted = {};
function watchDown() {
  setInterval(() => {
    if (Date.now() - STARTED < 5 * 60 * 1000) return;   // אחרי הפעלה מחדש - זמן להתחבר
    const up = new Set(upList());
    for (const k of ALL_SOURCES) {
      if (up.has(k)) {
        if (alerted[k]) { alerted[k] = false; adminPush(`✅ ${SRC_NAMES[k]} חזר לעבוד`); }
        delete downSince[k];
      } else {
        downSince[k] = downSince[k] || Date.now();
        if (!alerted[k] && Date.now() - downSince[k] > 10 * 60 * 1000) { alerted[k] = true; adminPush(`⚠️ ${SRC_NAMES[k]} לא עונה לשרת כבר 10 דקות`); }
      }
    }
  }, 60 * 1000);
}

// ---- הדיסק בשרת: התראה לך ב-80% (ושוב ב-90%), וכשחוזר מתחת ל-75% ----
const fs = require('fs');
const path = require('path');
let diskPct = 0, diskLevel = 0;   // 0 תקין, 1 מעל 80%, 2 מעל 90%
function readDisk() {
  const dir = path.join(__dirname, '..');
  try {
    if (fs.statfsSync) { const s = fs.statfsSync(dir); return Math.round((1 - s.bavail / s.blocks) * 100); }
  } catch (_) { }
  try {
    const out = require('child_process').execFileSync('df', ['-Pk', dir], { encoding: 'utf8' }).trim().split('\n').pop().split(/\s+/);
    return parseInt(out[4], 10);
  } catch (_) { return 0; }
}
function checkDisk() {
  diskPct = readDisk();
  if (!diskPct) return;
  const lvl = diskPct >= 90 ? 2 : diskPct >= 80 ? 1 : diskPct < 75 ? 0 : diskLevel;
  if (lvl > diskLevel) adminPush(lvl === 2 ? `🛑 הדיסק בשרת כמעט מלא (${diskPct}%) – שמירת הרחובות הופסקה` : `⚠️ הדיסק בשרת מתמלא (${diskPct}%)`);
  else if (lvl === 0 && diskLevel > 0) adminPush(`✅ הדיסק בשרת חזר לתקין (${diskPct}%)`);
  diskLevel = lvl;
}
function watchDisk() {
  setTimeout(checkDisk, 2 * 60 * 1000); setInterval(checkDisk, 30 * 60 * 1000);
  setTimeout(checkUpdateFailed, 60 * 1000); setInterval(checkUpdateFailed, 60 * 1000);
}

// ---- עדכון עצמי שנכשל (deploy/selfupdate.sh חזר לגרסה הקודמת) - התראה לך ----
const FAILED_FILE = '/home/ubuntu/update_failed';
const WHY = { tests: 'הבדיקות האוטומטיות נכשלו', syntax: 'שגיאה בקוד', npm: 'התקנת רכיבים נכשלה', 'not running': 'השרת לא עלה', 'no answer': 'השרת לא ענה' };
function checkUpdateFailed() {
  let why;
  try { why = fs.readFileSync(FAILED_FILE, 'utf8').trim(); fs.unlinkSync(FAILED_FILE); } catch (_) { return; }
  adminPush(`⚠️ עדכון השרת לא עלה (${WHY[why] || why}) – השרת ממשיך לעבוד בגרסה הקודמת`);
}
/** מעל 90% - לא שומרים עוד רחובות בדיסק (רק מעבירים), כדי לא לפגוע בהתרעות */
const diskCritical = () => diskLevel >= 2;

module.exports = { STARTED, ok, setTzofar, setOpen, upList, watchDown, viaList, watchDisk, diskCritical, diskPct: () => diskPct };
