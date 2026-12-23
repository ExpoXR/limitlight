package com.expoxr.limitlight.data

import android.content.Context
import android.os.Build
import com.expoxr.limitlight.core.model.Backoff
import com.expoxr.limitlight.core.model.ErrorCode
import com.expoxr.limitlight.core.model.FetchResult
import com.expoxr.limitlight.core.model.ProviderEntry
import com.expoxr.limitlight.core.model.ProviderState
import com.expoxr.limitlight.core.model.ProviderStates
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.SnapshotProvider
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.widget.LimitLightWidgetProvider
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

sealed interface LinkOutcome {
    data class Linked(val state: ProviderState) : LinkOutcome
    data class Rejected(val message: String, val canSaveAnyway: Boolean) : LinkOutcome
}

data class LimitLightUiState(
    val settings: PhoneSettings = PhoneSettings(),
    val linkedIds: Set<String> = emptySet(),
    val states: Map<String, ProviderState> = emptyMap(),
    val refreshingIds: Set<String> = emptySet(),
    val watches: List<WatchNodeInfo> = emptyList(),
    val watchSyncStatus: String = "No AI accounts linked yet",
    val lastUpdatedAt: Long? = null,
) {
    fun visibleEntries(): List<ProviderEntry> = ProviderRegistry.ALL
        .filter { it.id in linkedIds && it.id !in settings.disabledProviders }
        .map { spec ->
            ProviderEntry(
                id = spec.id,
                name = spec.name,
                color = spec.color,
                state = states[spec.id] ?: ProviderState(Status.LOADING),
            )
        }
}

@Serializable
private data class CachedStore(
    val states: Map<String, ProviderState> = emptyMap(),
    val backoff: Map<String, Backoff.Entry> = emptyMap(),
)

/**
 * Single source of truth on the Android phone: manages encrypted provider credentials, real cloud
 * polling with rate-limit backoff, crash-safe usage caching, settings, and Wear OS snapshot sync.
 */
class LimitLightRepository private constructor(private val appContext: Context) {
    private val secrets = SecureSecretStore(appContext)
    private val settingsStore = PhoneSettingsStore(appContext)
    private val cacheFile = File(File(appContext.filesDir, "limitlight"), "provider-cache.json")
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val backoff = Backoff()
    private val fetchMutex = Mutex()
    private val lastAttemptAt = HashMap<String, Long>()

    private val _uiState = MutableStateFlow(loadInitialState())
    val uiState: StateFlow<LimitLightUiState> = _uiState.asStateFlow()

    private fun loadInitialState(): LimitLightUiState {
        val settings = settingsStore.load()
        val linked = secrets.linkedIds()
        val cached = readCache()
        val now = System.currentTimeMillis()
        backoff.restore(cached.backoff, now)

        val restored = HashMap<String, ProviderState>()
        for (spec in ProviderRegistry.ALL) {
            if (spec.id in linked) {
                val prev = cached.states[spec.id]
                restored[spec.id] = if (prev?.data != null) {
                    ProviderStates.restored(prev)
                } else {
                    ProviderState(Status.LOADING)
                }
            }
        }
        val latestTs = restored.values.mapNotNull { it.dataAt }.maxOrNull()
        return LimitLightUiState(
            settings = settings,
            linkedIds = linked,
            states = restored,
            lastUpdatedAt = latestTs,
            watchSyncStatus = if (linked.isEmpty()) "Link an AI account to start syncing" else "Ready to sync to Wear OS",
        )
    }

