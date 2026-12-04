package com.tal.redalert

import java.util.concurrent.ConcurrentHashMap

/**
 * מצב החיבור לכל מקור התרעות.
 * כל מקור מדווח כשהצליח (קריאה תקינה / חיבור פתוח), והמסך הראשי מציג כמה מקורות מחוברים.
 */
object SourceHealth {

    /** שם לתצוגה לכל מקור, לפי הסדר */
    val NAMES = linkedMapOf(
        "oref" to "פיקוד העורף – חי",
        "history" to "פיקוד העורף – היסטוריה",
        "archive" to "פיקוד העורף – ארכיון",
        "alertmap" to "פיקוד העורף – AlertMap",
        "wizzo" to "פיקוד העורף – Wizzo",
        "mivzaklive" to "פיקוד העורף – מבזק לייב",
        "rocketil" to "פיקוד העורף – RocketLive",
        "attack" to "פיקוד העורף – Attack",
        "rocketalert" to "פיקוד העורף – RocketAlert",
        "orefpush" to "פיקוד העורף – פוש האפליקציה",
        "orefmap" to "פיקוד העורף – oref-map",
        "kore" to "פיקוד העורף – כורה",
        "tzofar" to "צופר (push)",
        "tzevadom" to "צופר – צבע אדום מפה",
        "threats" to "צופר – Threats",
        "tzofarnow" to "צופר – התרעות פעילות",
        "redalertme" to "צבע אדום (RedAlert)",
        "redalertpush" to "צבע אדום (RedAlert) – פוש",
        "maller" to "\u200FMallerAlert (מקדימות וסיומים)",
        "missileeye" to "\u200FMissileEye",   // סימן מימין לשמאל - שם שמתחיל באנגלית מוצג בימין כמו כל השאר
        "tg:PikudHaOref_all" to "טלגרם – פיקוד העורף",
        "tg:PikudHaOref_1" to "טלגרם – פיקוד העורף דרום",
        "tg:PikudHaOref_2" to "טלגרם – פיקוד העורף מרכז",
        "tg:PikudHaOref_3" to "טלגרם – פיקוד העורף צפון",
        "tg:tzevaadomm" to "טלגרם – צופר",
        "tg:CumtaAlertsChannel" to "טלגרם – כומתה",
        "tg:Radar_Alerts" to "טלגרם – רדאר",
        "tg:red_color" to "טלגרם – צבע אדום",
        "redalertil" to "טלגרם – RedAlert Live",
        "tg:orefclick" to "טלגרם – פאץ'"
    )

    /**
     * מקורות שרק השרתים בודקים (דצמבר 2026) - הטלפון לא בודק אותם בעצמו (סוללה).
     * כשאין סימן חיים מהשרת - לא נספרים ולא מוצגים (אחרת תמיד "חלק מהמקורות")
     */
    private val SERVER_ONLY = setOf("alertmap", "wizzo", "mivzaklive", "rocketil", "tzevadom", "threats", "missileeye", "redalertil",
        "attack", "rocketalert", "tg:red_color", "tg:PikudHaOref_1", "tg:PikudHaOref_2", "tg:PikudHaOref_3",
        "orefpush", "orefmap", "kore", "tzofarnow", "redalertme", "maller", "tg:orefclick", "redalertpush")
    private fun serverFresh() = System.currentTimeMillis() - serverAt < Config.serverStaleMs
    /** המקורות שנספרים עכשיו: הכול כשהשרת מחובר, בלי אלה של השרת כשהטלפון בודק לבד */
    fun keys(): List<String> = if (serverFresh()) NAMES.keys.toList() else NAMES.keys.filter { it !in SERVER_ONLY }

    private val lastOk = ConcurrentHashMap<String, Long>()
    /** מקורות עם חיבור פתוח קבוע (push) - מחוברים כל עוד החיבור פתוח */
    private val open = ConcurrentHashMap<String, Boolean>()

    /** מתי ההאזנה התחילה - בחצי הדקה הראשונה מקור שעוד לא ענה הוא "מתחבר", לא "מנותק" */
    @Volatile private var startedAt = 0L
    fun reset() { startedAt = System.currentTimeMillis() }
    fun connecting(key: String) = !isUp(key) && System.currentTimeMillis() - startedAt < 30_000
    fun anyConnecting() = keys().any { connecting(it) }

    fun ok(key: String) { lastOk[key] = System.currentTimeMillis() }

    /** מקורות שהשרת מדווח שתקינים (בסימן החיים) - נחשבים מחוברים עד שסימן החיים מתיישן */
    @Volatile private var serverUp: Set<String> = emptySet()
    @Volatile private var serverAt = 0L
    fun viaServer(up: List<String>, at: Long) { serverUp = up.toSet(); serverAt = at }
    /** השרת מדווח שהמקור עובד אצלו (לפי סימן החיים האחרון) */
    fun serverHas(key: String) = key in serverUp
    /** מתי ההאזנה התחילה (0 = עוד לא) */
    fun startedAt() = startedAt
    fun setOpen(key: String, v: Boolean) { open[key] = v; if (v) ok(key) }

    /** מקור נחשב מחובר אם יש חיבור פתוח, או שהצליח בדקה וחצי האחרונות */
    fun isUp(key: String): Boolean =
        open[key] == true || System.currentTimeMillis() - (lastOk[key] ?: 0L) < 90_000 ||
            (key in serverUp && System.currentTimeMillis() - serverAt < Config.serverStaleMs)

    /** מתי התקבלה תשובה אחרונה מכל מקור שהוא */
    fun lastAny(): Long = (NAMES.keys.map { k -> if (open[k] == true) System.currentTimeMillis() else lastOk[k] ?: 0L }.maxOrNull() ?: 0L)

    fun name(key: String): String =
        // התרעה דרך השרת: רק שם המקור המקורי (השרת הוא רק דרך להעביר אותה, לחיסכון בסוללה)
        if (key.startsWith("push:")) name(key.removePrefix("push:")) else NAMES[key] ?: key

    fun upCount() = keys().count { isUp(it) }
    fun total() = keys().size
}
