package com.tal.redalert

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.provider.Settings
import android.text.TextUtils
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.TextView
import com.tal.redalert.MainActivity.C
import com.tal.redalert.MainActivity.SameHeight

// שורת החיוויים במסך הראשי (מוגן, צלילים, רשת, מיקום, מקורות, גרסה), הפיד הארצי ועמוד המקורות
// (חלק מהמסך הראשי - MainActivity; המצב עצמו נשמר שם)

/** חיווי: אייקון למעלה, טקסט מתחת */
internal fun MainActivity.indicator(icon: Int, onClick: (() -> Unit)?) = text("", 12f, C.MUTED).apply {   // כיתוב אפור (כמו תפריט ניווט)
    setIndIcon(this, icon)
    maxLines = 1; ellipsize = TextUtils.TruncateAt.END   // 6 חיוויים בשורה - שורה אחת
    // האייקון גדל ב-15%, והרווח שמתחת לו קטן באותה מידה - גובה השורה לא משתנה
    compoundDrawablePadding = (dp(4) - (dp(18) * 0.15f).toInt()).coerceAtLeast(0)
    gravity = Gravity.CENTER
    if (onClick != null) setOnClickListener { onClick() }
}

/**
 * אייקון החיווי - מעט גדול מהגודל המקורי. אייקון שצויר גדול יותר (24dp) נשאר באותו גודל,
 * אבל תופס את אותו גובה כמו השאר - כדי שהטקסט מתחת לכל החיוויים יהיה באותו קו
 */
internal fun MainActivity.setIndIcon(v: TextView, icon: Int, tint: Int? = null, pill: Int = 0) {
    val d = getDrawable(icon)?.mutate() ?: return
    if (tint != null) d.setTint(tint)
    val dw = (d.intrinsicWidth * 1.45f).toInt(); val dh = (d.intrinsicHeight * 1.45f).toInt()
    val h = (dp(18) * 1.45f).toInt()
    val box = if (dh <= h) d.apply { setBounds(0, 0, dw, dh) } else SameHeight(d, dw, dh, h).apply { setBounds(0, 0, dw, h) }
    if (pill == 0) { v.setCompoundDrawablesRelative(null, box, null, null); return }
    // גלולה מאחורי האייקון (כמו הלשונית הנבחרת בתפריט ניווט) - באותו גובה כמו שאר האייקונים, כדי שהכיתובים יישארו בקו
    val bw = box.bounds.width(); val bh = box.bounds.height()
    val pw = dp(52); val ph = h
    val bg = GradientDrawable().apply { setColor(pill); cornerRadius = ph / 2f }
    val ld = android.graphics.drawable.LayerDrawable(arrayOf(bg, box)).apply {
        setLayerSize(0, pw, ph); setLayerSize(1, bw, bh)
        setLayerGravity(0, Gravity.CENTER); setLayerGravity(1, Gravity.CENTER)
        setBounds(0, 0, pw, ph)
    }
    v.setCompoundDrawablesRelative(null, ld, null, null)
}

/** חיווי צלילים: רמקול, ומסביבו קווי רטט כשהרטט פועל */
internal fun MainActivity.setSnd(label: String, color: Int, vib: Boolean) =
    setInd(sndInd, if (vib) R.drawable.ic_snd_vib else R.drawable.ic_set_sound, label, color)

/** האייקון בצבע המצב, הטקסט תמיד לבן-אפור */
internal fun MainActivity.setInd(v: TextView, icon: Int, label: String, color: Int) {
    // מתעדכן כל שנייה - בונים את האייקון מחדש רק כשמשהו בו השתנה
    val k = "$icon|$label|$color"
    if (v.tag == k) return
    v.tag = k
    // כל החיוויים באותו סגנון - אייקון בצבע המצב וכיתוב אפור (הגלולה מאחורי "מוגן" ירדה)
    setIndIcon(v, icon)
    v.compoundDrawableTintList = android.content.res.ColorStateList.valueOf(color)
    v.text = label
}

/** סוג החיבור: וויפי / נתונים / אחר, והאם יש אינטרנט בפועל */
internal fun MainActivity.network(): Pair<String, Boolean>? {
    val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
    val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return null) ?: return null
    val type = when {
        caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
        caps.hasTransport(android.net.NetworkCapabilities.TRANSPORT_CELLULAR) -> "cell"
        else -> "other"
    }
    return type to caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED)
}

internal fun MainActivity.locationOn(): Boolean {
    val lm = getSystemService(Context.LOCATION_SERVICE) as android.location.LocationManager
    return hasLocationPerm() && (if (android.os.Build.VERSION.SDK_INT >= 28) lm.isLocationEnabled
        else lm.isProviderEnabled(android.location.LocationManager.GPS_PROVIDER) ||
            lm.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER))   // Android 8.x
}

