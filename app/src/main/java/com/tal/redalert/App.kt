package com.tal.redalert

import android.app.Application

/** מופעל לפני כל חלק אחר באפליקציה - כך קבצי הנתונים מהשרת זמינים בכל מקום, וקריסות נתפסות */
/** open: צופר חירום 2 (עריכת צופר) יורשת ממנה - אותה הפעלה בדיוק */
open class App : Application() {
    /**
     * האם העדכון האוטומטי המשותף (Updater) מתקין כאן גרסאות. צופר חירום 2 - לא: יש לה עדכון משלה,
     * והמתג "עדכון אוטומטי" שולט בו (כך המתג לא נדרס בכל עדכון)
     */
    open val sharedAutoInstall: Boolean get() = true

    override fun onCreate() {
        super.onCreate()
        Reporter.install(this)   // קריסה - נשמרת ונשלחת לשרת
        DataFiles.init(this)
        Prefs.purgeFalse0612Once(this)
        if (Off.ON) Off.apply(this)   // השבתה זמנית - שום שירות לא רץ   // ההתרעות השגויות מ-6.12.2026 19:03 - פעם אחת
    }
}
