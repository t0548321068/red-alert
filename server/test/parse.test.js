// בדיקות אוטומטיות לשרת: רצות לפני כל עדכון עצמי (deploy/selfupdate.sh) - אם משהו נשבר, השרת נשאר בגרסה הקודמת.
// הרצה ידנית: node --test test/
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../lib/parse');
const { ilTime } = require('../lib/util');

// ---- טלגרם ----
test('טלגרם: פיקוד העורף', () => {
  assert.deepEqual(P.telegram('🚨 ירי רקטות וטילים (6/11/2026) 14:02\nאזור עוטף עזה\nשדרות, איבים, ניר עם (15 שניות)\nהיכנסו למרחב המוגן ושהו בו 10 דקות'),
    { title: 'ירי רקטות וטילים', areas: ['שדרות', 'איבים', 'ניר עם'] });
});
test('טלגרם: צופר', () => {
  assert.deepEqual(P.telegram('צבע אדום\n05:23: • עוטף עזה: כיסופים (15 שניות)'), { title: 'ירי רקטות וטילים', areas: ['כיסופים'] });
});
test('טלגרם: כומתה ורדאר', () => {
  assert.deepEqual(P.telegram('🔴 צבע אדום\n• עוטף עזה 231 - נירים, עין השלושה'), { title: 'ירי רקטות וטילים', areas: ['נירים', 'עין השלושה'] });
  // חתימת הערוץ בסוף ההודעה - לא יישוב
  assert.deepEqual(P.telegram('עדכון פיקוד העורף\nהאירוע הסתיים\nשדרות, איבים\nצופר - צבע אדום'), { title: 'האירוע הסתיים', areas: ['שדרות', 'איבים'] });
  assert.deepEqual(P.telegram('רדאר 📡\nירי רקטות\n• קו העימות\nשלומי, מטולה'), { title: 'ירי רקטות וטילים', areas: ['שלומי', 'מטולה'] });
});
test('טלגרם: סיום, מקדימה, כלי טיס', () => {
  assert.deepEqual(P.telegram('האירוע הסתיים בכפר יובל, דפנה'), { title: P.END, areas: ['כפר יובל', 'דפנה'] });
  assert.equal(P.telegram('בדקות הקרובות צפויות להתקבל התרעות באזורך\nשדרות, איבים').title, P.PRE);
  assert.equal(P.telegram('חדירת כלי טיס עוין\nקריית שמונה').title, 'חדירת כלי טיס עוין');
});
test('טלגרם: בלי יישובים - לא התרעה', () => {
  assert.equal(P.telegram(''), null);
  assert.equal(P.telegram('צבע אדום'), null);
});
test('טלגרם: HTML מהערוץ', () => {
  assert.equal(P.decodeHtml('צבע אדום<br/>שדרות &amp; איבים &#34;'), 'צבע אדום\nשדרות & איבים "');
});

// ---- צופר ----
const tz = (type, data) => ({ type, data });
test('צופר: ירי, תרגיל, הודעות מערכת', () => {
  assert.deepEqual(P.tzofar(tz('ALERT', { threat: 0, cities: ['שדרות', 'איבים'] }), {}), { title: 'ירי רקטות וטילים', areas: ['שדרות', 'איבים'] });
  assert.deepEqual(P.tzofar(tz('ALERT', { threat: 5, cities: ['מטולה'] }), {}).title, 'חדירת כלי טיס עוין');
  assert.equal(P.tzofar(tz('ALERT', { threat: 0, isDrill: true, cities: ['שדרות'] }), {}), null);
  const ids = { 1: 'שדרות, איבים', 2: 'נירים' };
  assert.deepEqual(P.tzofar(tz('SYSTEM_MESSAGE', { instructionType: 0, citiesIds: [1, 2, 99] }), ids), { title: P.PRE, areas: ['שדרות, איבים', 'נירים'] });
  assert.deepEqual(P.tzofar(tz('SYSTEM_MESSAGE', { instructionType: 1, citiesIds: [2] }), ids), { title: P.END, areas: ['נירים'] });
  assert.equal(P.tzofar(tz('SYSTEM_MESSAGE', { instructionType: 7, citiesIds: [2] }), ids), null);
  assert.equal(P.tzofar(tz('SYSTEM_MESSAGE', { instructionType: 0, citiesIds: [99] }), ids), null);
  assert.equal(P.tzofar({ type: 'ALERT' }, {}), null);
});

