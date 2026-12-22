package com.expoxr.limitlight.wear.tile

import androidx.wear.protolayout.ResourceBuilders
import androidx.wear.protolayout.TimelineBuilders
import androidx.wear.tiles.RequestBuilders
import androidx.wear.tiles.TileBuilders
import androidx.wear.tiles.TileService
import com.expoxr.limitlight.R
import com.expoxr.limitlight.wear.data.RefreshResult
import com.expoxr.limitlight.wear.data.SnapshotRepository
import com.expoxr.limitlight.wear.data.WearDataSync
import com.google.common.util.concurrent.ListenableFuture
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.guava.future

/**
 * Wear OS Tile showing up to 3 provider usage arcs, status text, and data age from the watch's
 * cached [com.expoxr.limitlight.core.model.Snapshot]. Tapping the Sync chip pings the phone via
 * `MessageClient` (`/limitlight/refresh`).
 */
class LimitLightTileService : TileService() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onTileRequest(
        requestParams: RequestBuilders.TileRequest,
    ): ListenableFuture<TileBuilders.Tile> = serviceScope.future {
        val repo = SnapshotRepository.get(applicationContext)
        var refreshHint: String? = null

        if (requestParams.currentState.lastClickableId == LimitLightTileLayout.CLICK_ID_REFRESH) {
            refreshHint = when (WearDataSync.requestPhoneRefresh(applicationContext)) {
                RefreshResult.Sent -> "Syncing..."
                RefreshResult.PhoneUnreachable -> "Phone offline"
                RefreshResult.Failed -> "Sync failed"
            }
        } else if (repo.current() == null) {
            WearDataSync.pullLatestSnapshot(applicationContext)
        }

        val root = LimitLightTileLayout.buildRoot(
            packageName = applicationContext.packageName,
            snapshot = repo.current(),
            nowMs = System.currentTimeMillis(),
            refreshHint = refreshHint,
        )

        TileBuilders.Tile.Builder()
            .setResourcesVersion(LimitLightTileLayout.RESOURCES_VERSION)
            .setFreshnessIntervalMillis(FRESHNESS_INTERVAL_MS)
            .setTileTimeline(TimelineBuilders.Timeline.fromLayoutElement(root))
            .build()
    }

    override fun onTileResourcesRequest(
        requestParams: RequestBuilders.ResourcesRequest,
    ): ListenableFuture<ResourceBuilders.Resources> = serviceScope.future {
        ResourceBuilders.Resources.Builder()
            .setVersion(LimitLightTileLayout.RESOURCES_VERSION)
            .addIdToImageMapping(
                LimitLightTileLayout.RES_REFRESH_ICON,
                ResourceBuilders.ImageResource.Builder()
                    .setAndroidResourceByResId(
                        ResourceBuilders.AndroidImageResourceByResId.Builder()
                            .setResourceId(R.drawable.ic_refresh)
                            .build(),
                    )
                    .build(),
            )
            .build()
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }

    companion object {
        // Re-evaluate age labels periodically even if no new snapshot arrived from the phone.
        private const val FRESHNESS_INTERVAL_MS = 15 * 60 * 1000L
    }
}