    /**
     * Validates and verifies [rawCredential] against the provider's live API before saving.
     * When [forceSave] is true, stores the credential even if the device is currently offline or
     * rate-limited.
     */
    suspend fun linkProvider(
        providerId: String,
        rawCredential: String,
        forceSave: Boolean = false,
    ): LinkOutcome = withContext(Dispatchers.IO) {
        val spec = ProviderRegistry.byId[providerId]
            ?: return@withContext LinkOutcome.Rejected("Unknown provider", canSaveAnyway = false)
        spec.validateInput(rawCredential)?.let { err ->
            return@withContext LinkOutcome.Rejected(err, canSaveAnyway = false)
        }

        val now = System.currentTimeMillis()
        var effectiveCredential = rawCredential.trim()
        val result = ProviderApiClient.fetch(
            providerId = providerId,
            rawCredential = effectiveCredential,
            nowMs = now,
            onCredentialUpdated = { updated -> effectiveCredential = updated },
        )

        when (result) {
            is FetchResult.Success -> {
                secrets.put(providerId, effectiveCredential)
                backoff.reset(providerId)
                val nextState = ProviderStates.succeeded(result, now)
                commitState(providerId, nextState, now, reEnable = true)
                if (_uiState.value.settings.autoSyncWatch) {
                    syncSnapshotToWatch()
                }
                LinkOutcome.Linked(nextState)
            }
            is FetchResult.Failure -> {
                val isTransient = result.error.code == ErrorCode.OFFLINE ||
                    result.error.code == ErrorCode.RATE_LIMITED
                if (forceSave && isTransient) {
                    secrets.put(providerId, effectiveCredential)
                    val errWithRetry = applyBackoffIfNeeded(providerId, result.error, now)
                    val nextState = ProviderStates.failed(null, errWithRetry, now)
                    commitState(providerId, nextState, now, reEnable = true)
                    if (_uiState.value.settings.autoSyncWatch) {
                        syncSnapshotToWatch()
                    }
                    LinkOutcome.Linked(nextState)
                } else {
                    LinkOutcome.Rejected(
                        message = result.error.message,
                        canSaveAnyway = isTransient,
                    )
                }
            }
        }
    }

    suspend fun unlinkProvider(providerId: String) = withContext(Dispatchers.IO) {
        secrets.remove(providerId)
        backoff.reset(providerId)
        lastAttemptAt.remove(providerId)
        val current = _uiState.value
        val nextLinked = current.linkedIds - providerId
        val nextStates = current.states - providerId
        val nextDisabled = current.settings.disabledProviders - providerId
        val nextSettings = settingsStore.save(current.settings.copy(disabledProviders = nextDisabled))
        _uiState.value = current.copy(
            settings = nextSettings,
            linkedIds = nextLinked,
            states = nextStates,
            watchSyncStatus = if (nextLinked.isEmpty()) "All accounts unlinked" else current.watchSyncStatus,
        )
        persistCache(nextStates)
        LimitLightWidgetProvider.updateAll(appContext)
        if (nextSettings.autoSyncWatch) {
            syncSnapshotToWatch()
        }
    }

    suspend fun unlinkAll() = withContext(Dispatchers.IO) {
        secrets.clearAll()
        for (spec in ProviderRegistry.ALL) {
            backoff.reset(spec.id)
            lastAttemptAt.remove(spec.id)
        }
        val nextSettings = settingsStore.save(_uiState.value.settings.copy(disabledProviders = emptySet()))
        _uiState.value = _uiState.value.copy(
            settings = nextSettings,
            linkedIds = emptySet(),
            states = emptyMap(),
            lastUpdatedAt = null,
            watchSyncStatus = "All accounts unlinked",
        )
        persistCache(emptyMap())
        LimitLightWidgetProvider.updateAll(appContext)
        syncSnapshotToWatch()
    }

    suspend fun clearUsageCache() = withContext(Dispatchers.IO) {
        val current = _uiState.value
        val resetStates = current.linkedIds.associateWith { ProviderState(Status.LOADING) }
        for (id in current.linkedIds) {
            backoff.reset(id)
            lastAttemptAt.remove(id)
        }
        _uiState.value = current.copy(states = resetStates, lastUpdatedAt = null)
        persistCache(emptyMap())
        if (current.linkedIds.isNotEmpty()) {
            refreshAll(force = true)
        } else {
            syncSnapshotToWatch()
        }
    }

    suspend fun updateSettings(transform: (PhoneSettings) -> PhoneSettings) = withContext(Dispatchers.IO) {
        val next = settingsStore.save(transform(_uiState.value.settings))
        _uiState.value = _uiState.value.copy(settings = next)
        LimitLightWidgetProvider.updateAll(appContext)
        if (next.autoSyncWatch) {
            syncSnapshotToWatch()
        }
    }