// ---- פיקוד העורף ----
test('פיקוד העורף: הקובץ החי', () => {
  assert.deepEqual(P.orefLive(JSON.stringify({ id: 133456789, title: 'ירי רקטות וטילים', data: ['שדרות, איבים', 'נירים'] })),
    { id: '133456789', title: 'ירי רקטות וטילים', areas: ['שדרות, איבים', 'נירים'] });
  assert.equal(P.orefLive(''), null);
  assert.equal(P.orefLive('<html>'), null);
  assert.equal(P.orefLive(JSON.stringify({ title: 'ירי' })), null);
});
test('פיקוד העורף: שעון ישראל', () => {
  assert.equal(ilTime('2026-11-06 14:02:10'), Date.UTC(2026, 10, 6, 12, 2, 10));   // חורף: UTC+2
  assert.equal(ilTime('2026-07-01T14:00:00'), Date.UTC(2026, 6, 1, 11, 0, 0));      // קיץ: UTC+3
  assert.equal(ilTime('לא תאריך'), 0);
});
test('פיקוד העורף: היסטוריה - קיבוץ, וחלון של 90 שניות', () => {
  const rows = [
    { alertDate: '2026-11-06 14:02:10', title: 'ירי רקטות וטילים', data: 'שדרות, איבים' },
    { alertDate: '2026-11-06 14:02:10', title: 'ירי רקטות וטילים', data: 'נירים' },
    { alertDate: '2026-11-06T14:02:40', category_desc: 'חדירת כלי טיס עוין', data: 'כיסופים' },
    { alertDate: '2026-11-06 13:00:00', title: 'ירי רקטות וטילים', data: 'ישן' },
  ];
  const g = P.historyGroups(rows, ilTime('2026-11-06 14:03:00'));
  assert.equal(g.length, 2);
  assert.deepEqual(g[0], { title: 'ירי רקטות וטילים', at: ilTime('2026-11-06 14:02:10'), areas: ['שדרות, איבים', 'נירים'] });
  assert.equal(g[1].title, 'חדירת כלי טיס עוין');
});
test('פיקוד העורף: הארכיון החדש', () => {
  const t = JSON.stringify({ alarmsGroupedByDate: [{ value: [{ date: '06.11.2026', time: '14:02:10', data: 'נירים', category_Desc: 'ירי רקטות וטילים' }] }] });
  const rows = P.archiveRows(t);
  assert.equal(rows[0].alertDate, '2026-11-06T14:02:10');
  assert.equal(P.historyGroups(rows, ilTime('2026-11-06 14:03:00'))[0].title, 'ירי רקטות וטילים');
  assert.equal(P.archiveRows('<html>'), null);
});

