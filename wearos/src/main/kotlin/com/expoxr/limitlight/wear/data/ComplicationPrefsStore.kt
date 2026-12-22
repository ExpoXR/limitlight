package com.expoxr.limitlight.wear.data

import android.content.Context
import android.content.SharedPreferences
import androidx.core.content.edit
import com.expoxr.limitlight.core.model.ComplicationSelection

/**
 * Persists per-slot complication choices (`complicationInstanceId` -> provider/window selection)
 * inside app-private preferences (excluded from cloud backup by `data_extraction_rules.xml`).
 */
class ComplicationPrefsStore(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun get(complicationInstanceId: Int): ComplicationSelection {
        val providerId = prefs.getString(providerKey(complicationInstanceId), null)
        val windowLabel = prefs.getString(windowKey(complicationInstanceId), null)
        return ComplicationSelection(providerId = providerId, windowLabel = windowLabel)
    }

    fun set(complicationInstanceId: Int, selection: ComplicationSelection) {
        prefs.edit {
            if (selection.isAuto) {
                remove(providerKey(complicationInstanceId))
                remove(windowKey(complicationInstanceId))
            } else {
                putString(providerKey(complicationInstanceId), selection.providerId)
                if (selection.windowLabel.isNullOrBlank()) {
                    remove(windowKey(complicationInstanceId))
                } else {
                    putString(windowKey(complicationInstanceId), selection.windowLabel)
                }
            }
        }
    }

    fun remove(complicationInstanceId: Int) {
        prefs.edit {
            remove(providerKey(complicationInstanceId))
            remove(windowKey(complicationInstanceId))
        }
    }

    private fun providerKey(id: Int) = "comp_${id}_provider"
    private fun windowKey(id: Int) = "comp_${id}_window"

    companion object {
        private const val PREFS_NAME = "limitlight_complications"
    }
}
