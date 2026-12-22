package com.expoxr.limitlight.wear.complication

import android.app.PendingIntent
import android.content.Intent
import android.graphics.drawable.Icon
import androidx.wear.watchface.complications.data.ComplicationData
import androidx.wear.watchface.complications.data.ComplicationType
import androidx.wear.watchface.complications.data.MonochromaticImage
import androidx.wear.watchface.complications.data.PlainComplicationText
import androidx.wear.watchface.complications.data.RangedValueComplicationData
import androidx.wear.watchface.complications.data.ShortTextComplicationData
import androidx.wear.watchface.complications.datasource.ComplicationRequest
import androidx.wear.watchface.complications.datasource.SuspendingComplicationDataSourceService
import com.expoxr.limitlight.MainActivity
import com.expoxr.limitlight.R
import com.expoxr.limitlight.core.model.ComplicationModel
import com.expoxr.limitlight.core.model.resolveComplicationModel
import com.expoxr.limitlight.wear.data.ComplicationPrefsStore
import com.expoxr.limitlight.wear.data.SnapshotRepository

/**
 * Watch-face complication data source supporting `RANGED_VALUE` (percentage gauge for a chosen
 * provider and window, or auto highest-risk) and `SHORT_TEXT` (compact `%` + `!`/`*` status cue).
 */
class LimitLightComplicationService : SuspendingComplicationDataSourceService() {

    override suspend fun onComplicationRequest(request: ComplicationRequest): ComplicationData? {
        val snapshot = SnapshotRepository.get(applicationContext).current()
        val selection = ComplicationPrefsStore(applicationContext).get(request.complicationInstanceId)
        val model = resolveComplicationModel(
            snapshot = snapshot,
            selection = selection,
            now = System.currentTimeMillis(),
        )
        val tapAction = launchAppIntent(request.complicationInstanceId)
        val icon = MonochromaticImage.Builder(
            Icon.createWithResource(applicationContext, R.drawable.ic_complication_limitlight),
        ).build()

        return when (request.complicationType) {
            ComplicationType.RANGED_VALUE -> buildRangedValue(model, icon, tapAction)
            ComplicationType.SHORT_TEXT -> buildShortText(model, icon, tapAction)
            else -> null
        }
    }

    override fun getPreviewData(type: ComplicationType): ComplicationData? {
        val icon = MonochromaticImage.Builder(
            Icon.createWithResource(applicationContext, R.drawable.ic_complication_limitlight),
        ).build()
        val preview = ComplicationModel(
            shortText = "42%",
            title = "Claude",
            contentDescription = "Claude 5h: 42%",
            rangedValue = 42f,
            level = com.expoxr.limitlight.core.model.Level.NORMAL,
            isStale = false,
            hasData = true,
            colorHex = null,
        )
        return when (type) {
            ComplicationType.RANGED_VALUE -> buildRangedValue(preview, icon, tapAction = null)
            ComplicationType.SHORT_TEXT -> buildShortText(preview, icon, tapAction = null)
            else -> null
        }
    }

    override fun onComplicationDeactivated(complicationInstanceId: Int) {
        ComplicationPrefsStore(applicationContext).remove(complicationInstanceId)
    }

    private fun buildRangedValue(
        model: ComplicationModel,
        icon: MonochromaticImage,
        tapAction: PendingIntent?,
    ): RangedValueComplicationData =
        RangedValueComplicationData.Builder(
            value = model.rangedValue,
            min = 0f,
            max = 100f,
            contentDescription = PlainComplicationText.Builder(model.contentDescription).build(),
        )
            .setText(PlainComplicationText.Builder(model.shortText).build())
            .setTitle(PlainComplicationText.Builder(model.title).build())
            .setMonochromaticImage(icon)
            .setTapAction(tapAction)
            .build()

    private fun buildShortText(
        model: ComplicationModel,
        icon: MonochromaticImage,
        tapAction: PendingIntent?,
    ): ShortTextComplicationData =
        ShortTextComplicationData.Builder(
            text = PlainComplicationText.Builder(model.shortText).build(),
            contentDescription = PlainComplicationText.Builder(model.contentDescription).build(),
        )
            .setTitle(PlainComplicationText.Builder(model.title).build())
            .setMonochromaticImage(icon)
            .setTapAction(tapAction)
            .build()

    private fun launchAppIntent(complicationInstanceId: Int): PendingIntent {
        val intent = Intent(applicationContext, MainActivity::class.java)
        return PendingIntent.getActivity(
            applicationContext,
            complicationInstanceId,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }
}