// ---- כפילויות ----
test('כפילויות: אותה התרעה מכמה מקורות נשלחת פעם אחת', () => {
  const s = new Map(), e = new Map(), t0 = 1_762_437_600_000;
  assert.deepEqual(P.fresh(s, e, 'ירי רקטות וטילים', ['נירים', ' נירים ', ''], '133', t0), ['נירים']);
  assert.deepEqual(P.fresh(s, e, 'ירי רקטות וטילים', ['נירים'], '', t0 + 2000), []);       // צופר / טלגרם
  assert.deepEqual(P.fresh(s, e, 'ירי רקטות וטילים', ['נירים'], '133', t0 + 3000), []);    // שוב פיקוד העורף
  assert.deepEqual(P.fresh(s, e, 'ירי רקטות וטילים', ['נירים', 'כיסופים'], '', t0 + 4000), ['כיסופים']);
});
test('כפילויות: מטח חדש', () => {
  const s = new Map(), e = new Map(), t0 = 1_762_437_600_000;
  P.fresh(s, e, 'ירי רקטות וטילים', ['נירים'], '133', t0);
  assert.deepEqual(P.fresh(s, e, 'ירי רקטות וטילים', ['נירים'], '134', t0 + 40000), ['נירים']);   // מזהה חדש
  P.fresh(s, e, 'ירי רקטות וטילים', ['כיסופים'], '', t0);
  assert.deepEqual(P.fresh(s, e, 'ירי רקטות וטילים', ['כיסופים'], '', t0 + 121000), ['כיסופים']); // אחרי 2 דקות
  // צופר היה ראשון (בלי מזהה), אחריו פיקוד העורף - אותו אירוע; המזהה הבא - מטח חדש
  const s2 = new Map(), e2 = new Map();
  P.fresh(s2, e2, 'ירי רקטות וטילים', ['נירים'], '', t0);
  assert.deepEqual(P.fresh(s2, e2, 'ירי רקטות וטילים', ['נירים'], '200', t0 + 5000), []);
  assert.deepEqual(P.fresh(s2, e2, 'ירי רקטות וטילים', ['נירים'], '201', t0 + 50000), ['נירים']);
});
test('כפילויות: כותרת אחרת - לא כפילות', () => {
  const s = new Map(), e = new Map(), t0 = 1_762_437_600_000;
  P.fresh(s, e, 'ירי רקטות וטילים', ['נירים'], '', t0);
  assert.deepEqual(P.fresh(s, e, P.END, ['נירים'], '', t0 + 1000), ['נירים']);
});

// ---- חלוקה להודעות ----
test('כל הארץ: מתחלק להודעות קטנות, בלי לאבד יישוב', () => {
  const many = Array.from({ length: 1400 }, (_, i) => 'יישוב לבדיקה מספר ' + i);
  const parts = P.chunks(many);
  assert.ok(parts.length > 1);
  assert.deepEqual(parts.flat(), many);
  for (const p of parts) assert.ok(Buffer.byteLength(JSON.stringify(p)) <= 3000);
  assert.deepEqual(P.chunks(['נירים']), [['נירים']]);
});

// ---- אתרי התרעות נוספים (דצמבר 2026) ----
test('אתרים: פורמט פיקוד העורף (MissileEye, AlertMap, Wizzo)', () => {
  assert.deepEqual(P.orefAny('{"id":"1","title":"ירי רקטות וטילים","data":["שדרות"]}'), [{ id: '1', title: 'ירי רקטות וטילים', areas: ['שדרות'] }]);
  assert.deepEqual(P.orefAny('[{"id":"2","title":"האירוע הסתיים","data":["איבים"]}]'), [{ id: '2', title: 'האירוע הסתיים', areas: ['איבים'] }]);
  assert.deepEqual(P.orefAny('[]'), []);
  assert.deepEqual(P.orefAny('null'), []);
  assert.equal(P.orefAny('<html>'), null);
});
test('אתרים: צבע אדום מפה (tzevadom)', () => {
  assert.deepEqual(P.tzevadom({ id: 'a', type: 0, cities: ['שדרות'] }), { id: 'a', title: 'ירי רקטות וטילים', areas: ['שדרות'] });
  assert.equal(P.tzevadom({ id: 'b', type: 11, cities: ['תקוע'], description: 'האירוע הסתיים' }).title, 'האירוע הסתיים');
  assert.equal(P.tzevadom({ id: 'c', type: 11, cities: ['תקוע'], description: '' }), null);
  assert.equal(P.tzevadom({ id: 'd', type: 0, cities: [] }), null);
});
test('אתרים: RocketLive, מבזק לייב, Threats', () => {
  const now = 1796126400000;
  const pj = JSON.stringify({ oref_city: 'שדרות', oref_title: 'ירי רקטות וטילים' });
  assert.deepEqual(P.rocketil({ alerts: [{ timestamp: now - 5000, payload_json: pj }, { timestamp: now - 200000, payload_json: pj }] }, now).map(a => a.areas), [['שדרות']]);
  assert.deepEqual(P.mivzak({ success: true, has_alert: true, alert: { banner_key: 'k', title: 'ירי רקטות וטילים', cities: ['שדרות'], started_at_ms: 1 } }, now),
    { id: 'k|1', title: 'ירי רקטות וטילים', areas: ['שדרות'] });
  assert.equal(P.mivzak({ success: true, has_alert: false, alert: null }, now), null);
  const t = P.threats([{ alertDate: '2026-12-01 14:00:00', title: 'ירי רקטות וטילים', data: 'שדרות, איבים' }], ilTime('2026-12-01 14:00:30'));
  assert.deepEqual(t.map(a => a.areas), [['שדרות', 'איבים']]);
  assert.equal(P.threats('x'), null);
});
test('אתרים: RedAlert Live - רק הודעות רשמיות', () => {
  assert.deepEqual(P.redalertil({ msgType: 'official', text: '🔓 **חדירת מחבלים 17:23**\n\n**אזור יהודה**\nתקוע\n\n**היכנסו מייד למרחב המוגן**' }),
    { title: 'חדירת מחבלים', areas: ['תקוע'] });
  assert.deepEqual(P.redalertil({ msgType: 'official', text: '✅ **עדכון 17:35**\n\n**הוסר החשש לחדירת מחבלים**\nנשלל חשש.\n\n**אזור יהודה**\nתקוע' }),
    { title: P.END, areas: ['תקוע'] });
  assert.equal(P.redalertil({ msgType: 'unofficial', text: 'צבע אדום\nשדרות' }), null);
});

