package com.expoxr.limitlight.data

import com.expoxr.limitlight.core.model.WearProtocol
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Handles `/limitlight/refresh` messages sent from the Wear OS app or Tile, triggers a live
 * refresh of all linked AI providers, and pushes the fresh `/limitlight/snapshot` back to the watch.
 */
class PhoneRefreshListenerService : WearableListenerService() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onMessageReceived(messageEvent: MessageEvent) {
        if (messageEvent.path != WearProtocol.REFRESH_PATH) return
        val repo = LimitLightRepository.get(applicationContext)
        serviceScope.launch {
            repo.refreshAll(force = true)
        }
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }
}
