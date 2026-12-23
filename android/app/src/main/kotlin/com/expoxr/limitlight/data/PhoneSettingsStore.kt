package com.expoxr.limitlight.data

import android.content.Context
import androidx.core.content.edit
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.Thresholds

data class PhoneSettings(
    val theme: Theme = Theme.DARK,
    val warnPct: Int = Thresholds.DEFAULT_WARN,
    val critPct: Int = Thresholds.DEFAULT_CRIT,
    /** Auto-refresh interval in seconds; 0 means manual refresh only. */
    val refreshIntervalSec: Int = 180,
    val autoSyncWatch: Boolean = true,
    val disabledProviders: Set<String> = emptySet(),
) {
    val thresholds: Thresholds get() = Thresholds.sanitized(warnPct, critPct)
}

class PhoneSettingsStore(context: Context) {
    private val prefs = context.applicationContext
        .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun load(): PhoneSettings {
        val theme = if (prefs.getString(KEY_THEME, "dark") == "light") Theme.LIGHT else Theme.DARK
        val warn = prefs.getInt(KEY_WARN, Thresholds.DEFAULT_WARN)
        val crit = prefs.getInt(KEY_CRIT, Thresholds.DEFAULT_CRIT)
        val t = Thresholds.sanitized(warn, crit)
        val interval = prefs.getInt(KEY_REFRESH_SEC, 180).coerceIn(0, 86_400)
        val autoSync = prefs.getBoolean(KEY_AUTO_SYNC, true)
        val disabled = prefs.getStringSet(KEY_DISABLED, emptySet()).orEmpty().toSet()
        return PhoneSettings(
            theme = theme,
            warnPct = t.warn,
            critPct = t.crit,
            refreshIntervalSec = interval,
            autoSyncWatch = autoSync,
            disabledProviders = disabled,
        )
    }

    fun save(settings: PhoneSettings): PhoneSettings {
        val t = settings.thresholds
        val clean = settings.copy(
            warnPct = t.warn,
            critPct = t.crit,
            refreshIntervalSec = settings.refreshIntervalSec.coerceIn(0, 86_400),
        )
        prefs.edit {
            putString(KEY_THEME, if (clean.theme == Theme.LIGHT) "light" else "dark")
            putInt(KEY_WARN, clean.warnPct)
            putInt(KEY_CRIT, clean.critPct)
            putInt(KEY_REFRESH_SEC, clean.refreshIntervalSec)
            putBoolean(KEY_AUTO_SYNC, clean.autoSyncWatch)
            putStringSet(KEY_DISABLED, clean.disabledProviders)
        }
        return clean
    }

    companion object {
        private const val PREFS_NAME = "limitlight_phone_settings"
        private const val KEY_THEME = "theme"
        private const val KEY_WARN = "warn_pct"
        private const val KEY_CRIT = "crit_pct"
        private const val KEY_REFRESH_SEC = "refresh_sec"
        private const val KEY_AUTO_SYNC = "auto_sync_watch"
        private const val KEY_DISABLED = "disabled_providers"
    }
}