// ---- טלגרם @red_color (דצמבר 2026) ----
const RC = (head, quotes, instr) => `<b>${head}</b><br/><br/>` + quotes.map(([r, c]) => `<b>• ${r}</b>.<br/><blockquote expandable>${c}</blockquote><br/>`).join('') +
  `<br/>${instr}<br/><br/>30/11/2026 17:24:45<br/><b>ערוץ התרעות צבע אדום:</b> <a href="https://t.me/red_color">@red_color</a>`;
test('red_color: התרעה, מחבלים, סיום', () => {
  assert.deepEqual(P.redColor(RC('התרעה מפיקוד העורף', [['קו העימות', 'אבן מנחם, שתולה']], 'ירי רקטות וטילים - היכנסו למרחב המוגן')),
    { title: 'ירי רקטות וטילים', areas: ['אבן מנחם', 'שתולה'] });
  assert.deepEqual(P.redColor(RC('התרעה מפיקוד העורף', [['יהודה', 'תקוע, תקוע ד&#39; וה&#39;']], 'חדירת מחבלים - היכנסו מייד למרחב המוגן')),
    { title: 'חדירת מחבלים', areas: ['תקוע', "תקוע ד' וה'"] });
  assert.equal(P.redColor(RC('התרעה מפיקוד העורף', [['יהודה', 'תקוע']], 'הוסר החשש לחדירת מחבלים')).title, P.END);
  assert.equal(P.redColor(RC('התרעה מפיקוד העורף (התראה מקדימה)', [['אילת', 'אילת']], 'רעידת אדמה - הנחיות חזרה למבנים')).title, P.END);
  assert.equal(P.redColor('<b>סיום אירוע - הודעה מפיקוד העורף</b><br/><br/><b>• עוטף עזה</b>.<br/><br/>האירוע הסתיים'), null);
});

// ---- attack.co.il (דצמבר 2026) ----
test('attack: קיבוץ לפי סוג וזמן, בלי ישנות ובלי init', () => {
  const now = Date.parse('2026-12-03T20:00:00Z'), at = '2026-12-03T19:59:50Z';
  assert.deepEqual(P.attack({ type: 'alerts', data: [{ location: 'שדרות', title: 'ירי רקטות וטילים', alertDate: at },
    { location: 'איבים', title: 'ירי רקטות וטילים', alertDate: at }, { location: 'x', title: 'זיהוי שיגורים', alertDate: at, state: 'gray' }] }, now),
    [{ id: 'ירי רקטות וטילים|' + Date.parse(at), title: 'ירי רקטות וטילים', at: Date.parse(at), areas: ['שדרות', 'איבים'] }]);
  assert.deepEqual(P.attack({ type: 'alerts', data: [{ location: 'שדרות', title: 'ירי רקטות וטילים', alertDate: '2026-12-03T19:50:00Z' }] }, now), []);
  assert.deepEqual(P.attack({ type: 'init', data: [{ location: 'שדרות', title: 'ירי רקטות וטילים', alertDate: at }] }, now), []);
});

