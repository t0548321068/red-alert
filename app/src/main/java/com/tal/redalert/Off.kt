package com.tal.redalert

import android.app.Activity
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView

/**
 * השבתה זמנית (6.12.2026, לבקשת טל): ON = האפליקציה לא עושה כלום - בלי שירות ההתרעות, בלי בדיקות, בלי צלילים
 * ובלי התראות. נשאר רק מסך ההשבתה (ובדיקת עדכון, כדי שגרסה שמחזירה לפעולה תגיע). להחזרה לפעולה: false
 */
object Off {
    const val ON = true

    /** בהפעלת האפליקציה: עוצרים את השירות, מבטלים את השומר ומוחקים את כל ההתראות */
    fun apply(c: Context) {
        try { c.stopService(Intent(c, AlertService::class.java)) } catch (_: Exception) { }
        try {
            val am = c.getSystemService(Context.ALARM_SERVICE) as android.app.AlarmManager
            am.cancel(PendingIntent.getBroadcast(c, 30, Intent(c, WatchdogReceiver::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
        } catch (_: Exception) { }
        try { (c.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancelAll() } catch (_: Exception) { }
        try { AlertWidget.updateAll(c) } catch (_: Exception) { }   // הווידג'טים: "כבוי", בלי כרטיס התרעה
    }

    /** פתיחת אפליקציית פיקוד העורף; לא מותקנת - חיפוש בחנות */
    fun openOref(a: Activity) {
        val i = a.packageManager.getLaunchIntentForPackage("com.alert.meserhadash")
            ?: Intent(Intent.ACTION_VIEW, Uri.parse("market://search?q=" + Uri.encode("פיקוד העורף")))
        try { a.startActivity(i) } catch (_: Exception) {
            try { a.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.oref.org.il/"))) } catch (_: Exception) { }
        }
    }
}

/** מסך ההשבתה - במקום המסך הראשי */
class OffActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Off.apply(this)
        val d = resources.displayMetrics.density
        fun dp(v: Int) = (v * d).toInt()
        window.decorView.layoutDirection = View.LAYOUT_DIRECTION_RTL
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.BLACK
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER
            setBackgroundColor(Color.BLACK); setPadding(dp(28), dp(28), dp(28), dp(28))
        }
        fun text(s: String, size: Float, color: Int, bold: Boolean = false, top: Int = 0) = TextView(this).apply {
            text = s; textSize = size; setTextColor(color); gravity = Gravity.CENTER
            if (bold) typeface = Typeface.DEFAULT_BOLD
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(top) }
        }
        root.addView(text("⛨", 44f, Color.rgb(255, 107, 107)))
        root.addView(text("האפליקציה מושבתת זמנית", 22f, Color.WHITE, bold = true, top = 16))
        root.addView(text("לא יתקבלו התרעות.\nלהתרעות השתמשו באפליקציית פיקוד העורף.", 16f, Color.rgb(204, 204, 204), top = 12))
        root.addView(TextView(this).apply {
            text = "פתיחת פיקוד העורף"; textSize = 16f; setTextColor(Color.WHITE); gravity = Gravity.CENTER
            setPadding(dp(20), dp(12), dp(20), dp(12))
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(12).toFloat(); setStroke(dp(1), Color.rgb(85, 85, 85))
            }
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(28) }
            setOnClickListener { Off.openOref(this@OffActivity) }
        })
        setContentView(root)
    }

    override fun onResume() {
        super.onResume()
        // גרסה שמחזירה את האפליקציה לפעולה - מוצעת כאן
        try { Updater.check(this, silent = true) } catch (_: Exception) { }
    }
}
