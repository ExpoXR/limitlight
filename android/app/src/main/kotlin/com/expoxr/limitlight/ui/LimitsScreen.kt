package com.expoxr.limitlight.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.ProviderEntry
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.Thresholds
import com.expoxr.limitlight.core.model.Window
import com.expoxr.limitlight.core.model.fmtAgo
import com.expoxr.limitlight.core.model.fmtReset
import com.expoxr.limitlight.core.model.hasData
import com.expoxr.limitlight.core.model.level
import com.expoxr.limitlight.core.model.statusText
import com.expoxr.limitlight.core.model.windows
import com.expoxr.limitlight.data.LimitLightUiState
import com.expoxr.limitlight.theme.LocalPhonePalette
import com.expoxr.limitlight.theme.phoneLevelColor
import com.expoxr.limitlight.theme.phoneProviderColor
import kotlin.math.roundToInt

@Composable
fun LimitsScreen(
    uiState: LimitLightUiState,
    nowMs: Long,
    onRefreshAll: () -> Unit,
    onRefreshProvider: (String) -> Unit,
    onSyncWatch: () -> Unit,
    onGoToAddAi: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalPhonePalette.current
    val entries = uiState.visibleEntries()
    val anyRefreshing = uiState.refreshingIds.isNotEmpty()
    val thresholds = uiState.settings.thresholds

    LazyColumn(
        modifier = modifier.fillMaxSize(),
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
                    val subtitle = when {
                        uiState.linkedIds.isEmpty() -> "No AI accounts linked"
                        uiState.lastUpdatedAt != null -> "Updated ${fmtAgo(uiState.lastUpdatedAt, nowMs)}"
                        else -> "Waiting for first check"
                    }
                    Text(
                        text = subtitle,
                        color = palette.muted,
                        fontSize = 12.sp,
                    )
                }

                if (uiState.linkedIds.isNotEmpty()) {
                    OutlinedButton(
                        onClick = onRefreshAll,
                        enabled = !anyRefreshing,
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                    ) {
                        Text(
                            text = if (anyRefreshing) "Updating..." else "Refresh",
                            color = palette.text,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        }

        if (uiState.watches.isNotEmpty()) {
            item(key = "watch_banner") {
                WatchStatusStrip(
                    uiState = uiState,
                    onSyncWatch = onSyncWatch,
                )
            }
        }

        if (uiState.linkedIds.isEmpty()) {
            item(key = "empty_home") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(16.dp))
                        .background(palette.surface)
                        .border(1.dp, palette.surfaceStrong, RoundedCornerShape(16.dp))
                        .padding(horizontal = 20.dp, vertical = 28.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Text(
                        text = "No AI accounts linked yet",
                        color = palette.text,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center,
                    )
                    Text(
                        text = "Link OpenRouter, Claude, Codex, GitHub Copilot, Cursor, or Gemini CLI to watch your real usage limits on your phone and Wear OS watch.",
                        color = palette.muted,
                        fontSize = 13.sp,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Button(
                        onClick = onGoToAddAi,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = palette.accent,
                            contentColor = palette.onAccent,
                        ),
                    ) {
                        Text(
                            text = "Add your first AI",
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                    Text(
                        text = "Keys are encrypted on-device with Android Keystore and sent only to each provider.",
                        color = palette.mutedSoft,
                        fontSize = 11.sp,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        } else if (entries.isEmpty()) {
            item(key = "all_hidden") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(palette.surface)
                        .padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = "All linked providers are hidden",
                        color = palette.text,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    OutlinedButton(onClick = onGoToAddAi) {
                        Text("Manage AI accounts", color = palette.text)
                    }
                }
            }
        } else {
            items(entries, key = { it.id }) { entry ->
                ProviderUsageCard(
                    entry = entry,
                    thresholds = thresholds,
                    nowMs = nowMs,
                    refreshing = entry.id in uiState.refreshingIds,
                    onRefresh = { onRefreshProvider(entry.id) },
                )
            }
        }
    }
}

@Composable
private fun WatchStatusStrip(
    uiState: LimitLightUiState,
    onSyncWatch: () -> Unit,
) {
    val palette = LocalPhonePalette.current
    val hasWatch = uiState.watches.isNotEmpty()
    val watchTitle = if (hasWatch) {
        uiState.watches.joinToString(", ") { w ->
            if (w.hasApp) "${w.displayName} · Ready" else "${w.displayName} · Install watch app"
        }
    } else {
        "No Wear OS watch connected"
    }

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(palette.surface)
            .border(1.dp, palette.surfaceStrong, RoundedCornerShape(14.dp))
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            modifier = Modifier
                .size(10.dp)
                .clip(CircleShape)
                .background(if (hasWatch) palette.success else palette.mutedSoft),
        )
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = watchTitle,
                color = palette.text,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = uiState.watchSyncStatus,
                color = palette.mutedSoft,
                fontSize = 11.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(ExpoTokens.radius.dp))
                .background(palette.surfaceStrong)
                .clickable(onClick = onSyncWatch)
                .padding(horizontal = 10.dp, vertical = 6.dp),
        ) {
            Text(
                text = "Sync",
                color = palette.text,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}

@Composable
private fun ProviderUsageCard(
    entry: ProviderEntry,
    thresholds: Thresholds,
    nowMs: Long,
    refreshing: Boolean,
    onRefresh: () -> Unit,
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
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(palette.surfaceStrong)
                    .clickable(enabled = !refreshing, onClick = onRefresh)
                    .padding(horizontal = 8.dp, vertical = 4.dp),
            ) {
                Text(
                    text = if (refreshing) "..." else "Check",
                    color = palette.text,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                )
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
                    WindowUsageRow(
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
private fun WindowUsageRow(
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