/** הטקסט של פריט בפיד, עם אייקון סוג ההתרעה (בצבע הרמה) במקום תווי המקום */
internal fun MainActivity.feedSpan(it: FeedText.Item): CharSequence {
    val sp = android.text.SpannableString(it.text)
    val size = (feedLine.textSize * 1.25f).toInt()
    var i = it.text.indexOf('\uFFFC')
    while (i >= 0) {
        val d = getDrawable(it.icon)?.mutate()
        if (d != null) {
            d.setTint(Color.parseColor(it.color))
            val s = (size * AlertUi.scale(it.icon)).toInt()
            d.setBounds(0, 0, s, s)
            sp.setSpan(CenteredIcon(d), i, i + 1, android.text.Spannable.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        i = it.text.indexOf('\uFFFC', i + 1)
    }
    return sp
}

internal fun MainActivity.updateFeed() {
    val items = FeedText.recent(this)
    val win = Prefs.feedMinutes(this)
    val always = Prefs.feedAlways(this)
    if (items != feedItems || win != feedWin || always != feedAlwaysShown) {
        feedItems = items; feedWin = win; feedAlwaysShown = always; feedIdx = 0; feedTick = 0
        // הכרטיס מוצג כשיש התראות בטווח הזמן שנבחר, או תמיד (מתג בהגדרות › תצוגה)
        val first = items.firstOrNull()
        feedCard.visibility = if (first == null && !always) View.GONE else View.VISIBLE
        feedText = first?.text ?: ""
        feedLine.text = if (first != null) feedSpan(first)
            else FeedText.windowLabel(win).let { "אין התרעות " + when { it[0].isDigit() -> "ב-$it"; it[0] == 'ה' -> "ב" + it.drop(1); else -> "ב$it" } }
        // "אין התרעות..." - אפור (מעריכת צופר: AAAAAA בכהה). התרעות - בצבע הטקסט
        feedLine.setTextColor(if (first == null) C.MUTED else C.TEXT)
        return
    }
    // כל 3 שניות - ההתראה הבאה עולה מלמטה
    if (items.size < 2 || ++feedTick < 3) return
    feedTick = 0
    feedIdx = (feedIdx + 1) % items.size
    val next = items[feedIdx]
    val h = feedLine.height.coerceAtLeast(dp(40)) / 2f
    feedLine.animate().translationY(-h).alpha(0f).setDuration(220).withEndAction {
        feedText = next.text; feedLine.text = feedSpan(next)
        feedLine.translationY = h
        feedLine.animate().translationY(0f).alpha(1f).setDuration(220).start()
    }.start()
}

internal fun MainActivity.updateIndicators() {
    updateFeed()
    updateVerInd()
    if (Prefs.enabled(this)) setInd(protInd, R.drawable.ic_shield_ind, "מוגן", C.GREEN)
    else setInd(protInd, R.drawable.ic_shield_ind_off, "לא מוגן", C.RED)
    // חיווי צלילים
    // רמקול = צלילים, קווי רטט מסביב = רטט; רק רטט - טלפון רוטט
    val vib = Prefs.vibesOn(this)
    when {
        Prefs.mutedNow(this) -> setInd(sndInd, R.drawable.ic_volume_off, "מושתק", C.GREEN)   // ההתרעות מגיעות - רק בלי צליל ורטט
        Shabbat.active(this) -> setInd(sndInd, R.drawable.ic_ind_shabbat, "שבת", Color.parseColor("#4C7DFF"))   // מצב שבת (תמיד עם צליל ורטט): נרות בפמוטים
        Prefs.loudSound(this) -> setSnd("חזק", C.GREEN, vib)
        !Prefs.soundsOn(this) && vib -> setInd(sndInd, R.drawable.ic_ind_vibrate, "רטט", C.ORANGE)
        !Prefs.soundsOn(this) -> setInd(sndInd, R.drawable.ic_volume_off, "כבוי", C.RED)
        Prefs.isQuietNow(this) -> setSnd("שקט", C.ORANGE, vib)
        else -> setSnd("צלילים", C.GREEN, vib)
    }
    if (Prefs.isQuietNow(this)) {
        quietLine.text = "🌙 שעות שקט עד ${hhmm(Prefs.quietTo(this))} · מקדימה וסיום בשקט"
        quietLine.setTextColor(C.ORANGE)
        quietLine.visibility = View.VISIBLE
    } else if (Prefs.quietOn(this)) {
        quietLine.text = "🌙 שעות שקט ${hhmm(Prefs.quietFrom(this))}–${hhmm(Prefs.quietTo(this))}"
        quietLine.setTextColor(C.MUTED)
        quietLine.visibility = View.VISIBLE
    } else {
        quietLine.text = ""
        quietLine.visibility = View.GONE
    }
    val net = network()
    // רשת: אייקון קבוע, מתחתיו סוג החיבור
    when {
        netChecking -> setInd(netInd, R.drawable.ic_globe, "בודק…", C.BLUE)   // כפתור "בדיקה" בעמוד הרשת
        net == null -> setInd(netInd, R.drawable.ic_globe, "אין רשת", C.RED)
        net.first == "wifi" -> setInd(netInd, R.drawable.ic_globe, "Wi-Fi", if (net.second) C.GREEN else C.ORANGE)
        net.first == "cell" -> setInd(netInd, R.drawable.ic_globe, "נתונים", if (net.second) C.GREEN else C.ORANGE)
        else -> setInd(netInd, R.drawable.ic_globe, "מחובר", if (net.second) C.GREEN else C.ORANGE)
    }
    // מיקום: מתחתיו דיוק המיקום במטרים
    val accM = shownAccuracy()
    val acc = if (accM > 0) "$accM מ׳" else "—"
    if (locChecking) setInd(locInd, R.drawable.ic_location, "בודק…", C.BLUE)   // לחיצה על המיקום - מתעדכן
    else if (locationOn()) setInd(locInd, R.drawable.ic_location, acc, if (hasPrecise()) C.GREEN else C.ORANGE)
    else setInd(locInd, R.drawable.ic_location, "כבוי", C.MUTED)

    // חיווי החיבור - הצבע לפי כמה מקורות עובדים ומי בודק אותם (השרת / הטלפון בגיבוי):
    // השרת: כולם - ירוק | מתחברים (השרת עלה עכשיו) - ירוק מהבהב | חלק - ירוק↔כתום | אף אחד - ירוק↔אדום
    // הטלפון: מתחבר - כתום מהבהב | כולם - כתום | חלק - כתום↔אדום | אף אחד - אדום
    // (החלפה = חצי שנייה כל צבע). כבוי - אפור
    val up = SourceHealth.upCount(); val all = SourceHealth.total()
    data class S(val label: String, val c1: Int, val c2: Int? = null, val blink: Boolean = false)
    val s = when {
        !Prefs.enabled(this) -> S("לא מחובר", C.MUTED)
        srcChecking -> S("בודק…", C.BLUE, blink = true)   // כפתור "בדיקה" בעמוד המקורות
        AlertService.serverOk(this) -> when {
            up >= all -> S("מחובר", C.GREEN)
            AlertService.serverSourcesConnecting(this) -> S("מתחבר…", C.GREEN, blink = true)
            up == 0 -> S("מחובר", C.GREEN, C.RED)
            else -> S("מחובר", C.GREEN, C.ORANGE)
        }
        SourceHealth.anyConnecting() && up < all -> S("מתחבר…", C.ORANGE, blink = true)
        up >= all -> S("מחובר", C.ORANGE)
        up == 0 -> S("לא מחובר", C.RED)
        else -> S("מחובר", C.ORANGE, C.RED)
    }
    srvLabel = s.label
    setSrvColors(s.c1, s.c2)
    blinkServer(s.blink)
}

/** צבע חיווי החיבור; עם צבע שני - מתחלפים כל חצי שנייה */
internal fun MainActivity.setSrvColors(c1: Int, c2: Int?) {
    if (srvColors == c1 to c2) { if (c2 == null) setInd(srvInd, R.drawable.ic_antenna, srvLabel, c1); return }
    srvColors = c1 to c2
    ui.removeCallbacks(srvAlt)
    srvAltOn = false
    setInd(srvInd, R.drawable.ic_antenna, srvLabel, c1)
    if (c2 != null) ui.postDelayed(srvAlt, 500)
}

/** השרת שלנו מתחבר: עוד לא הגיע סימן חיים, וסימן החיים הראשון מגיע תוך 10 דקות מהפעלת ההאזנה */
internal fun MainActivity.serverConnecting(): Boolean = Prefs.enabled(this) && !AlertService.serverOk(this) &&
    AlertService.serverHbAt(this) == 0L && System.currentTimeMillis() - SourceHealth.startedAt() < 11 * 60 * 1000L

internal fun MainActivity.updateVerInd() {
    val up = Updater.hasUpdate(this)
    val label = "v${Updater.currentVersion(this)}" + if (Updater.isBetaBuild(this) && !Updater.currentVersion(this).endsWith("b")) "b" else ""
    if (verInd.text.toString() != label || (verBlink != null) != up) setInd(verInd, R.drawable.ic_info, label, if (up) C.ORANGE else C.GREEN)
    if (up && verBlink == null) {
        verBlink = android.animation.ValueAnimator.ofInt(255, 50).apply {
            duration = 600
            repeatCount = android.animation.ValueAnimator.INFINITE
            repeatMode = android.animation.ValueAnimator.REVERSE
            addUpdateListener { a -> verInd.compoundDrawablesRelative[1]?.alpha = a.animatedValue as Int }
            start()
        }
    } else if (!up && verBlink != null) {
        verBlink?.cancel(); verBlink = null
        verInd.compoundDrawablesRelative[1]?.alpha = 255
    }
}

/** אייקון הרשת מהבהב בזמן "בדיקה" בעמוד הרשת (כמו חיווי החיבור בבדיקת המקורות) */
internal fun MainActivity.blinkNet(on: Boolean) {
    if (on && netBlink == null) {
        netBlink = android.animation.ObjectAnimator.ofFloat(netInd, "alpha", 1f, 0.25f).apply {
            duration = 500
            repeatCount = android.animation.ValueAnimator.INFINITE
            repeatMode = android.animation.ValueAnimator.REVERSE
            start()
        }
    } else if (!on && netBlink != null) {
        netBlink?.cancel(); netBlink = null
        netInd.alpha = 1f
    }
}

/** אייקון המיקום מהבהב בזמן עדכון המיקום (לחיצה עליו) */
internal fun MainActivity.blinkLoc(on: Boolean) {
    if (on && locBlink == null) {
        locBlink = android.animation.ObjectAnimator.ofFloat(locInd, "alpha", 1f, 0.25f).apply {
            duration = 500
            repeatCount = android.animation.ValueAnimator.INFINITE
            repeatMode = android.animation.ValueAnimator.REVERSE
            start()
        }
    } else if (!on && locBlink != null) {
        locBlink?.cancel(); locBlink = null
        locInd.alpha = 1f
    }
}

internal fun MainActivity.blinkServer(on: Boolean) {
    if (on && srvBlink == null) {
        srvBlink = android.animation.ObjectAnimator.ofFloat(srvInd, "alpha", 1f, 0.25f).apply {
            duration = 500
            repeatCount = android.animation.ValueAnimator.INFINITE
            repeatMode = android.animation.ValueAnimator.REVERSE
            start()
        }
    } else if (!on && srvBlink != null) {
        srvBlink?.cancel(); srvBlink = null
        srvInd.alpha = 1f
    }
}

internal fun MainActivity.onLocationIndicator() {
    when {
        !hasLocationPerm() || !hasPrecise() -> onWeatherClick()
        !locationOn() -> startActivity(Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS))
        else -> {
            fun toast(m: String) = android.widget.Toast.makeText(this, m, android.widget.Toast.LENGTH_SHORT).show()
            // לחיצות חוזרות בזמן שהמיקום עוד מתעדכן - לא מתחילים שוב, אבל תמיד עונים
            val now = System.currentTimeMillis()
            if (now - locTapAt < 30_000L) { toast("המיקום כבר מתעדכן…"); return }
            locTapAt = now
            // בזמן העדכון: אייקון המיקום כחול ומהבהב עם "בודק…" - לפחות 2 שניות (כמו בבדיקת הרשת והמקורות)
            locChecking = true; blinkLoc(true); updateIndicators()
            updateWeather(force = true, manual = true)
            refreshNearby { list ->
                ui.postDelayed({
                    locTapAt = 0L
                    locChecking = false; blinkLoc(false)
                    if (isFinishing || isDestroyed) return@postDelayed
                    updateIndicators()
                    val area = list?.firstOrNull() ?: Prefs.nearbyAreas(this).firstOrNull()
                    toast(when {
                        list == null && area == null -> "לא הצלחתי לקבל מיקום – נסה שוב"
                        area != null -> "המיקום עודכן · $area"
                        else -> "המיקום עודכן"
                    })
                }, (2000 - (System.currentTimeMillis() - now)).coerceAtLeast(0))
            }
        }
    }
}

/** "לפני X שניות / דקות / שעות" */
internal fun MainActivity.agoText(t: Long): String {
    if (t <= 0) return "עוד לא"
    val sec = ((System.currentTimeMillis() - t) / 1000).coerceAtLeast(0)
    return when {
        sec < 3 -> "עכשיו"
        sec < 60 -> "לפני $sec שניות"
        sec < 120 -> "לפני דקה"
        sec < 3600 -> "לפני ${sec / 60} דקות"
        sec < 7200 -> "לפני שעה"
        sec < 10800 -> "לפני שעתיים"
        else -> "לפני ${sec / 3600} שעות"
    }
}

/** מצב הקשר לשרת - משותף לעמוד הרשת ולעמוד המקורות */
private class SrvState(val on: Boolean, val hb: Long, val srvOk: Boolean, val connecting: Boolean, val by: String, val secSt: String, val relSt: String)

private fun MainActivity.srvState(): SrvState {
    val on = Prefs.enabled(this)
    val (by, secSt, relSt) = AlertService.chain(this)
    return SrvState(on, AlertService.serverHbAt(this), AlertService.serverOk(this), on && serverConnecting(), by, secSt, relSt)
}

/** עמודים שמתעדכנים בלייב כל שנייה כל עוד הם פתוחים */
private fun MainActivity.liveRefresh(body: LinearLayout, rebuild: () -> Unit) {
    (body.tag as? Runnable)?.let { ui.removeCallbacks(it) }
    val live = object : Runnable { override fun run() {
        if (!body.isAttachedToWindow) return
        // הפוקוס של חלון העמוד עצמו (לא של המסך הראשי שמתחתיו). ברקע - לא בונים את העמוד מחדש
        if (body.hasWindowFocus()) rebuild() else ui.postDelayed(this, 1000)
    } }
    body.tag = live
    ui.postDelayed(live, 1000)
}

/** לחיצה על חיווי הרשת: עמוד הרשת - החיבור, תקינות כל השרתים (עם כפתור בדיקה) ושרשרת הגיבוי */
internal fun MainActivity.showNetworkInfo() {
    var redraw: (() -> Unit)? = null
    showNetworkInfoPage({ redraw?.invoke() }) { redraw = it }
}

/** תוצאות הבדיקה האחרונה של השרתים (כפתור "בדיקה" בעמוד הרשת) */
private fun MainActivity.netCheck() = getSharedPreferences("servers_check", android.content.Context.MODE_PRIVATE)

private fun MainActivity.showNetworkInfoPage(redraw: () -> Unit, keep: (() -> Unit) -> Unit) = ouiPage("רשת",
    // "בדיקה": השרת הראשי והשרת המשני ישירות מהטלפון, הממסר דרך השרת הראשי (הטלפון לא מגיע לממסר בבית).
    // בזמן הבדיקה "בודק…" ליד כל שרת - לפחות 2 שניות
    button = "בדיקה" to { done ->
        val started = System.currentTimeMillis()
        netChecking = true; updateIndicators(); blinkNet(true); redraw()
        Thread {
            val st = PushService.checkStatus()
            val sec = PushService.checkSecondary()
            ui.postDelayed({
                val now = System.currentTimeMillis()
                val up = st?.up
                srvCheckAt = now; srvCheckUp = up
                if (up != null) SourceHealth.viaServer(up, now)
                netCheck().edit().putLong("at", now)
                    .putBoolean("prim", st != null).apply { if (st != null) putLong("primAt", now) }
                    .putBoolean("sec", sec != null).apply { if (sec != null) putLong("secAt", now) }
                    .apply { if (st != null && st.relayAt > 0) putLong("relAt", st.relayAt) }
                    .apply()
                netChecking = false; blinkNet(false); updateIndicators(); redraw()
                done()
            }, (2000 - (System.currentTimeMillis() - started)).coerceAtLeast(0))
        }.start()
    }) { body, rebuild ->
    keep(rebuild)
    val st = srvState(); val on = st.on; val hb = st.hb; val srvOk = st.srvOk; val by = st.by
    val chk = netCheck()
    val now = System.currentTimeMillis()
    // 1. החיבור, ומתחתיו הבדיקה האחרונה (תאריך משמאל ושעה מימין, כמו בכל האפליקציה)
    val sum = ouiCard()
    val net = network()
    val (netLabel, netColor) = when {
        net == null -> "אין רשת" to C.RED
        !net.second -> "אין אינטרנט" to C.ORANGE
        net.first == "wifi" -> "Wi-Fi" to C.GREEN
        net.first == "cell" -> "נתונים ניידים" to C.GREEN
        else -> "מחובר" to C.GREEN
    }
    ouiRow(sum, "חיבור", end = netLabel, endColor = netColor)
    ouiDivider(sum)
    val at = chk.getLong("at", 0L)
    ouiRow(sum, "בדיקה אחרונה", end = if (at > 0) java.text.SimpleDateFormat("HH:mm dd/MM/yyyy", java.util.Locale.US).format(java.util.Date(at)) else "—",
        endColor = C.MUTED)
    ouiAdd(body, sum)
    // 2. תקינות השרתים: כל שרת - תקין / לא עונה, ומתי התקבל ממנו סימן חיים אחרון
    val hc = ouiCard()
    hc.addView(text("תקינות השרתים", 16f, C.TEXT).apply { setPadding(dp(18), dp(14), dp(18), dp(4)) })
    fun health(title: String, last: Long, ok: Boolean, first: Boolean = false) {
        if (!first) ouiDivider(hc)
        val (l, c) = when {
            netChecking -> "בודק…" to C.BLUE
            last == 0L -> "—" to C.MUTED
            ok -> "תקין" to C.GREEN
            else -> "לא עונה" to C.RED
        }
        ouiRow(hc, title, sub = if (last > 0) "סימן חיים ${agoText(last)}" else "עוד לא התקבל סימן חיים", subColor = C.MUTED, end = l, endColor = c)
    }
    val fresh = 3 * 60 * 1000L
    // ראשי: תשובה לבדיקה, או סימן חיים שהוא שלח
    val primAt = maxOf(chk.getLong("primAt", 0L), if (by == "primary") hb else 0L)
    val lastCheckFailed = at > 0 && !chk.getBoolean("prim", true) && at > primAt
    health("שרת ראשי (Oracle)", primAt, !lastCheckFailed && (now - primAt < Config.serverStaleMs), first = true)
    // משני: תשובה לבדיקה, או מה שהשרת הראשי דיווח עליו בסימן החיים (הוא בודק אותו כל דקה)
    val secAt = maxOf(chk.getLong("secAt", 0L), if (st.secSt == "standby" || st.secSt == "active") hb else 0L)
    val secFailed = at > 0 && !chk.getBoolean("sec", true) && at > secAt
    health("שרת משני (Cloudflare)", secAt, !secFailed && (now - secAt < Config.serverStaleMs))
    // ממסר: מתי שלח לשרת הראשי סימן (מהבדיקה), או מצבו בסימן החיים
    val relAt = maxOf(chk.getLong("relAt", 0L), if (st.relSt == "standby" || st.relSt == "active") hb else 0L)
    health("ממסר צופר", relAt, now - relAt < maxOf(fresh, Config.serverStaleMs) && st.relSt != "off")
    // שרת התרעות: סימן החיים שמגיע לטלפון (דרך Firebase) - הדרך שבה ההתרעות מגיעות
    health("שרת התרעות", hb, srvOk)
    ouiAdd(body, hc)
    if (!on) ouiNote(body, "ההאזנה כבויה")
    else ouiNote(body, if (srvOk) "השרת בודק את כל המקורות כל כמה שניות ושולח לטלפון רק כשיש התרעה – חוסך סוללה"
        else "כשהשרת לא זמין, הטלפון בודק את המקורות בעצמו")
    // 3. שרשרת הגיבוי: ראשי ← משני ← ממסר ← הטלפון
    if (on) {
        val ch = ouiCard()
        ch.addView(text("שרשרת הגיבוי", 16f, C.TEXT).apply { setPadding(dp(18), dp(14), dp(18), dp(4)) })
        fun stl(s: String) = when (s) { "active" -> "פעיל" to C.ORANGE; "standby" -> "בהמתנה" to C.GREEN; "down" -> "לא עונה" to C.RED; "off" -> "לא מחובר" to C.MUTED; else -> "—" to C.MUTED }
        // פיקוד העורף (חי / היסטוריה / ארכיון) שמגיע לשרת הראשי דרך המשני או דרך הממסר
        val via = AlertService.viaMap(this)
        val orefVia = listOf("oref", "history", "archive").mapNotNull { via[it] }.toSet()
        val orefCf = srvOk && by == "primary" && "cf" in orefVia
        val orefRelay = srvOk && by == "primary" && "relay" in orefVia
        val p = if (srvOk && by == "primary") "פעיל" to C.GREEN else "לא עונה" to C.RED
        val s2 = when {
            srvOk && by == "secondary" -> "פעיל" to C.ORANGE
            by == "relay" -> "לא עונה" to C.RED
            orefCf -> "פעיל לפיקוד העורף" to C.ORANGE
            else -> stl(st.secSt)
        }
        val r3 = when {
            srvOk && by == "relay" -> "פעיל" to C.ORANGE
            orefRelay -> "פעיל לפיקוד העורף" to C.ORANGE
            else -> stl(st.relSt)
        }
        // שורה נוספת: גם כשהוא מעביר את פיקוד העורף - הוא עדיין בהמתנה כגיבוי לשרת הראשי
        fun standbyLine(s: String) = if (s == "standby" || s == "active") "גיבוי לשרת הראשי: בהמתנה" else "גיבוי לשרת הראשי: ${stl(s).first}"
        ouiRow(ch, "1. שרת ראשי (Oracle)", end = p.first, endColor = p.second); ouiDivider(ch)
        ouiRow(ch, "2. שרת משני (Cloudflare)",
            sub = if (orefCf) "מעביר עכשיו את פיקוד העורף לשרת הראשי\n${standbyLine(st.secSt)}" else "נכנס כשהראשי לא עונה",
            subColor = C.MUTED, end = s2.first, endColor = s2.second); ouiDivider(ch)
        ouiRow(ch, "3. ממסר בבית",
            sub = if (orefRelay) "מעביר עכשיו את פיקוד העורף לשרת הראשי\n${standbyLine(st.relSt)}" else "נכנס כששני השרתים לא עונים",
            subColor = C.MUTED, end = r3.first, endColor = r3.second); ouiDivider(ch)
        ouiRow(ch, "4. הטלפון הזה", sub = if (srvOk) "לא בודק בעצמו – חוסך סוללה" else "בודק את המקורות בעצמו",
            subColor = C.MUTED, end = if (srvOk) "בהמתנה" else "פעיל", endColor = if (srvOk) C.GREEN else C.ORANGE)
        ouiAdd(body, ch)
    }
    liveRefresh(body, rebuild)
}

/** לחיצה על חיווי השרת: רשימת המקורות ומצב כל אחד */
internal fun MainActivity.showSourcesInfo() {
    var redraw: (() -> Unit)? = null
    showSourcesInfoPage({ redraw?.invoke() }) { redraw = it }
}

private fun MainActivity.showSourcesInfoPage(redraw: () -> Unit, keep: (() -> Unit) -> Unit) = ouiPage("מקורות התרעה",
    // כפתור "בדיקה" (כמו בעמוד הרשת): שואל את השרת אילו מקורות תקינים. בזמן הבדיקה - "בודק…" וחיווי החיבור מהבהב בכחול
    // השרת עונה מהר - "בודק…" מוצג לפחות 2 שניות, שיהיה אפשר לראות אותו
    button = "בדיקה" to { done ->
        val started = System.currentTimeMillis()
        srcChecking = true; updateIndicators(); redraw()
        Thread {
            val up = PushService.checkServer()
            ui.postDelayed({
                val now = System.currentTimeMillis()
                srvCheckAt = now; srvCheckUp = up
                if (up != null) SourceHealth.viaServer(up, now)
                getSharedPreferences("sources_check", android.content.Context.MODE_PRIVATE).edit().putLong("at", now).putBoolean("ok", up != null).apply()
                srcChecking = false; updateIndicators(); redraw()
                done()
            }, (2000 - (System.currentTimeMillis() - started)).coerceAtLeast(0))
        }.start()
    }) { body, rebuild ->
    keep(rebuild)
    val st = srvState(); val on = st.on; val srvOk = st.srvOk; val by = st.by
    val via = AlertService.viaMap(this)
    // כרטיס נפרד למעלה: כמה מקורות מחוברים (כולם ירוק, חלק כתום, אף אחד אדום), ומתחתיו הבדיקה האחרונה
    val sum = ouiCard()
    val upN = SourceHealth.upCount(); val all = SourceHealth.total()
    ouiRow(sum, "מקורות מחוברים", end = if (on) "$upN/$all" else "—",
        endColor = if (!on) C.MUTED else if (upN == all) C.GREEN else if (upN > 0) C.ORANGE else C.RED)
    ouiDivider(sum)
    val chk = getSharedPreferences("sources_check", android.content.Context.MODE_PRIVATE)
    val at = chk.getLong("at", 0L)
    // תאריך משמאל ושעה מימין, כמו בכל האפליקציה
    ouiRow(sum, "בדיקה אחרונה", sub = if (at > 0 && !chk.getBoolean("ok", true)) "השרת לא ענה" else "", subColor = C.RED,
        end = if (at > 0) java.text.SimpleDateFormat("HH:mm dd/MM/yyyy", java.util.Locale.US).format(java.util.Date(at)) else "—",
        endColor = C.MUTED)
    ouiAdd(body, sum)
    val list = ouiCard()
    SourceHealth.keys().forEachIndexed { i, k ->
        val name = SourceHealth.name(k)
        if (i > 0) ouiDivider(list)
        val (label, color) = when {
            !on -> "כבוי" to C.MUTED
            srcChecking -> "בודק…" to C.BLUE   // כפתור "בדיקה" רץ - בכל מקור ברשימה
            SourceHealth.isUp(k) -> "מחובר" to C.GREEN
            SourceHealth.connecting(k) -> "מתחבר…" to C.ORANGE
            else -> "מנותק" to C.RED
        }
        // מי מגיע למקור, לפי השרשרת: שרת ראשי (Oracle) / שרת משני (Cloudflare) / ממסר / טלפון
        val from = when {
            !on || !SourceHealth.isUp(k) -> ""
            !srvOk -> "טלפון"
            by == "secondary" -> "שרת משני (Cloudflare)"
            by == "relay" -> "ממסר"
            via[k] == "cf" -> "שרת משני (Cloudflare)"
            via[k] == "relay" -> "ממסר"
            else -> "שרת ראשי (Oracle)"
        }
        ouiRow(list, name, sub = from, subColor = C.MUTED, end = label, endColor = color)
    }
    ouiAdd(body, list)
    ouiNote(body, if (on) "ההתרעה מוצגת מהמקור שהגיע הכי מהר, פעם אחת בלבד" else "ההאזנה כבויה")
    liveRefresh(body, rebuild)
}

// ---- מה חדש ----

internal fun MainActivity.applyStatusRow() {
    ui.removeCallbacks(hideStatus)
    statusRow.visibility = if (Prefs.statusMode(this) == Prefs.STATUS_HIDDEN) View.GONE else View.VISIBLE
    if (Prefs.statusMode(this) == Prefs.STATUS_TIMED) ui.postDelayed(hideStatus, Prefs.statusSeconds(this) * 1000L)
}

internal fun MainActivity.statusModeLabel() = showModeLabel(Prefs.statusMode(this), Prefs.statusSeconds(this), female = true)

internal fun MainActivity.showModeLabel(mode: Int, sec: Int, female: Boolean = false) = when (mode) {
    Prefs.STATUS_HIDDEN -> if (female) "לא מוצגת" else "לא מוצג"
    Prefs.STATUS_TIMED -> "${secLabel(sec)} אחרי פתיחה"
    else -> if (female) "מוצגת קבוע" else "מוצג קבוע"
}

/** "10 שניות" / "דקה" / "1:30 דקות" */
internal fun MainActivity.secLabel(sec: Int) = when {
    sec < 60 -> "$sec שניות"
    sec == 60 -> "דקה"
    sec % 60 == 0 -> "${sec / 60} דקות"
    else -> "%d:%02d דקות".format(sec / 60, sec % 60)
}

internal fun MainActivity.chooseStatusMode(done: () -> Unit) = chooseShowMode("שורת חיוויים", { Prefs.statusMode(this) },
    { Prefs.setStatusMode(this, it) }, { Prefs.statusSeconds(this) }, { Prefs.setStatusSeconds(this, it) }, ::applyStatusRow,
    // מעריכת צופר: הסבר אחד - "שורת החיוויים" ראשון, ומתחתיו "לפי זמן"
    "שורת החיוויים – בתחתית המסך הראשי, או למעלה\n" +
        "\"לפי זמן\" – השורה מוצגת כשפותחים את האפליקציה או נוגעים במסך, ונעלמת אחרי הזמן שבוחרים", female = true, done = done,
    extra = { body, rebuild ->
        // מיקום השורה: למטה (כמו תפריט ניווט) או למעלה (מתחת לכותרת)
        val p = ouiCard()
        // מעריכת צופר: "למעלה" בשורה העליונה, "למטה" בתחתונה
        ouiRow(p, "למעלה", radio = Prefs.statusTop(this)) { Prefs.setStatusTop(this, true); placeStatusRow(); rebuild() }
        ouiDivider(p)
        ouiRow(p, "למטה", radio = !Prefs.statusTop(this)) { Prefs.setStatusTop(this, false); placeStatusRow(); rebuild() }
        ouiAdd(body, p)
        ouiNote(body, "מיקום השורה במסך הראשי")
    })

/** שורת החיוויים: למטה (צמודה לתחתית, קו מעליה) או למעלה (מתחת לכותרת, קו מתחתיה) */
internal fun MainActivity.placeStatusRow() {
    val bar = statusRow as? LinearLayout ?: return
    val root = bar.parent as? LinearLayout ?: return
    val top = Prefs.statusTop(this)
    val line = (0 until bar.childCount).map { bar.getChildAt(it) }.firstOrNull { it !is LinearLayout }
    if (line != null) { bar.removeView(line); bar.addView(line, if (top) bar.childCount else 0) }
    root.removeView(bar)
    if (top) root.addView(bar, 1, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(6) })
    else root.addView(bar, LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(8) })
    window.navigationBarColor = if (top) C.BG else C.BAR
    applyTestFab()
    bar.requestLayout()
}

