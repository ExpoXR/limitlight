package com.expoxr.limitlight

import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.ProviderEntry
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.Thresholds
import com.expoxr.limitlight.core.model.Window
import com.expoxr.limitlight.core.model.fmtAgo
import com.expoxr.limitlight.core.model.fmtReset
import com.expoxr.limitlight.core.model.hasData
import com.expoxr.limitlight.core.model.level
import com.expoxr.limitlight.core.model.statusText
import com.expoxr.limitlight.core.model.windows
import com.expoxr.limitlight.data.DemoScenario
import com.expoxr.limitlight.data.PhoneWearSync
import com.expoxr.limitlight.data.PushResult
import com.expoxr.limitlight.data.SampleSnapshots
import com.expoxr.limitlight.data.WatchNodeInfo
import com.expoxr.limitlight.theme.LimitLightPhoneTheme
import com.expoxr.limitlight.theme.LocalPhonePalette
import com.expoxr.limitlight.theme.phoneLevelColor
import com.expoxr.limitlight.theme.phoneProviderColor
import java.util.Locale
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
        )
        setContent {
            LimitLightPhoneApp(
                onThemeChanged = { isDark ->
                    val style = if (isDark) {
                        SystemBarStyle.dark(AndroidColor.TRANSPARENT)
                    } else {
                        SystemBarStyle.light(AndroidColor.TRANSPARENT, AndroidColor.TRANSPARENT)
                    }
                    enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
                },
            )
        }
    }
}

