package com.expoxr.limitlight.wear.ui

import androidx.compose.foundation.background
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.ProviderEntry
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.Thresholds
import com.expoxr.limitlight.core.model.Window
import com.expoxr.limitlight.core.model.fmtAgo
import com.expoxr.limitlight.core.model.fmtReset
import com.expoxr.limitlight.core.model.hasData
import com.expoxr.limitlight.core.model.level
import com.expoxr.limitlight.core.model.statusText
import com.expoxr.limitlight.core.model.windows
import com.expoxr.limitlight.wear.theme.LocalExpoPalette
import com.expoxr.limitlight.wear.theme.levelColor
import com.expoxr.limitlight.wear.theme.providerColor
import kotlin.math.roundToInt

/**
 * Page 1 of the Watch app: scrollable list of all synced providers with every usage window,
 * progress bar, reset countdown, explicit non-colour status text, and a phone refresh button.
 */
@Composable
fun ProviderListScreen(
    snapshot: Snapshot?,
    nowMs: Long,
    phoneConnected: Boolean,
    refreshing: Boolean,
    refreshMessage: String?,
    onRequestRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalExpoPalette.current
    val listState = rememberTransformingLazyColumnState()
    val entries = snapshot?.providers
        ?.map { it.toEntry() }
        ?.filter { it.state.status != Status.UNLINKED }
        .orEmpty()
    val thresholds = snapshot?.thresholds ?: Thresholds()

    ScreenScaffold(
        scrollState = listState,
        modifier = modifier.fillMaxSize(),
    ) { contentPadding ->
        TransformingLazyColumn(
            state = listState,
            contentPadding = PaddingValues(
                start = 14.dp,
                end = 14.dp,
                top = maxOf(contentPadding.calculateTopPadding(), 26.dp),
                bottom = maxOf(contentPadding.calculateBottomPadding(), 46.dp),
            ),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxSize(),
        ) {
            item(key = "header") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 2.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = "AI Limits",
                        color = palette.text,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center,
                    )
                    val subtitle = when {
                        snapshot == null -> if (phoneConnected) "Waiting for phone" else "Phone unreachable"
                        !phoneConnected -> "Phone offline · ${fmtAgo(snapshot.updatedAt, nowMs)}"
                        else -> "Updated ${fmtAgo(snapshot.updatedAt, nowMs)}"
                    }
                    Text(
                        text = subtitle,
                        color = if (!phoneConnected) palette.warning else palette.muted,
                        fontSize = 10.sp,
                        textAlign = TextAlign.Center,
                    )
                }
            }

            if (entries.isEmpty()) {
                item(key = "empty") {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(palette.surface)
                            .padding(14.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = "No providers synced yet. Open LimitLight on your phone to link an account.",
                            color = palette.muted,
                            fontSize = 11.sp,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            } else {
                items(entries, key = { it.id }) { entry ->
                    ProviderDetailCard(
                        entry = entry,
                        thresholds = thresholds,
                        nowMs = nowMs,
                    )
                }
            }

            item(key = "refresh_button") {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Button(
                        onClick = onRequestRefresh,
                        enabled = !refreshing,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = palette.accent,
                            contentColor = palette.onAccent,
                        ),
                    ) {
                        Text(
                            text = if (refreshing) "Refreshing..." else "Refresh",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                            textAlign = TextAlign.Center,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    if (!refreshMessage.isNullOrBlank()) {
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = refreshMessage,
                            color = palette.muted,
                            fontSize = 10.sp,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ProviderDetailCard(
    entry: ProviderEntry,
    thresholds: Thresholds,
    nowMs: Long,
) {
    val palette = LocalExpoPalette.current
    val state = entry.state
    val dotColor = providerColor(entry.color, palette)
    val statusLine = statusText(state, thresholds, nowMs)
    val isCrit = state.status == Status.CURRENT && state.level(thresholds) == Level.CRIT
    val isStaleOrOff = !state.hasData || state.status == Status.STALE

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(palette.surface)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        // Header: dot + provider name + plan badge.
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(dotColor),
            )
            Text(
                text = entry.name,
                color = palette.text,
                fontSize = 13.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false),
            )
            val plan = state.data?.plan?.takeIf { state.hasData && it.isNotBlank() }
            if (plan != null) {
                Text(
                    text = plan.uppercase(),
                    color = palette.mutedSoft,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        // Explicit non-colour status line (Nearing limit, Critical, Stale, Error, Loading).
        if (statusLine.isNotEmpty()) {
            Text(
                text = statusLine,
                color = if (isCrit) palette.danger else palette.warning,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }

        // Usage windows with progress bars and reset countdowns.
        val windows = state.windows
        if (state.hasData && windows.isNotEmpty()) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .alpha(if (isStaleOrOff) 0.6f else 1f),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                windows.forEach { w ->
                    WindowBarRow(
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
private fun WindowBarRow(
    window: Window,
    providerColorHex: String,
    thresholds: Thresholds,
    nowMs: Long,
) {
    val palette = LocalExpoPalette.current
    val pct = window.pct
    val level = thresholds.level(pct)
    val fillColor = levelColor(level, providerColorHex, palette)
    val fraction = ((pct ?: 0.0).coerceIn(0.0, 100.0) / 100.0).toFloat()

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                text = window.label,
                color = palette.muted,
                fontSize = 10.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(0.30f),
            )
            Box(
                modifier = Modifier
                    .weight(0.45f)
                    .height(6.dp)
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
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.End,
                maxLines = 1,
                modifier = Modifier.weight(0.25f),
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
                fontSize = 9.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