    suspend fun setProviderEnabled(providerId: String, enabled: Boolean) {
        updateSettings { s ->
            val nextDisabled = if (enabled) s.disabledProviders - providerId else s.disabledProviders + providerId
            s.copy(disabledProviders = nextDisabled)
        }
    }

    suspend fun refreshWatches(): List<WatchNodeInfo> = withContext(Dispatchers.IO) {
        val found = PhoneWearSync.findConnectedWatches(appContext)
        _uiState.value = _uiState.value.copy(watches = found)
        found
    }

    suspend fun refreshProvider(providerId: String, force: Boolean = true) = withContext(Dispatchers.IO) {
        fetchSingle(providerId, force)
        if (_uiState.value.settings.autoSyncWatch) {
            syncSnapshotToWatch()
        }
    }

    suspend fun refreshAll(force: Boolean = false) = withContext(Dispatchers.IO) {
        val linked = _uiState.value.linkedIds.toList()
        for (id in linked) {
            if (id in _uiState.value.settings.disabledProviders) continue
            fetchSingle(id, force)
        }
        if (_uiState.value.settings.autoSyncWatch || force) {
            syncSnapshotToWatch()
        }
    }

    suspend fun syncSnapshotToWatch(): PushResult = withContext(Dispatchers.IO) {
        val snapshot = buildCurrentSnapshot()
        val watches = PhoneWearSync.findConnectedWatches(appContext)
        val result = PhoneWearSync.pushSnapshot(appContext, snapshot)
        val statusText = when (result) {
            is PushResult.Sent -> {
                val kb = String.format(java.util.Locale.US, "%.1f KB", result.byteCount / 1024.0)
                if (result.watchCount > 0) {
                    "Synced ($kb) to ${result.watchCount} watch${if (result.watchCount == 1) "" else "es"}"
                } else {
                    "Snapshot ready ($kb) · no watch connected"
                }
            }
            is PushResult.Failed -> result.reason
        }
        _uiState.value = _uiState.value.copy(
            watches = watches,
            watchSyncStatus = statusText,
        )
        result
    }

    fun buildCurrentSnapshot(nowMs: Long = System.currentTimeMillis()): Snapshot {
        val current = _uiState.value
        val s = current.settings
        val providers = current.visibleEntries().map { SnapshotProvider.of(it) }
        val updated = current.lastUpdatedAt ?: nowMs
        return Snapshot(
            updatedAt = updated,
            theme = s.theme,
            warnPct = s.warnPct,
            critPct = s.critPct,
            providers = providers,
        )
    }