/** בחירה משותפת (שורת חיוויים, כפתור צף): מוצג קבוע / לא מוצג / לפי זמן - ובלפי זמן כמה שניות, כולל מותאם */
internal fun MainActivity.chooseShowMode(title: String, mode: () -> Int, setMode: (Int) -> Unit, sec: () -> Int, setSec: (Int) -> Unit,
                           apply: () -> Unit, note: String, female: Boolean = false,
                           extra: ((LinearLayout, () -> Unit) -> Unit)? = null, done: () -> Unit) =
    ouiPage(title, onClose = done) { body, rebuild ->
        val c = ouiCard()
        listOf(Prefs.STATUS_ALWAYS to (if (female) "מוצגת קבוע" else "מוצג קבוע"),
            Prefs.STATUS_HIDDEN to (if (female) "לא מוצגת" else "לא מוצג"),
            Prefs.STATUS_TIMED to (if (female) "מוצגת לפי זמן" else "מוצג לפי זמן"))
            .forEachIndexed { i, (m, label) ->
                if (i > 0) ouiDivider(c)
                ouiRow(c, label, radio = mode() == m) { setMode(m); apply(); rebuild() }
            }
        ouiAdd(body, c)
        ouiNote(body, note)
        extra?.invoke(body, rebuild)
        if (mode() == Prefs.STATUS_TIMED) {
            val t = ouiCard()
            t.addView(text("כמה זמן להציג", 16f, C.TEXT).apply { setPadding(dp(18), dp(14), dp(18), dp(4)) })
            val fixed = intArrayOf(5, 10, 15, 30, 60)
            val cur = sec()
            fixed.forEachIndexed { i, s ->
                if (i > 0) ouiDivider(t)
                ouiRow(t, secLabel(s), radio = cur == s) { setSec(s); apply(); rebuild() }
            }
            // מותאם: דקות ושניות בגלגלים (כמו בחירת הזמן של הפיד), עד 10 דקות
            val custom = cur !in fixed
            ouiDivider(t)
            ouiRow(t, "מותאם", if (custom) secLabel(cur) else "", radio = custom) {
                pickTime("זמן מותאם (דקות : שניות)", if (custom) cur else 20, hourCount = 11) { v ->
                    setSec(v.coerceIn(3, 600)); apply(); rebuild() }
            }
            ouiAdd(body, t)
        }
    }

internal fun MainActivity.applyTestFab() {
    ui.removeCallbacks(hideTestFab)
    val mode = Prefs.testFabMode(this)
    testFab.visibility = if (mode == Prefs.STATUS_HIDDEN) View.GONE else View.VISIBLE
    if (mode == Prefs.STATUS_TIMED) ui.postDelayed(hideTestFab, Prefs.testFabSeconds(this) * 1000L)
    // המקום בתחתית נשמר גם כשהכפתור נעלם לפי זמן - שהמסך לא יזוז
    mainCol.setPadding(mainCol.paddingLeft, mainCol.paddingTop, mainCol.paddingRight,
        // מקום לכפתור (56) עם רווח זהה לרווח בין הכרטיסים מעליו ומתחתיו (8 - הרווח שמעל שורת החיוויים)
        if (mode != Prefs.STATUS_HIDDEN) dp(56 + GAP * 2 - if (Prefs.statusTop(this)) 0 else 8) else dp(GAP))
}
