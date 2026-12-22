package com.expoxr.limitlight.wear.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.Text
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.RingSlot
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.fmtAgo
import com.expoxr.limitlight.core.model.fmtReset
import com.expoxr.limitlight.core.model.highestRisk
import com.expoxr.limitlight.core.model.levelText
import com.expoxr.limitlight.core.model.parseHexColor
import com.expoxr.limitlight.core.model.selectTileRings
import com.expoxr.limitlight.core.model.sessionWindow
import com.expoxr.limitlight.core.model.windows
import com.expoxr.limitlight.wear.theme.LocalExpoPalette
import com.expoxr.limitlight.wear.theme.isReducedMotionEnabled
import com.expoxr.limitlight.wear.theme.levelColor
import kotlin.math.roundToInt

/**
 * Page 0 of the Watch app: concentric progress rings for up to 3 top providers around the round
 * watch display, with the highest-risk percentage, non-colour status text, and data age centered.
 * Tapping the center requests a refresh from the phone.
 */
@Composable
fun ConcentricRingsScreen(
    snapshot: Snapshot?,
    nowMs: Long,
    phoneConnected: Boolean,
    refreshing: Boolean,
    refreshMessage: String?,
    onRequestRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalExpoPalette.current
    val context = LocalContext.current
    val reducedMotion = isReducedMotionEnabled(context)

    val rings = snapshot?.let { selectTileRings(it, maxRings = 3) }.orEmpty()
    if (snapshot == null || rings.isEmpty()) {
        EmptyWatchScreen(
            phoneConnected = phoneConnected,
            refreshing = refreshing,
            refreshMessage = refreshMessage,
            onRequestRefresh = onRequestRefresh,
            modifier = modifier,
        )
        return
    }

    val entries = snapshot.providers.map { it.toEntry() }.filter { it.state.status != Status.UNLINKED }
    val hero = highestRisk(entries) ?: entries.first()
    val sessionWin = hero.state.sessionWindow
    val worstWin = hero.state.windows.maxByOrNull { it.pct ?: -1.0 }
    val heroWindow = when {
        worstWin == null -> sessionWin
        sessionWin?.pct != null && worstWin.pct != null && sessionWin.pct == worstWin.pct -> sessionWin
        else -> worstWin
    }
    val heroPct = heroWindow?.pct
    val heroLevel = if (hero.state.status == Status.CURRENT || hero.state.status == Status.STALE) {
        snapshot.thresholds.level(heroPct)
    } else {
        Level.NORMAL
    }
    val heroTitle = if (heroWindow != null && heroWindow != sessionWin && heroWindow.label.isNotBlank()) {
        "${hero.name} · ${heroWindow.label}"
    } else {
        hero.name
    }
    val heroStale = hero.state.status == Status.STALE
    val heroValueText = when {
        heroPct == null -> if (hero.state.status == Status.LOADING) "..." else "--"
        heroStale -> "${heroPct.roundToInt()}%*"
        heroLevel == Level.CRIT -> "${heroPct.roundToInt()}%!"
        else -> "${heroPct.roundToInt()}%"
    }
    val heroStatusLine = when {
        heroStale -> "Stale · ${fmtAgo(hero.state.dataAt ?: snapshot.updatedAt, nowMs)}"
        hero.state.status == Status.ERROR -> hero.state.error?.message ?: "Error"
        hero.state.status == Status.LOADING -> "Loading..."
        heroLevel != Level.NORMAL -> levelText(heroLevel)
        else -> fmtReset(heroWindow?.resetsAt, nowMs).ifEmpty { fmtAgo(snapshot.updatedAt, nowMs) }
    }
    val footerText = when {
        refreshing -> "Refreshing..."
        refreshMessage != null -> refreshMessage
        !phoneConnected -> "Offline · ${fmtAgo(snapshot.updatedAt, nowMs)}"
        else -> "Updated ${fmtAgo(snapshot.updatedAt, nowMs)}"
    }

    val animatedSweeps = rings.map { ring ->
        key(ring.id) {
            val target = ((ring.pct ?: 0.0).coerceIn(0.0, 100.0) / 100.0 * 360.0).toFloat()
            val anim by animateFloatAsState(
                targetValue = target,
                animationSpec = if (reducedMotion) snap() else tween(durationMillis = ExpoTokens.motionBase),
                label = "ring_${ring.id}",
            )
            anim
        }
    }

    val glassTint = Color(
        parseHexColor(
            snapshot.style.glassColor,
            if (palette.isDark) ExpoTokens.Dark.surface else ExpoTokens.Light.surface,
        ),
    ).copy(alpha = if (palette.isDark) (snapshot.style.glassAlpha.toFloat() * 0.35f).coerceIn(0.08f, 0.32f) else 0.08f)

    val a11ySummary = buildString {
        append("LimitLight. ")
        rings.forEach { r ->
            append(r.name)
            append(" ")
            append(r.pct?.let { "${it.roundToInt()}%" } ?: "no data")
            if (r.isStale) append(" stale")
            if (r.level == Level.CRIT) append(" critical")
            else if (r.level == Level.WARN) append(" nearing limit")
            append(". ")
        }
        append(footerText)
        append(". Double tap to refresh from phone.")
    }

    Box(
        modifier = modifier
            .fillMaxSize()
            .semantics(mergeDescendants = true) { contentDescription = a11ySummary },
        contentAlignment = Alignment.Center,
    ) {
        // Concentric rings inset cleanly inside TimeText (top) and HorizontalPageIndicator (bottom).
        Canvas(modifier = Modifier.fillMaxSize()) {
            val minDim = size.minDimension
            val center = Offset(size.width / 2f, size.height / 2f)
            val strokePx = (minDim * 0.026f).coerceIn(4.5.dp.toPx(), 6.dp.toPx())
            val gapPx = (minDim * 0.014f).coerceIn(2.5.dp.toPx(), 3.5.dp.toPx())
            val outerMargin = (minDim * 0.092f).coerceIn(18.dp.toPx(), 22.dp.toPx())

            // Subtle glass disc inside the rings honoring SnapshotStyle.
            val innerDiscRadius = (minDim / 2f) - outerMargin - (rings.size * (strokePx + gapPx)) - 2.dp.toPx()
            if (innerDiscRadius > 0f) {
                drawCircle(color = glassTint, radius = innerDiscRadius, center = center)
            }

            rings.forEachIndexed { index, ring ->
                val inset = outerMargin + strokePx / 2f + index * (strokePx + gapPx)
                val arcSize = Size(minDim - inset * 2f, minDim - inset * 2f)
                val topLeft = Offset((size.width - arcSize.width) / 2f, (size.height - arcSize.height) / 2f)
                if (arcSize.width <= 0f || arcSize.height <= 0f) return@forEachIndexed

                // Background track
                drawArc(
                    color = palette.surfaceStrong.copy(alpha = if (palette.isDark) 0.72f else 0.85f),
                    startAngle = -90f,
                    sweepAngle = 360f,
                    useCenter = false,
                    topLeft = topLeft,
                    size = arcSize,
                    style = Stroke(width = strokePx, cap = StrokeCap.Round),
                )

                val sweep = animatedSweeps[index]
                if (sweep > 0.5f) {
                    val arcColor = levelColor(ring.level, ring.colorHex, palette)
                        .copy(alpha = if (ring.isStale) 0.55f else 1f)
                    drawArc(
                        color = arcColor,
                        startAngle = -90f,
                        sweepAngle = sweep,
                        useCenter = false,
                        topLeft = topLeft,
                        size = arcSize,
                        style = Stroke(width = strokePx, cap = StrokeCap.Round),
                    )
                }
            }
        }

        // Centered readout inside the concentric rings; tapping the center requests refresh
        // without interfering with horizontal pager swipes.
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 40.dp, vertical = 38.dp)
                .clip(CircleShape)
                .clickable(role = Role.Button, onClick = onRequestRefresh),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Text(
                text = heroTitle,
                color = palette.muted,
                fontSize = 11.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
            )

            Text(
                text = heroValueText,
                color = when {
                    heroLevel == Level.CRIT -> palette.danger
                    heroLevel == Level.WARN -> palette.warning
                    else -> palette.text
                },
                fontSize = 26.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                textAlign = TextAlign.Center,
            )

            Text(
                text = heroStatusLine,
                color = when {
                    heroStale || hero.state.status == Status.ERROR -> palette.warning
                    heroLevel == Level.CRIT -> palette.danger
                    heroLevel == Level.WARN -> palette.warning
                    else -> palette.muted
                },
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
            )

            if (rings.size > 1 || entries.size > rings.size) {
                Spacer(modifier = Modifier.height(4.dp))
                RingLegendRow(rings = rings, overflowCount = (entries.size - rings.size).coerceAtLeast(0))
            }

            Spacer(modifier = Modifier.height(5.dp))

            Text(
                text = footerText,
                color = if (!phoneConnected && !refreshing) palette.warning else palette.mutedSoft,
                fontSize = 9.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .clip(RoundedCornerShape(ExpoTokens.radius.dp))
                    .background(palette.surface.copy(alpha = 0.9f))
                    .padding(horizontal = 7.dp, vertical = 3.dp),
            )
        }
    }
}

