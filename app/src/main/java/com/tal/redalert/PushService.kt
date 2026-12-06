package com.tal.redalert

import android.content.Intent
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * התראות מיידיות מהשרת שלנו (דרך Firebase): השרת בודק את פיקוד העורף וצופר ושולח לכל הטלפונים.
 * ההתרעה עוברת לשירות ההתרעות כמו מכל מקור אחר (אותו סינון אזורים ואותה מניעת כפילות)
 */
class PushService : FirebaseMessagingService() {

    companion object {
        const val TOPIC = "alerts"
        private const val STATUS_URL = "http://151.145.91.93:8080/status"

        /**
         * בדיקת השרת (כפתור בעמוד המקורות): אילו מקורות תקינים אצלו, או null אם לא ענה.
         * השרת גם שולח מיד סימן חיים דרך Firebase - כך נבדקת כל הדרך עד הטלפון
         */
        fun checkServer(): List<String>? = try {
            val c = java.net.URL(STATUS_URL).openConnection() as java.net.HttpURLConnection
            c.connectTimeout = 5000; c.readTimeout = 5000; c.useCaches = false
            try {
                if (c.responseCode != 200) null else {
                    val arr = org.json.JSONObject(c.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }).getJSONArray("up")
                    List(arr.length()) { arr.getString(it) }
                }
            } finally { c.disconnect() }
        } catch (_: Exception) { null }
        /** בדיקת השרת הראשי (עמוד הרשת): המקורות התקינים, ומתי הממסר שלח לו סימן אחרון (0 = לא ידוע). null - לא ענה */
        class Status(val up: List<String>, val relayAt: Long)
        fun checkStatus(): Status? = try {
            val c = java.net.URL(STATUS_URL).openConnection() as java.net.HttpURLConnection
            c.connectTimeout = 5000; c.readTimeout = 5000; c.useCaches = false
            try {
                if (c.responseCode != 200) null else {
                    val j = org.json.JSONObject(c.inputStream.use { it.readBytes().toString(Charsets.UTF_8) })
                    val arr = j.getJSONArray("up")
                    // relayAt - לפי שעון השרת; מתורגם לשעון הטלפון לפי ההפרש בין השעונים
                    val rel = j.optLong("relayAt", 0L)
                    val skew = System.currentTimeMillis() - j.optLong("now", System.currentTimeMillis())
                    Status(List(arr.length()) { arr.getString(it) }, if (rel > 0) rel + skew else 0L)
                }
            } finally { c.disconnect() }
        } catch (_: Exception) { null }