@Composable
fun LimitLightPhoneApp(
    onThemeChanged: (Boolean) -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }
    var theme by remember { mutableStateOf(Theme.DARK) }
    var scenario by remember { mutableStateOf(DemoScenario.NORMAL) }
    var snapshot by remember {
        mutableStateOf(
            PhoneWearSync.loadLastSnapshot(context)
                ?: SampleSnapshots.create(DemoScenario.NORMAL, Theme.DARK, nowMs),
        )
    }
    var watches by remember { mutableStateOf<List<WatchNodeInfo>>(emptyList()) }
    var syncing by remember { mutableStateOf(false) }
    var syncStatus by remember { mutableStateOf("Ready to sync to Wear OS") }

    fun pushToWatch(target: Snapshot) {
        if (syncing) return
        syncing = true
        scope.launch {
            watches = PhoneWearSync.findConnectedWatches(context)
            val result = PhoneWearSync.pushSnapshot(context, target)
            syncStatus = when (result) {
                is PushResult.Sent -> {
                    val kb = String.format(Locale.US, "%.1f KB", result.byteCount / 1024.0)
                    if (result.watchCount > 0) {
                        "Synced ($kb) to ${result.watchCount} watch${if (result.watchCount == 1) "" else "es"}"
                    } else {
                        "Queued ($kb) · pair a Wear OS watch to deliver"
                    }
                }
                is PushResult.Failed -> "Sync failed: ${result.reason}"
            }
            syncing = false
        }
    }

    LaunchedEffect(theme) {
        onThemeChanged(theme == Theme.DARK)
    }

    LaunchedEffect(Unit) {
        theme = snapshot.theme
        watches = PhoneWearSync.findConnectedWatches(context)
        PhoneWearSync.saveLastSnapshot(context, snapshot)
        while (true) {
            delay(30_000L)
            nowMs = System.currentTimeMillis()
        }
    }

    LimitLightPhoneTheme(theme = theme) {
        val palette = LocalPhonePalette.current
        val entries = snapshot.providers
            .map { it.toEntry() }
            .filter { it.state.status != Status.UNLINKED }

        Scaffold(
            containerColor = palette.page,
        ) { innerPadding ->
            LazyColumn(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item(key = "header") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "LimitLight",
                                color = palette.signature,
                                fontSize = 24.sp,
                                fontWeight = FontWeight.Bold,
                            )
                            Text(
                                text = "AI usage companion · Updated ${fmtAgo(snapshot.updatedAt, nowMs)}",
                                color = palette.muted,
                                fontSize = 12.sp,
                            )
                        }
                        OutlinedButton(
                            onClick = {
                                val nextTheme = if (theme == Theme.DARK) Theme.LIGHT else Theme.DARK
                                theme = nextTheme
                                val updated = snapshot.copy(theme = nextTheme, updatedAt = System.currentTimeMillis())
                                snapshot = updated
                                nowMs = updated.updatedAt
                                PhoneWearSync.saveLastSnapshot(context, updated)
                            },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                        ) {
                            Text(
                                text = if (theme == Theme.DARK) "Light" else "Dark",
                                color = palette.text,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }

                item(key = "watch_sync_card") {
                    WatchSyncCard(
                        watches = watches,
                        syncing = syncing,
                        syncStatus = syncStatus,
                        onSyncNow = {
                            val fresh = snapshot.copy(updatedAt = System.currentTimeMillis())
                            snapshot = fresh
                            nowMs = fresh.updatedAt
                            pushToWatch(fresh)
                        },
                        onCheckWatches = {
                            scope.launch {
                                watches = PhoneWearSync.findConnectedWatches(context)
                                syncStatus = if (watches.isEmpty()) {
                                    "No paired Wear OS watch detected"
                                } else {
                                    "Connected: ${watches.joinToString { it.displayName }}"
                                }
                            }
                        },
                    )
                }

                item(key = "scenario_bar") {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = "Test Scenarios (feeds Phone & Watch)",
                            color = palette.muted,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            DemoScenario.entries.forEach { item ->
                                val selected = scenario == item
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(ExpoTokens.radius.dp))
                                        .background(if (selected) palette.accent else palette.surface)
                                        .border(
                                            width = 1.dp,
                                            color = if (selected) palette.accent else palette.surfaceStrong,
                                            shape = RoundedCornerShape(ExpoTokens.radius.dp),
                                        )
                                        .clickable {
                                            scenario = item
                                            val now = System.currentTimeMillis()
                                            val next = SampleSnapshots.create(item, theme, now)
                                            snapshot = next
                                            nowMs = now
                                            pushToWatch(next)
                                        }
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                ) {
                                    Text(
                                        text = item.label,
                                        color = if (selected) palette.onAccent else palette.text,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                }
                            }
                        }
                    }
                }

                if (entries.isEmpty()) {
                    item(key = "empty_providers") {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(palette.surface)
                                .padding(20.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = "No providers in this snapshot. Choose another scenario above or sync to test the Wear OS empty state.",
                                color = palette.muted,
                                fontSize = 13.sp,
                                textAlign = TextAlign.Center,
                            )
                        }
                    }
                } else {
                    items(entries, key = { it.id }) { entry ->
                        PhoneProviderCard(
                            entry = entry,
                            thresholds = snapshot.thresholds,
                            nowMs = nowMs,
                            onAdjustPct = { delta ->
                                val now = System.currentTimeMillis()
                                val updated = SampleSnapshots.adjustProviderPct(snapshot, entry.id, delta, now)
                                snapshot = updated
                                nowMs = now
                                PhoneWearSync.saveLastSnapshot(context, updated)
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun WatchSyncCard(
    watches: List<WatchNodeInfo>,
    syncing: Boolean,
    syncStatus: String,
    onSyncNow: () -> Unit,
    onCheckWatches: () -> Unit,
) {
    val palette = LocalPhonePalette.current
    val watchSummary = when {
        watches.isEmpty() -> "No Wear OS watch paired"
        else -> watches.joinToString(", ") { w ->
            val tag = if (w.hasApp) "LimitLight ready" else "app not detected"
            "${w.displayName} ($tag)"
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(palette.surface)
            .border(1.dp, palette.surfaceStrong, RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(if (watches.isNotEmpty()) palette.success else palette.warning),
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "Wear OS Companion Sync",
                    color = palette.text,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = watchSummary,
                    color = palette.muted,
                    fontSize = 12.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Button(
                onClick = onSyncNow,
                enabled = !syncing,
                modifier = Modifier.weight(1f),
                colors = ButtonDefaults.buttonColors(
                    containerColor = palette.accent,
                    contentColor = palette.onAccent,
                ),
            ) {
                Text(
                    text = if (syncing) "Syncing..." else "Sync to Watch",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            OutlinedButton(
                onClick = onCheckWatches,
                enabled = !syncing,
            ) {
                Text(
                    text = "Check",
                    color = palette.text,
                    fontSize = 13.sp,
                )
            }
        }

        Text(
            text = syncStatus,
            color = palette.mutedSoft,
            fontSize = 11.sp,
        )
    }
}

@Composable
private fun PhoneProviderCard(
    entry: ProviderEntry,
    thresholds: Thresholds,
    nowMs: Long,
    onAdjustPct: (Double) -> Unit,
) {
    val palette = LocalPhonePalette.current
    val state = entry.state
    val dotColor = phoneProviderColor(entry.color, palette)
    val statusLine = statusText(state, thresholds, nowMs)
    val isCrit = state.status == Status.CURRENT && state.level(thresholds) == Level.CRIT
    val isStaleOrOff = !state.hasData || state.status == Status.STALE

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(palette.surface)
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(dotColor),
            )
            Text(
                text = entry.name,
                color = palette.text,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val plan = state.data?.plan?.takeIf { state.hasData && it.isNotBlank() }
            if (plan != null) {
                Text(
                    text = plan.uppercase(),
                    color = palette.mutedSoft,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            if (state.hasData) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    SmallStepChip("-10%") { onAdjustPct(-10.0) }
                    SmallStepChip("+10%") { onAdjustPct(10.0) }
                }
            }
        }

        if (statusLine.isNotEmpty()) {
            Text(
                text = statusLine,
                color = if (isCrit) palette.danger else palette.warning,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }

        val windows = state.windows
        if (state.hasData && windows.isNotEmpty()) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .alpha(if (isStaleOrOff) 0.65f else 1f),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                windows.forEach { w ->
                    PhoneWindowRow(
                        window = w,
                        providerColorHex = entry.color,
                        thresholds = thresholds,
                        nowMs = nowMs,
                    )
                }
            }
        }
    }
}

@Composable
private fun SmallStepChip(label: String, onClick: () -> Unit) {
    val palette = LocalPhonePalette.current
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(palette.surfaceStrong)
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 4.dp),
    ) {
        Text(
            text = label,
            color = palette.text,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun PhoneWindowRow(
    window: Window,
    providerColorHex: String,
    thresholds: Thresholds,
    nowMs: Long,
) {
    val palette = LocalPhonePalette.current
    val pct = window.pct
    val level = thresholds.level(pct)
    val fillColor = phoneLevelColor(level, providerColorHex, palette)
    val fraction = ((pct ?: 0.0).coerceIn(0.0, 100.0) / 100.0).toFloat()

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = window.label,
                color = palette.muted,
                fontSize = 12.sp,
                modifier = Modifier.weight(0.24f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .weight(0.56f)
                    .height(8.dp)
                    .clip(RoundedCornerShape(ExpoTokens.radius.dp))
                    .background(palette.surfaceStrong),
            ) {
                if (fraction > 0f) {
                    Box(
                        modifier = Modifier
                            .fillMaxHeight()
                            .fillMaxWidth(fraction)
                            .clip(RoundedCornerShape(ExpoTokens.radius.dp))
                            .background(fillColor),
                    )
                }
            }
            Text(
                text = pct?.let { "${it.roundToInt()}%" } ?: "--",
                color = when (level) {
                    Level.CRIT -> palette.danger
                    Level.WARN -> palette.warning
                    Level.NORMAL -> palette.text
                },
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.End,
                modifier = Modifier.weight(0.20f),
            )
        }

        val meta = listOfNotNull(
            window.note?.takeIf { it.isNotBlank() },
            fmtReset(window.resetsAt, nowMs).takeIf { it.isNotEmpty() },
        ).joinToString(" · ")
        if (meta.isNotEmpty()) {
            Spacer(modifier = Modifier.height(1.dp))
            Text(
                text = meta,
                color = palette.mutedSoft,
                fontSize = 11.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
