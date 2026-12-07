package com.tal.redalert.editor

import android.app.Activity
import android.os.Bundle
import com.tal.redalert.App
import com.tal.redalert.MainActivity
import com.tal.redalert.Prefs

/**
 * צופר חירום 2 (עריכת צופר): צופר חירום עצמה (App - אותה הפעלה בדיוק), עם העיצוב מחדש.
 * בנוסף: שכבת העריכה (✎ ≡ - עריכה ושליחת שינויים), העדכון העצמי של צופר חירום 2, והגרסה שלה בתוך המסכים
 */
class EditorApp : App() {
    /** ההתקנה המשותפת של צופר חירום לא פועלת כאן - צופר חירום 2 מתעדכנת בעדכון שלה (Update) */
    override val sharedAutoInstall: Boolean get() = false
    private var started = 0   // כמה מסכים של האפליקציה גלויים עכשיו
    override fun onCreate() {
        super.onCreate()
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try { Store.saveCrash(this, android.util.Log.getStackTraceString(e)) } catch (_: Exception) { }
            prev?.uncaughtException(t, e)
        }
        appVersion()
        // צופר חירום 2 לא נשארת "אפליקציית ניהול מכשיר" - אחרת אי אפשר למחוק אותה מהטלפון
        try {
            val dpm = getSystemService(android.app.admin.DevicePolicyManager::class.java)
            val admin = android.content.ComponentName(this, com.tal.redalert.LockAdmin::class.java)
            if (dpm.isAdminActive(admin)) dpm.removeActiveAdmin(admin)
        } catch (_: Exception) { }
        // המתג "עדכון אוטומטי" שולט בעדכון של צופר חירום 2 עצמה (ולא נדרס יותר בכל עדכון).
        // פעם אחת: עד עכשיו הוא כובה בכוח בכל הפעלה - חוזר לברירת המחדל (דלוק)
        getSharedPreferences("editor_update", MODE_PRIVATE).let { sp ->
            if (!sp.getBoolean("autoFixed", false)) { Prefs.setAutoUpdate(this, true); sp.edit().putBoolean("autoFixed", true).apply() }
        }
        // עדכון: מחובר כל הזמן ומתקין ברגע שגרסה מתפרסמת - בלי לפתוח (והבדיקה התקופתית - גיבוי)
        UpdateListener.start(this)
        UpdateJob.schedule(this)
        registerActivityLifecycleCallbacks(object : ActivityLifecycleCallbacks {
            override fun onActivityResumed(a: Activity) { Editor.scanSoon(); if (a is MainActivity) { Update.maybeCheck(a); askBattery(a) } }
            override fun onActivityCreated(a: Activity, b: Bundle?) {}
            // כפתורי העריכה חוזרים למקום הקבוע בכל חזרה לאפליקציה (מהרקע / ממסך אחר של הטלפון)
            override fun onActivityStarted(a: Activity) { if (++started == 1) Layer.resetPill() }
            override fun onActivityPaused(a: Activity) {}
            override fun onActivityStopped(a: Activity) { if (started > 0) started-- }
            override fun onActivitySaveInstanceState(a: Activity, b: Bundle) {}
            override fun onActivityDestroyed(a: Activity) {}
        })
        Editor.start(this)
    }

    /** פעם אחת: לבקש שהטלפון לא יעצור את צופר חירום 2 ברקע - אחרת העדכון האוטומטי לא יגיע */
    private fun askBattery(a: Activity) {
        val pm = getSystemService(android.os.PowerManager::class.java)
        val sp = getSharedPreferences("editor_update", MODE_PRIVATE)
        if (pm.isIgnoringBatteryOptimizations(packageName) || sp.getBoolean("batteryAsked", false)) return
        sp.edit().putBoolean("batteryAsked", true).apply()
        try { a.startActivity(android.content.Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            android.net.Uri.parse("package:$packageName"))) } catch (_: Exception) { }
    }

    /** בתוך המסכים (שורת החיוויים, הגדרות): הגרסה של צופר חירום 2 */
    private fun appVersion() = try {
        com.tal.redalert.Updater::class.java.getDeclaredField("curVer").apply { isAccessible = true }
            .set(com.tal.redalert.Updater, getString(com.tal.redalert.R.string.app_version))
    } catch (_: Exception) { }
}
