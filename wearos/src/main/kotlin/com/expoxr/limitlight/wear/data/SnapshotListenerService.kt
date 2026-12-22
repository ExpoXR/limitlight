package com.expoxr.limitlight.wear.data

import com.expoxr.limitlight.core.model.WearProtocol
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.WearableListenerService

/**
 * Background Wearable Data Layer listener. Receives `/limitlight/snapshot` updates pushed by the
 * phone, persists them atomically to [SnapshotRepository], and refreshes the Tile and watch-face
 * Complications immediately.
 */
class SnapshotListenerService : WearableListenerService() {

    override fun onDataChanged(dataEvents: DataEventBuffer) {
        val repo = SnapshotRepository.get(this)
        var changed = false
        for (event in dataEvents) {
            val item = event.dataItem
            if (item.uri.path != WearProtocol.SNAPSHOT_PATH) continue
            when (event.type) {
                DataEvent.TYPE_CHANGED -> {
                    val json = WearDataSync.extractSnapshotJson(item) ?: continue
                    if (repo.saveJson(json) != null) changed = true
                }
                DataEvent.TYPE_DELETED -> {
                    repo.clear()
                    changed = true
                }
            }
        }
        if (changed) {
            SurfaceUpdater.updateAll(this)
        }
    }
}