@Composable
private fun RingLegendRow(rings: List<RingSlot>, overflowCount: Int) {
    val palette = LocalExpoPalette.current
    Row(
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        rings.forEach { ring ->
            val dotColor = levelColor(ring.level, ring.colorHex, palette)
                .copy(alpha = if (ring.isStale) 0.55f else 1f)
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(5.dp)
                        .clip(CircleShape)
                        .background(dotColor),
                )
                Text(
                    text = ring.pct?.let { "${it.roundToInt()}%" } ?: "--",
                    color = palette.text,
                    fontSize = 9.sp,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                )
            }
        }
        if (overflowCount > 0) {
            Text(
                text = "+$overflowCount",
                color = palette.muted,
                fontSize = 9.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun EmptyWatchScreen(
    phoneConnected: Boolean,
    refreshing: Boolean,
    refreshMessage: String?,
    onRequestRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalExpoPalette.current
    Box(
        modifier = modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val minDim = size.minDimension
            val strokePx = 7.dp.toPx()
            val inset = 14.dp.toPx()
            val arcSize = Size(minDim - inset * 2f, minDim - inset * 2f)
            val topLeft = Offset((size.width - arcSize.width) / 2f, (size.height - arcSize.height) / 2f)
            drawArc(
                color = palette.surfaceStrong,
                startAngle = 0f,
                sweepAngle = 360f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokePx),
            )
            drawArc(
                color = palette.signature.copy(alpha = 0.45f),
                startAngle = -90f,
                sweepAngle = 110f,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokePx, cap = StrokeCap.Round),
            )
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 28.dp, vertical = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Text(
                text = "LimitLight",
                color = palette.signature,
                fontSize = 14.sp,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center,
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = refreshMessage ?: if (phoneConnected) {
                    "Link AI accounts in LimitLight on your phone"
                } else {
                    "Phone not connected"
                },
                color = palette.muted,
                fontSize = 11.sp,
                textAlign = TextAlign.Center,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(modifier = Modifier.height(10.dp))
            Button(
                onClick = onRequestRefresh,
                enabled = !refreshing,
                colors = ButtonDefaults.buttonColors(
                    containerColor = palette.accent,
                    contentColor = palette.onAccent,
                ),
            ) {
                Text(
                    text = if (refreshing) "Refreshing..." else "Refresh",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }
    }
}
