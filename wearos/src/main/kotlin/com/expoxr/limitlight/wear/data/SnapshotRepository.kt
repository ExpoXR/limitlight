package com.expoxr.limitlight.wear.data

import android.content.Context
import com.expoxr.limitlight.core.model.Snapshot
import java.io.File
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Process-wide holder for the watch's cached [Snapshot]. All surfaces (Compose app, ProtoLayout
 * Tile, and watch-face Complications) read from this repository so offline/disconnected views
 * always display the last snapshot with its age.
 */
class SnapshotRepository private constructor(private val store: SnapshotFileStore) {
    private val lock = Any()
    private val _snapshot = MutableStateFlow(store.read())
    val snapshot: StateFlow<Snapshot?> = _snapshot.asStateFlow()

    fun current(): Snapshot? = _snapshot.value

    fun saveJson(rawJson: String): Snapshot? = synchronized(lock) {
        val decoded = store.writeJson(rawJson) ?: return null
        _snapshot.value = decoded
        decoded
    }

    fun reload(): Snapshot? = synchronized(lock) {
        val decoded = store.read()
        _snapshot.value = decoded
        decoded
    }

    fun clear() = synchronized(lock) {
        store.clear()
        _snapshot.value = null
    }

    companion object {
        @Volatile
        private var instance: SnapshotRepository? = null

        fun get(context: Context): SnapshotRepository =
            instance ?: synchronized(this) {
                instance ?: SnapshotRepository(
                    SnapshotFileStore(File(context.applicationContext.filesDir, "limitlight")),
                ).also { instance = it }
            }
    }
}
