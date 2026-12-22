package com.expoxr.limitlight.wear.data

import android.content.ComponentName
import android.content.Context
import androidx.wear.tiles.TileService
import androidx.wear.watchface.complications.datasource.ComplicationDataSourceUpdateRequester
import com.expoxr.limitlight.wear.complication.LimitLightComplicationService
import com.expoxr.limitlight.wear.tile.LimitLightTileService

/** Requests immediate redraws of the LimitLight Tile and watch-face Complications. */
object SurfaceUpdater {
    fun updateAll(context: Context) {
        val app = context.applicationContext
        runCatching {
            TileService.getUpdater(app).requestUpdate(LimitLightTileService::class.java)
        }
        runCatching {
            complicationRequester(app).requestUpdateAll()
        }
    }

    fun updateComplication(context: Context, complicationInstanceId: Int) {
        val app = context.applicationContext
        runCatching {
            complicationRequester(app).requestUpdate(complicationInstanceId)
        }
    }

    private fun complicationRequester(context: Context): ComplicationDataSourceUpdateRequester =
        ComplicationDataSourceUpdateRequester.create(
            context = context,
            complicationDataSourceComponent = ComponentName(context, LimitLightComplicationService::class.java),
        )
}
