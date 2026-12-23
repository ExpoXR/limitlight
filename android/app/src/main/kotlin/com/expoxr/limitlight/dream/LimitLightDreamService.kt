package com.expoxr.limitlight.dream

import android.service.dreams.DreamService
import android.view.View
import android.widget.TextView
import com.expoxr.limitlight.R
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.fmtAgo
import com.expoxr.limitlight.core.model.riskOrder
import com.expoxr.limitlight.core.model.sessionWindow
import com.expoxr.limitlight.data.LimitLightRepository
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Android Screensaver (`DreamService`) displaying an OLED-friendly clock, concentric AI usage
 * rings, and linked provider percentages while the device is docked or charging.
 */
class LimitLightDreamService : DreamService() {
    private var dreamScope: CoroutineScope? = null
    private var containerView: View? = null
    private var ringsView: DreamRingsView? = null
    private var summaryView: TextView? = null
    private var updatedView: TextView? = null
    private var driftStep = 0

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        isInteractive = false
        isFullscreen = true
        isScreenBright = false
        setContentView(R.layout.dream_limitlight)
        containerView = findViewById(R.id.dream_container)
        ringsView = findViewById(R.id.dream_rings)
        summaryView = findViewById(R.id.dream_summary)
        updatedView = findViewById(R.id.dream_updated)
    }

    override fun onDreamingStarted() {
        super.onDreamingStarted()
        val repo = LimitLightRepository.get(applicationContext)
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        dreamScope = scope

        scope.launch {
            repo.uiState.collect {
                renderSnapshot(repo.buildCurrentSnapshot())
            }
        }

        // Gentle anti-burn-in pixel shift + periodic live refresh while charging.
        scope.launch {
            while (true) {
                if (repo.uiState.value.linkedIds.isNotEmpty()) {
                    repo.refreshAll(force = false)
                }
                renderSnapshot(repo.buildCurrentSnapshot())
                delay(60_000L)
                applyBurnInShift()
            }
        }
    }

    override fun onDreamingStopped() {
        dreamScope?.cancel()
        dreamScope = null
        super.onDreamingStopped()
    }

    override fun onDetachedFromWindow() {
        dreamScope?.cancel()
        dreamScope = null
        super.onDetachedFromWindow()
    }

    private fun renderSnapshot(snapshot: Snapshot) {
        val now = System.currentTimeMillis()
        ringsView?.render(snapshot, now)

        val entries = riskOrder(
            snapshot.providers
                .map { it.toEntry() }
                .filter { it.state.status != Status.UNLINKED },
        )
        if (entries.isEmpty()) {
            summaryView?.text = getString(R.string.dream_empty_summary)
            updatedView?.text = getString(R.string.app_name)
        } else {
            val lines = entries.take(4).joinToString("   ·   ") { entry ->
                val pct = entry.state.sessionWindow?.pct
                val pctText = pct?.let { "${it.roundToInt()}%" } ?: "--"
                "${entry.name} $pctText"
            }
            summaryView?.text = lines
            updatedView?.text = getString(R.string.dream_updated_fmt, fmtAgo(snapshot.updatedAt, now))
        }
    }

    private fun applyBurnInShift() {
        val v = containerView ?: return
        val d = resources.displayMetrics.density
        val offsets = arrayOf(
            0f to 0f,
            10f to -8f,
            -10f to 8f,
            8f to 10f,
            -8f to -10f,
        )
        driftStep = (driftStep + 1) % offsets.size
        val (dx, dy) = offsets[driftStep]
        v.animate().translationX(dx * d).translationY(dy * d).setDuration(800L).start()
    }
}
