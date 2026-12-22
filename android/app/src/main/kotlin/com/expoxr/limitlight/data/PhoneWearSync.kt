package com.expoxr.limitlight.data

import android.content.Context
import androidx.core.content.edit
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.SnapshotCodec
import com.expoxr.limitlight.core.model.WearProtocol
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.wearable.CapabilityClient
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

data class WatchNodeInfo(
    val id: String,
    val displayName: String,
    val isNearby: Boolean,
    val hasApp: Boolean,
)

sealed interface PushResult {
    data class Sent(val byteCount: Int, val watchCount: Int) : PushResult
    data class Failed(val reason: String) : PushResult
}

/**
 * Phone-side Wearable Data Layer publisher. Publishes secret-free [Snapshot] JSON to
 * `/limitlight/snapshot` (`WearProtocol.SNAPSHOT_PATH`) and discovers paired Wear OS nodes.
 */
object PhoneWearSync {
    private const val PREFS_NAME = "limitlight_phone_sync"
    private const val KEY_LAST_SNAPSHOT = "last_snapshot_json"
    private const val KEY_SYNC_NONCE = "syncNonce"

    fun saveLastSnapshot(context: Context, snapshot: Snapshot) {
        val json = SnapshotCodec.encode(snapshot)
        context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit { putString(KEY_LAST_SNAPSHOT, json) }
    }

    fun loadLastSnapshot(context: Context): Snapshot? {
        val raw = context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_LAST_SNAPSHOT, null) ?: return null
        return SnapshotCodec.decode(raw)
    }

    suspend fun findConnectedWatches(context: Context): List<WatchNodeInfo> = withContext(Dispatchers.IO) {
        val app = context.applicationContext
        val capableIds = runCatching {
            Wearable.getCapabilityClient(app)
                .getCapability(WearProtocol.CAPABILITY_WATCH, CapabilityClient.FILTER_REACHABLE)
                .await()
                .nodes
                .map { it.id }
                .toSet()
        }.getOrDefault(emptySet())

        val connected = runCatching {
            Wearable.getNodeClient(app).connectedNodes.await()
        }.getOrDefault(emptyList())

        connected.map { node ->
            WatchNodeInfo(
                id = node.id,
                displayName = node.displayName.ifBlank { node.id },
                isNearby = node.isNearby,
                hasApp = node.id in capableIds,
            )
        }.sortedWith(compareByDescending<WatchNodeInfo> { it.hasApp }.thenByDescending { it.isNearby })
    }

    suspend fun pushSnapshot(context: Context, snapshot: Snapshot): PushResult = withContext(Dispatchers.IO) {
        val app = context.applicationContext
        val json = SnapshotCodec.encode(snapshot)
        val byteCount = json.toByteArray(Charsets.UTF_8).size
        if (byteCount > Snapshot.MAX_BYTES) {
            return@withContext PushResult.Failed("Snapshot too large ($byteCount bytes)")
        }

        saveLastSnapshot(app, snapshot)

        val request = PutDataMapRequest.create(WearProtocol.SNAPSHOT_PATH).apply {
            dataMap.putString(WearProtocol.SNAPSHOT_JSON_KEY, json)
            // Monotonic nonce ensures DataClient emits TYPE_CHANGED even when snapshot values match.
            dataMap.putLong(KEY_SYNC_NONCE, System.nanoTime())
        }.asPutDataRequest().setUrgent()

        runCatching {
            Wearable.getDataClient(app).putDataItem(request).await()
            val watches = findConnectedWatches(app)
            PushResult.Sent(byteCount = byteCount, watchCount = watches.size)
        }.getOrElse { err ->
            val msg = if (err is ApiException && err.statusCode == CommonStatusCodes.API_NOT_CONNECTED) {
                "Wearable API unavailable on this emulator (requires Google Play / Wear OS companion on phone)"
            } else {
                err.localizedMessage ?: "Wearable DataClient unavailable"
            }
            PushResult.Failed(msg)
        }
    }
}