        /** בדיקת השרת המשני (Cloudflare): true - פעיל, false - בהמתנה, null - לא ענה */
        fun checkSecondary(): Boolean? = try {
            val c = java.net.URL("https://oref-proxy.t0548321068.workers.dev/health").openConnection() as java.net.HttpURLConnection
            c.connectTimeout = 5000; c.readTimeout = 5000; c.useCaches = false
            try {
                if (c.responseCode != 200) null
                else org.json.JSONObject(c.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }).optBoolean("active", false)
            } finally { c.disconnect() }
        } catch (_: Exception) { null }

        /** התרעה מהשרת: כותרת, יישובים, זמן (null = עכשיו), מקור, מזהה */
        data class PushAlert(val title: String, val areas: List<String>, val at: Long?, val src: String, val eid: String)

        /**
         * פענוח הודעת התרעה מהשרת (בלי צד-השפעות - נבדק בבדיקות). null - לא התרעה / בלי יישובים.
         * isKnown - האם שם הוא יישוב אמיתי (בטלגרם מסננים שורות שאינן יישובים)
         */
        fun pushAlertOf(d: Map<String, String>, isKnown: (String) -> Boolean): PushAlert? {
            if (d["type"] != "alert") return null
            val title = d["title"] ?: return null
            val src = d["src"] ?: ""
            var areas = (d["areas"] ?: "").split('|').map { it.trim() }.filter { it.isNotEmpty() }
            // טלגרם: רק שמות יישובים אמיתיים (כמו כשהטלפון קרא את הערוצים בעצמו)
            if (src.startsWith("tg:")) areas = areas.filter(isKnown)
            if (areas.isEmpty()) return null
            return PushAlert(title, areas, d["at"]?.toLongOrNull(), src, d["eid"] ?: "")
        }

        fun subscribe(c: android.content.Context) {
            try { FirebaseMessaging.getInstance().subscribeToTopic(TOPIC) } catch (_: Exception) { }
            // הודעות מהאתר למכשיר הזה בלבד
            try { FirebaseMessaging.getInstance().subscribeToTopic("d_" + Prefs.deviceCode(c)) } catch (_: Exception) { }
            // הודעות על תקלות בשרת - רק למכשירי הבטא (שלך)
            try {
                if (Prefs.betaAllowed(c)) FirebaseMessaging.getInstance().subscribeToTopic("admin")
                else FirebaseMessaging.getInstance().unsubscribeFromTopic("admin")
            } catch (_: Exception) { }
        }
    }

    override fun onMessageReceived(msg: RemoteMessage) {
        val d = msg.data
        // השבתה זמנית: רק הודעות מהאתר - בלי התרעות, סימני חיים ובדיקות
        if (Off.ON) { if (d["type"] == "msg") showMessage(d["text"] ?: return); return }
        if (d["type"] == "hb") {   // סימן חיים מהשרת + אילו מקורות תקינים אצלו
            AlertService.onServerHeartbeat(this, (d["up"] ?: "").split(',').filter { it.isNotEmpty() }, d["cn"] == "1",
                d["by"] ?: "primary", d["sec"] ?: "", d["rel"] ?: "", d["vi"] ?: "")
            Reporter.onHeartbeat(this)   // דיווח לאתר: גרסה, דגם, מוגן
            Thread { try { TimeSync.sync(this) } catch (_: Exception) { } }.start()   // שעון אחיד (לכל היותר פעם בשעה)
            // קבצי הנתונים בשרת השתנו (הגדרות / יישובים / הקלטות) - מורידים מיד
            d["dv"]?.takeIf { it.isNotEmpty() && it != DataFiles.version(this) }?.let { DataFiles.sync(this, force = true) }
            return
        }
        if (d["type"] == "update") { AlertService.onServerUpdate(); return }   // גרסה חדשה פורסמה
        if (d["type"] == "msg") { showMessage(d["text"] ?: return); return }   // הודעה מהאתר (לכולם או למכשיר הזה)
        if (d["type"] == "admin") { if (Prefs.betaAllowed(this)) showAdmin(d["text"] ?: return); return }
        // בדיקת גיבוי (רק טלפוני הבטא): התרעת בדיקה מהשרת המשני / מהממסר - מסך ההתרעה הרגיל, עם מי שלח
        if (d["type"] == "test") {
            if (Prefs.betaAllowed(this) && Prefs.enabled(this)) try { AlertService.start(this, testTitle = "ירי רקטות וטילים",
                testBody = "בדיקת גיבוי · " + if (d["by"] == "relay") "ממסר" else "שרת משני (Cloudflare)") } catch (_: Exception) { }
            return
        }
        val pa = pushAlertOf(d) { AreaData.isKnown(this, it) } ?: return
        val title = pa.title; val areas = pa.areas; val src = pa.src
        val at = pa.at ?: System.currentTimeMillis()
        val svc = AlertService.instance
        if (svc != null) {
            // הטלפון נשאר ער עד שההתרעה טופלה (בלי זה הוא יכול להירדם לפני הצלצול)
            val wl = (getSystemService(POWER_SERVICE) as android.os.PowerManager)
                .newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "redalert:push").apply { acquire(30_000) }
            Thread {
                // השירות נסגר באמצע / תקלה - לפחות התראה רגילה, שההתרעה לא תלך לאיבוד
                try { svc.handle(title, areas, at, "push:$src", d["eid"] ?: "") } catch (_: Exception) { AlertService.fallbackNotify(this, title, areas) }
                finally { try { if (wl.isHeld) wl.release() } catch (_: Exception) { } }
            }.start()
        } else {
            // השירות לא רץ - מעירים אותו (הודעה בעדיפות גבוהה מאפשרת להפעיל אותו מהרקע)
            if (!Prefs.enabled(this)) return
            val i = Intent(this, AlertService::class.java).setAction(AlertService.ACTION_PUSH_ALERT)
                .putExtra("title", title).putExtra("areas", areas.toTypedArray())
                .putExtra("at", at).putExtra("src", "push:$src").putExtra("eid", d["eid"] ?: "")
            // אנדרואיד לא הרשה להפעיל את השירות - לפחות התראה רגילה, שההתרעה לא תלך לאיבוד
            try { startForegroundService(i) } catch (_: Exception) { AlertService.fallbackNotify(this, title, areas) }
        }
    }

    override fun onNewToken(token: String) { subscribe(this) }

    /** הודעה שטל שלח מהאתר - לחיצה פותחת את האפליקציה */
    private fun showMessage(text: String) {
        val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
        if (nm.getNotificationChannel("messages") == null) nm.createNotificationChannel(
            android.app.NotificationChannel("messages", "הודעות", android.app.NotificationManager.IMPORTANCE_HIGH))
        val open = android.app.PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java),
            android.app.PendingIntent.FLAG_IMMUTABLE)
        nm.notify(text.hashCode(), android.app.Notification.Builder(this, "messages")
            .setSmallIcon(R.drawable.ic_stat_siren)
            .setLargeIcon(android.graphics.drawable.Icon.createWithResource(this, R.drawable.notif_large))
            .setContentTitle("צופר חירום")
            .setContentText(text)
            .setStyle(android.app.Notification.BigTextStyle().bigText(text))
            .setContentIntent(open)
            .setAutoCancel(true)
            .build())
    }

    /** הודעה מהשרת על מקור שלא עונה / חזר לעבוד (רק במכשירי הבטא) */
    private fun showAdmin(text: String) {
        val nm = getSystemService(NOTIFICATION_SERVICE) as android.app.NotificationManager
        if (nm.getNotificationChannel("admin") == null) nm.createNotificationChannel(
            android.app.NotificationChannel("admin", "תקלות בשרת", android.app.NotificationManager.IMPORTANCE_DEFAULT))
        nm.notify(text.hashCode(), android.app.Notification.Builder(this, "admin")
            .setSmallIcon(R.drawable.ic_stat_siren)
            .setContentTitle("שרת ההתרעות")
            .setContentText(text)
            .setAutoCancel(true)
            .build())
    }
}