    fun buildDiagnostics(): String {
        val st = _uiState.value
        val versionName = runCatching {
            appContext.packageManager.getPackageInfo(appContext.packageName, 0).versionName
        }.getOrDefault("0.6.0")
        return buildString {
            appendLine("LimitLight Android Diagnostics")
            appendLine("App version: $versionName")
            appendLine("Android: ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
            appendLine("Device: ${Build.MANUFACTURER} ${Build.MODEL}")
            appendLine("Theme: ${st.settings.theme.name.lowercase()} | Thresholds: ${st.settings.warnPct}/${st.settings.critPct}")
            appendLine("Refresh interval: ${st.settings.refreshIntervalSec}s | Auto-sync watch: ${st.settings.autoSyncWatch}")
            appendLine("Connected watches: ${st.watches.size} (app ready: ${st.watches.count { it.hasApp }})")
            appendLine("Linked providers (${st.linkedIds.size}):")
            for (spec in ProviderRegistry.ALL) {
                if (spec.id !in st.linkedIds) continue
                val ps = st.states[spec.id]
                val enabled = spec.id !in st.settings.disabledProviders
                val err = ps?.error?.code?.wire ?: "none"
                appendLine("  - ${spec.id}: status=${ps?.status ?: "loading"}, enabled=$enabled, error=$err")
            }
            appendLine("(No API keys, tokens, emails, or personal data included.)")
        }
    }

    private suspend fun fetchSingle(providerId: String, force: Boolean) {
        fetchMutex.withLock {
            val spec = ProviderRegistry.byId[providerId] ?: return
            val now = System.currentTimeMillis()

            // Respect rate-limit backoff even on manual refresh; respect minPollSec on auto refresh.
            val backoffWait = backoff.remaining(providerId, now)
            if (backoffWait > 0L) return
            if (!force) {
                val minSpacing = maxOf(spec.minPollSec * 1000L, backoff.floor(providerId, now))
                val last = lastAttemptAt[providerId] ?: 0L
                if (now - last < minSpacing) return
            }

            val raw = secrets.get(providerId)
            if (raw == null) {
                val err = com.expoxr.limitlight.core.model.ProviderError(
                    ErrorCode.UNAUTHORIZED,
                    "Saved credential unreadable - link again",
                )
                commitState(providerId, ProviderStates.failed(_uiState.value.states[providerId], err, now), now)
                return
            }

            lastAttemptAt[providerId] = now
            _uiState.value = _uiState.value.copy(refreshingIds = _uiState.value.refreshingIds + providerId)

            val result = try {
                ProviderApiClient.fetch(
                    providerId = providerId,
                    rawCredential = raw,
                    nowMs = now,
                    onCredentialUpdated = { updated -> secrets.put(providerId, updated) },
                )
            } finally {
                _uiState.value = _uiState.value.copy(refreshingIds = _uiState.value.refreshingIds - providerId)
            }

            val doneAt = System.currentTimeMillis()
            val prev = _uiState.value.states[providerId]
            val nextState = when (result) {
                is FetchResult.Success -> {
                    backoff.ok(providerId, doneAt)
                    ProviderStates.succeeded(result, doneAt)
                }
                is FetchResult.Failure -> {
                    val err = applyBackoffIfNeeded(providerId, result.error, doneAt)
                    ProviderStates.failed(prev, err, doneAt)
                }
            }
            commitState(providerId, nextState, doneAt)
        }
    }

    private fun applyBackoffIfNeeded(
        providerId: String,
        error: com.expoxr.limitlight.core.model.ProviderError,
        now: Long,
    ): com.expoxr.limitlight.core.model.ProviderError {
        if (error.code != ErrorCode.RATE_LIMITED) return error
        val waitMs = backoff.fail(providerId, error.retryAfterMs, now)
        return error.copy(retryAt = now + waitMs)
    }

    private fun commitState(
        providerId: String,
        state: ProviderState,
        now: Long,
        reEnable: Boolean = false,
    ) {
        val current = _uiState.value
        val nextLinked = secrets.linkedIds()
        val nextStates = current.states + (providerId to state)
        val nextSettings = if (reEnable && providerId in current.settings.disabledProviders) {
            settingsStore.save(current.settings.copy(disabledProviders = current.settings.disabledProviders - providerId))
        } else {
            current.settings
        }
        _uiState.value = current.copy(
            settings = nextSettings,
            linkedIds = nextLinked,
            states = nextStates,
            lastUpdatedAt = now,
        )
        persistCache(nextStates)
        LimitLightWidgetProvider.updateAll(appContext)
    }

    private fun readCache(): CachedStore {
        if (!cacheFile.isFile) return CachedStore()
        return runCatching {
            json.decodeFromString(CachedStore.serializer(), cacheFile.readText(Charsets.UTF_8))
        }.getOrDefault(CachedStore())
    }

    private fun persistCache(states: Map<String, ProviderState>) {
        runCatching {
            cacheFile.parentFile?.mkdirs()
            val payload = CachedStore(states = states, backoff = backoff.snapshot())
            val tmp = File(cacheFile.parentFile, "${cacheFile.name}.tmp")
            tmp.writeText(json.encodeToString(CachedStore.serializer(), payload), Charsets.UTF_8)
            tmp.renameTo(cacheFile)
        }
    }

    companion object {
        @Volatile
        private var instance: LimitLightRepository? = null

        fun get(context: Context): LimitLightRepository =
            instance ?: synchronized(this) {
                instance ?: LimitLightRepository(context.applicationContext).also { instance = it }
            }
    }
}
