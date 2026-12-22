package com.expoxr.limitlight

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.expoxr.limitlight.wear.data.RefreshResult
import com.expoxr.limitlight.wear.data.SnapshotRepository
import com.expoxr.limitlight.wear.data.WearDataSync
import com.expoxr.limitlight.wear.ui.LimitLightWearApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val activityScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var phoneConnected by mutableStateOf(true)
    private var refreshing by mutableStateOf(false)
    private var refreshMessage by mutableStateOf<String?>(null)
    private var feedbackJob: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val repo = SnapshotRepository.get(this)

        setContent {
            val snapshot by repo.snapshot.collectAsState()
            var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }

            // Keep reset countdowns and "Updated Xm ago" fresh while the app is open.
            LaunchedEffect(Unit) {
                while (true) {
                    delay(30_000L)
                    nowMs = System.currentTimeMillis()
                }
            }

            LimitLightWearApp(
                snapshot = snapshot,
                nowMs = nowMs,
                phoneConnected = phoneConnected,
                refreshing = refreshing,
                refreshMessage = refreshMessage,
                onRequestRefresh = ::requestRefresh,
            )
        }
    }

    override fun onStart() {
        super.onStart()
        activityScope.launch {
            kotlinx.coroutines.withContext(Dispatchers.IO) {
                SnapshotRepository.get(applicationContext).reload()
            }
            WearDataSync.pullLatestSnapshot(applicationContext)
            phoneConnected = WearDataSync.isPhoneConnected(applicationContext)
        }
    }

    override fun onDestroy() {
        activityScope.cancel()
        super.onDestroy()
    }

    private fun requestRefresh() {
        if (refreshing) return
        refreshing = true
        feedbackJob?.cancel()
        refreshMessage = null
        feedbackJob = activityScope.launch {
            val result = WearDataSync.requestPhoneRefresh(applicationContext)
            phoneConnected = result != RefreshResult.PhoneUnreachable
            refreshing = false
            refreshMessage = when (result) {
                RefreshResult.Sent -> "Refresh requested"
                RefreshResult.PhoneUnreachable -> "Phone unreachable"
                RefreshResult.Failed -> "Refresh failed"
            }
            delay(4_000L)
            refreshMessage = null
        }
    }
}