// ---- rocketalert.live (דצמבר 2026) ----
test('rocketalert: רקטות וכלי טיס, בלי KEEP_ALIVE', () => {
  assert.deepEqual(P.rocketalert({ alerts: [{ name: 'שדרות', alertTypeId: 1, timeStamp: 't1' }, { name: 'איבים', alertTypeId: 1, timeStamp: 't1' },
    { name: 'מטולה', alertTypeId: 2, timeStamp: 't1' }, { name: 'KEEP_ALIVE', alertTypeId: 1 }, { name: 'x', alertTypeId: 9 }] }),
    [{ id: 'ירי רקטות וטילים|t1', title: 'ירי רקטות וטילים', areas: ['שדרות', 'איבים'] }, { id: 'חדירת כלי טיס עוין|t1', title: 'חדירת כלי טיס עוין', areas: ['מטולה'] }]);
  assert.deepEqual(P.rocketalert(null), []);
});

// ---- שם המקום: תת-שכונה לפי הנקודה הקרובה (דצמבר 2026) ----
test('שם המקום: תת-השכונה הקרובה, רק מאותה שכונה', () => {
  const { nearestHood } = require('../lib/weather');
  const nodes = [{ name: 'פסגת זאב מערב', lat: 31.8205522, lon: 35.2434295 }, { name: 'פסגת זאב מזרח', lat: 31.8202240, lon: 35.2519697 },
    { name: 'נווה יעקב', lat: 31.8400, lon: 35.2450 }];
  assert.equal(nearestHood(31.8190, 35.2500, 'פסגת זאב', nodes), 'פסגת זאב מזרח');
  assert.equal(nearestHood(31.8190, 35.2450, 'פסגת זאב', nodes), 'פסגת זאב מערב');
  assert.equal(nearestHood(31.8190, 35.2450, 'פסגת זאב', []), null);
});

// ---- redalert.me (דצמבר 2026) ----
test('redalert.me: סוגים, קיבוץ, בלי תרגילים וישנות', () => {
  const now = Date.parse('2026-12-04T10:00:00Z'), d = now / 1000 - 10;
  assert.deepEqual(P.redalertme([{ id: 1, date: d, area: 'שדרות', threat: 'missiles' }, { id: 2, date: d, area: 'איבים', threat: 'missiles' },
    { id: 3, date: d, area: 'מטולה', threat: 'hostileAircraftIntrusion' }, { id: 4, date: d, area: 'x', threat: 'missilesDrill' },
    { id: 5, date: d - 600, area: 'ישן', threat: 'missiles' }], now),
    [{ id: 'missiles|' + d, title: 'ירי רקטות וטילים', at: d * 1000, areas: ['שדרות', 'איבים'] },
     { id: 'hostileAircraftIntrusion|' + d, title: 'חדירת כלי טיס עוין', at: d * 1000, areas: ['מטולה'] }]);
  assert.equal(P.redalertme([{ date: d, area: 'שדרות', threat: 'earlyWarning' }], now)[0].title, P.PRE);
  assert.equal(P.redalertme([{ date: d, area: 'שדרות', threat: 'leaveShelter' }], now)[0].title, P.END);
  assert.deepEqual(P.redalertme(null, now), []);
});

// ---- צופר, ההתרעות הפעילות (דצמבר 2026) ----
test('צופר notifications: התרעה, בלי תרגיל וישנה', () => {
  const now = Date.parse('2026-12-04T10:00:00Z'), t = now / 1000 - 5;
  assert.deepEqual(P.tzofarNow([{ notificationId: 'a1', time: t, threat: 0, isDrill: false, cities: ['שדרות'] },
    { notificationId: 'a2', time: t, threat: 0, isDrill: true, cities: ['איבים'] },
    { notificationId: 'a3', time: t - 600, threat: 5, isDrill: false, cities: ['מטולה'] }], now),
    [{ id: 'a1', title: 'ירי רקטות וטילים', areas: ['שדרות'] }]);
  assert.deepEqual(P.tzofarNow([], now), []);
  assert.equal(P.tzofarNow(undefined, now), null);
});

