package com.expoxr.limitlight.wear.data

import android.content.Context
import android.net.Uri
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.SnapshotCodec
import com.expoxr.limitlight.core.model.WearProtocol
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataItem
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.PutDataRequest
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

sealed interface RefreshResult {
    data object Sent : RefreshResult
    data object PhoneUnreachable : RefreshResult
    data object Failed : RefreshResult
}

/**
 * Wearable Data Layer client operations. The watch never accesses the internet; all data travels
 * exclusively between the paired phone and watch over Play Services Wearable.
 */
object WearDataSync {

    /**
     * Extracts the UTF-8 snapshot JSON from a [DataItem]. Accepts either a `DataMap` with key
     * [WearProtocol.SNAPSHOT_JSON_KEY] or raw UTF-8 JSON bytes in `dataItem.data`, enforcing
     * [Snapshot.MAX_BYTES].
     */
    fun extractSnapshotJson(dataItem: DataItem): String? {
        val fromMap = runCatching {
            DataMapItem.fromDataItem(dataItem).dataMap.getString(WearProtocol.SNAPSHOT_JSON_KEY)
        }.getOrNull()
        if (fromMap != null) {
            return fromMap.takeIf { it.toByteArray(Charsets.UTF_8).size <= Snapshot.MAX_BYTES }
        }
        val raw = dataItem.data ?: return null
        if (raw.isEmpty() || raw.size > Snapshot.MAX_BYTES) return null
        val text = raw.toString(Charsets.UTF_8).trim()
        return text.takeIf { it.startsWith("{") }
    }

    /**
     * Hydrates the local cache from any existing `/limitlight/snapshot` DataItem already synced
     * by the phone (useful right after install or app launch).
     */
    suspend fun pullLatestSnapshot(context: Context): Snapshot? = withContext(Dispatchers.IO) {
        val app = context.applicationContext
        val uri = Uri.Builder()
            .scheme(PutDataRequest.WEAR_URI_SCHEME)
            .authority("*")
            .path(WearProtocol.SNAPSHOT_PATH)
            .build()

        val buffer = runCatching {
            Wearable.getDataClient(app).getDataItems(uri, DataClient.FILTER_LITERAL).await()
        }.getOrNull() ?: return@withContext SnapshotRepository.get(app).current()

        var bestJson: String? = null
        var bestUpdatedAt = Long.MIN_VALUE
        try {
            for (item in buffer) {
                val json = extractSnapshotJson(item) ?: continue
                val parsed = SnapshotCodec.decode(json) ?: continue
                if (parsed.updatedAt >= bestUpdatedAt) {
                    bestUpdatedAt = parsed.updatedAt
                    bestJson = json
                }
            }
        } finally {
            buffer.release()
        }

        val repo = SnapshotRepository.get(app)
        if (bestJson != null) {
            val existing = repo.current()
            if (existing == null || bestUpdatedAt >= existing.updatedAt) {
                val saved = repo.saveJson(bestJson)
                if (saved != null) SurfaceUpdater.updateAll(app)
                return@withContext saved
            }
        }
        repo.current()
    }

    /** Returns true when at least one phone node is reachable right now. */
    suspend fun isPhoneConnected(context: Context): Boolean = withContext(Dispatchers.IO) {
        findPhoneNodeIds(context).isNotEmpty()
    }

    /** Sends a `/limitlight/refresh` ping to the phone over `MessageClient`. */
    suspend fun requestPhoneRefresh(context: Context): RefreshResult = withContext(Dispatchers.IO) {
        val app = context.applicationContext
        val nodeIds = findPhoneNodeIds(app)
        if (nodeIds.isEmpty()) return@withContext RefreshResult.PhoneUnreachable

        val client = Wearable.getMessageClient(app)
        var sentAny = false
        for (nodeId in nodeIds) {
            val ok = runCatching {
                client.sendMessage(nodeId, WearProtocol.REFRESH_PATH, ByteArray(0)).await()
                true
            }.getOrDefault(false)
            if (ok) sentAny = true
        }
        if (sentAny) RefreshResult.Sent else RefreshResult.Failed
    }

    private suspend fun findPhoneNodeIds(context: Context): List<String> {
        val app = context.applicationContext
        val capable = runCatching {
            Wearable.getCapabilityClient(app)
                .getCapability(WearProtocol.CAPABILITY_PHONE, CapabilityClient.FILTER_REACHABLE)
                .await()
                .nodes
                .filter { it.id.isNotBlank() }
                .sortedByDescending { it.isNearby }
                .map { it.id }
        }.getOrDefault(emptyList())
        if (capable.isNotEmpty()) return capable

        // Fallback when capability hasn't propagated yet: ping directly connected nodes.
        return runCatching {
            Wearable.getNodeClient(app).connectedNodes.await().map { it.id }
        }.getOrDefault(emptyList())
    }
}