test('malleralert: רק מקדימה וסיום', () => {
  assert.equal(P.maller('alert', { type: 'alarm', cities: [{ name: 'שדרות' }] }), null);
  assert.deepEqual(P.maller('alert', { type: 'warning', cities: [{ name: 'ירושלים - צפון', coords: [31.8, 35.2] }] }), { title: P.PRE, areas: ['ירושלים - צפון'] });
  assert.deepEqual(P.maller('release', { cities: ['שדרות', { name: 'איבים' }] }), { title: P.END, areas: ['שדרות', 'איבים'] });
  assert.equal(P.maller('release', { cities: [] }), null);
});

test('טלגרם פאץ\': סיום אירוע, בלי שורת התאריך', () => {
  const t = 'הודעה מפיקוד העורף\n🟢 סיום אירוע - חדירת מחבלים\n\n• אזור יהודה\n\nתקוע ד\' וה\'\n\n(30/11/2026 - 17:44:18)\n\nפאץ’ - התראות צבע אדום';
  assert.deepEqual(P.telegram(t), { title: P.END, areas: ["תקוע ד' וה'"] });
});

test('פוש פיקוד העורף: מקדימה, אזעקה, סיום, ישנה', () => {
  const map = P.orefCityMap([{ id: '1405', label: 'תל אביב - יפו' }, { id: '1234', label: 'באר שבע | x' }]);
  const now = Date.parse('2026-03-24T12:49:10+02:00');
  assert.deepEqual(P.orefPush({ title: 'בדקות הקרובות צפויות להתקבל התרעות באזורך', citiesIds: '5001405', id: '19442819', time: '2026-03-24T12:48:42+0200' }, map, now),
    { id: '19442819', title: P.PRE, areas: ['תל אביב - יפו'], at: Date.parse('2026-03-24T12:48:42+02:00') });
  assert.deepEqual(P.orefPush({ title: 'ירי רקטות וטילים', citiesIds: '5001405,5001234', id: '19443001', time: '2026-03-24T12:49:07+0200' }, map, now).areas, ['תל אביב - יפו', 'באר שבע']);
  assert.equal(P.orefPush({ title: 'האירוע הסתיים', citiesIds: '5001405', id: '3', time: '2026-03-24T12:49:00+0200' }, map, now).title, P.END);
  assert.equal(P.orefPush({ title: 'ירי רקטות וטילים', citiesIds: '5001405', id: '4', time: '2026-03-24T12:40:00+0200' }, map, now), null);
  assert.equal(P.orefPush({ title: 'ירי רקטות וטילים', citiesIds: '999', id: '5' }, map, now), null);
});

test('oref-map: תשובה ריקה', () => { assert.deepEqual(P.orefAny('[]'), []); });

test('פוש RedAlert: אזעקה, מקדימה, יציאה מהמרחב, בדיקה', () => {
  assert.deepEqual(P.redalertPush({ id: '1', type: 'alert', threat: 'missiles', cities: 'נהריה|שלומי' }), { id: '1', title: P.THREATS[0], areas: ['נהריה', 'שלומי'] });
  assert.equal(P.redalertPush({ id: '2', type: 'alert', threat: 'earlyWarning', cities: 'נהריה' }).title, P.PRE);
  assert.equal(P.redalertPush({ id: '3', type: 'alert', threat: 'earlyWarning', leaveShelter: '1', cities: 'נהריה' }).title, P.END);
  assert.equal(P.redalertPush({ id: '4', type: 'test', threat: 'missiles', cities: 'נהריה' }), null);
  assert.equal(P.redalertPush({ id: '5', type: 'alert', threat: 'missilesDrill', cities: 'נהריה' }), null);
});
