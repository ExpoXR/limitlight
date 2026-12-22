package com.expoxr.limitlight.wear.tile

import androidx.wear.protolayout.ActionBuilders
import androidx.wear.protolayout.ColorBuilders.argb
import androidx.wear.protolayout.DimensionBuilders.degrees
import androidx.wear.protolayout.DimensionBuilders.dp
import androidx.wear.protolayout.DimensionBuilders.expand
import androidx.wear.protolayout.DimensionBuilders.sp
import androidx.wear.protolayout.DimensionBuilders.wrap
import androidx.wear.protolayout.LayoutElementBuilders
import androidx.wear.protolayout.LayoutElementBuilders.ARC_ANCHOR_START
import androidx.wear.protolayout.LayoutElementBuilders.FONT_WEIGHT_BOLD
import androidx.wear.protolayout.LayoutElementBuilders.FONT_WEIGHT_NORMAL
import androidx.wear.protolayout.LayoutElementBuilders.HORIZONTAL_ALIGN_CENTER
import androidx.wear.protolayout.LayoutElementBuilders.TEXT_OVERFLOW_ELLIPSIZE
import androidx.wear.protolayout.LayoutElementBuilders.VERTICAL_ALIGN_CENTER
import androidx.wear.protolayout.ModifiersBuilders
import com.expoxr.limitlight.MainActivity
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.RingSlot
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.fmtAgo
import com.expoxr.limitlight.core.model.highestRisk
import com.expoxr.limitlight.core.model.levelText
import com.expoxr.limitlight.core.model.parseHexColor
import com.expoxr.limitlight.core.model.selectTileRings
import com.expoxr.limitlight.core.model.sessionWindow
import com.expoxr.limitlight.core.model.windows
import kotlin.math.roundToInt

/**
 * Pure ProtoLayout builder for the LimitLight Wear OS Tile:
 * - Honors [Snapshot.theme] (`DARK`/`LIGHT`) via [ExpoTokens].
 * - Draws up to 3 concentric provider progress arcs around the round watch edge.
 * - Shows highest-risk percentage, non-colour status text, and data age in the center.
 * - Tapping the main tile opens [MainActivity]; tapping the refresh chip triggers a
 *   [ActionBuilders.LoadAction] with [CLICK_ID_REFRESH] to ping the phone.
 */
object LimitLightTileLayout {
    const val RESOURCES_VERSION = "1"
    const val RES_REFRESH_ICON = "ic_refresh"
    const val CLICK_ID_REFRESH = "refresh_phone"

    private data class TileColors(
        val page: Int,
        val surface: Int,
        val surfaceStrong: Int,
        val text: Int,
        val muted: Int,
        val accent: Int,
        val onAccent: Int,
        val signature: Int,
        val warning: Int,
        val danger: Int,
        val fallbackArgb: Long,
    )

    private fun colorsFor(theme: Theme): TileColors = when (theme) {
        Theme.DARK -> TileColors(
            page = ExpoTokens.Dark.page.toInt(),
            surface = ExpoTokens.Dark.surface.toInt(),
            surfaceStrong = ExpoTokens.Dark.surfaceStrong.toInt(),
            text = ExpoTokens.Dark.text.toInt(),
            muted = ExpoTokens.Dark.muted.toInt(),
            accent = ExpoTokens.Dark.accent.toInt(),
            onAccent = ExpoTokens.Dark.onAccent.toInt(),
            signature = ExpoTokens.Dark.signature.toInt(),
            warning = ExpoTokens.Dark.warning.toInt(),
            danger = ExpoTokens.Dark.danger.toInt(),
            fallbackArgb = ExpoTokens.Dark.signature,
        )
        Theme.LIGHT -> TileColors(
            page = ExpoTokens.Light.page.toInt(),
            surface = ExpoTokens.Light.surface.toInt(),
            surfaceStrong = ExpoTokens.Light.surfaceStrong.toInt(),
            text = ExpoTokens.Light.text.toInt(),
            muted = ExpoTokens.Light.muted.toInt(),
            accent = ExpoTokens.Light.accent.toInt(),
            onAccent = ExpoTokens.Light.onAccent.toInt(),
            signature = ExpoTokens.Light.signature.toInt(),
            warning = ExpoTokens.Light.warning.toInt(),
            danger = ExpoTokens.Light.danger.toInt(),
            fallbackArgb = ExpoTokens.Light.signature,
        )
    }

    fun buildRoot(
        packageName: String,
        snapshot: Snapshot?,
        nowMs: Long,
        refreshHint: String? = null,
    ): LayoutElementBuilders.LayoutElement {
        val colors = colorsFor(snapshot?.theme ?: Theme.DARK)
        val rings = snapshot?.let { selectTileRings(it, maxRings = 3) }.orEmpty()

        val launchApp = ModifiersBuilders.Clickable.Builder()
            .setId("open_app")
            .setOnClick(
                ActionBuilders.LaunchAction.Builder()
                    .setAndroidActivity(
                        ActionBuilders.AndroidActivity.Builder()
                            .setPackageName(packageName)
                            .setClassName(MainActivity::class.java.name)
                            .build(),
                    )
                    .build(),
            )
            .build()

        val rootBox = LayoutElementBuilders.Box.Builder()
            .setWidth(expand())
            .setHeight(expand())
            .setHorizontalAlignment(HORIZONTAL_ALIGN_CENTER)
            .setVerticalAlignment(VERTICAL_ALIGN_CENTER)
            .setModifiers(
                ModifiersBuilders.Modifiers.Builder()
                    .setBackground(
                        ModifiersBuilders.Background.Builder()
                            .setColor(argb(colors.page))
                            .build(),
                    )
                    .setClickable(launchApp)
                    .build(),
            )

        if (snapshot == null || rings.isEmpty()) {
            rootBox.addContent(buildTrackArc(insetDp = 6f, strokeDp = 6f, colorArgb = colors.surfaceStrong))
            rootBox.addContent(buildEmptyCenter(colors, refreshHint))
            return rootBox.build()
        }

        // Concentric provider arcs (outermost = ring 0, up to 3 rings).
        val strokeDp = 6f
        val gapDp = 3f
        val baseInsetDp = 6f
        rings.forEachIndexed { index, ring ->
            val inset = baseInsetDp + index * (strokeDp + gapDp)
            rootBox.addContent(buildRingLayer(ring, inset, strokeDp, colors))
        }

        // Centered hero text + refresh chip.
        rootBox.addContent(buildDataCenter(snapshot, rings, nowMs, colors, refreshHint))
        return rootBox.build()
    }

    private fun buildTrackArc(
        insetDp: Float,
        strokeDp: Float,
        colorArgb: Int,
    ): LayoutElementBuilders.LayoutElement {
        val arc = LayoutElementBuilders.Arc.Builder()
            .setAnchorAngle(degrees(0f))
            .setAnchorType(ARC_ANCHOR_START)
            .addContent(
                LayoutElementBuilders.ArcLine.Builder()
                    .setLength(degrees(360f))
                    .setThickness(dp(strokeDp))
                    .setColor(argb(colorArgb))
                    .build(),
            )
            .build()

        return LayoutElementBuilders.Box.Builder()
            .setWidth(expand())
            .setHeight(expand())
            .setModifiers(
                ModifiersBuilders.Modifiers.Builder()
                    .setPadding(ModifiersBuilders.Padding.Builder().setAll(dp(insetDp)).build())
                    .build(),
            )
            .addContent(arc)
            .build()
    }

    private fun buildRingLayer(
        ring: RingSlot,
        insetDp: Float,
        strokeDp: Float,
        colors: TileColors,
    ): LayoutElementBuilders.LayoutElement {
        val sweep = ((ring.pct ?: 0.0).coerceIn(0.0, 100.0) / 100.0 * 360.0).toFloat()
        val rawColor = when (ring.level) {
            Level.CRIT -> colors.danger
            Level.WARN -> colors.warning
            Level.NORMAL -> parseHexColor(ring.colorHex, colors.fallbackArgb).toInt()
        }
        val progressColor = if (ring.isStale) withAlpha(rawColor, 0x8C) else rawColor

        val layer = LayoutElementBuilders.Box.Builder()
            .setWidth(expand())
            .setHeight(expand())
            .setModifiers(
                ModifiersBuilders.Modifiers.Builder()
                    .setPadding(ModifiersBuilders.Padding.Builder().setAll(dp(insetDp)).build())
                    .build(),
            )
            .addContent(
                LayoutElementBuilders.Arc.Builder()
                    .setAnchorAngle(degrees(0f))
                    .setAnchorType(ARC_ANCHOR_START)
                    .addContent(
                        LayoutElementBuilders.ArcLine.Builder()
                            .setLength(degrees(360f))
                            .setThickness(dp(strokeDp))
                            .setColor(argb(colors.surfaceStrong))
                            .build(),
                    )
                    .build(),
            )

        if (sweep > 0.5f) {
            layer.addContent(
                LayoutElementBuilders.Arc.Builder()
                    .setAnchorAngle(degrees(0f))
                    .setAnchorType(ARC_ANCHOR_START)
                    .addContent(
                        LayoutElementBuilders.ArcLine.Builder()
                            .setLength(degrees(sweep))
                            .setThickness(dp(strokeDp))
                            .setColor(argb(progressColor))
                            .build(),
                    )
                    .build(),
            )
        }
        return layer.build()
    }

    private fun buildDataCenter(
        snapshot: Snapshot,
        rings: List<RingSlot>,
        nowMs: Long,
        colors: TileColors,
        refreshHint: String?,
    ): LayoutElementBuilders.LayoutElement {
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

        val pctText = when {
            heroPct == null -> if (hero.state.status == Status.LOADING) "..." else "--"
            heroStale -> "${heroPct.roundToInt()}%*"
            heroLevel == Level.CRIT -> "${heroPct.roundToInt()}%!"
            else -> "${heroPct.roundToInt()}%"
        }
        val pctColor = when (heroLevel) {
            Level.CRIT -> colors.danger
            Level.WARN -> colors.warning
            Level.NORMAL -> colors.text
        }
        val statusLine = when {
            refreshHint != null -> refreshHint
            heroStale -> "Stale · ${fmtAgo(hero.state.dataAt ?: snapshot.updatedAt, nowMs)}"
            hero.state.status == Status.ERROR -> hero.state.error?.message ?: "Error"
            heroLevel != Level.NORMAL -> levelText(heroLevel)
            else -> fmtAgo(snapshot.updatedAt, nowMs)
        }
        val statusColor = when {
            refreshHint != null -> colors.accent
            heroStale || hero.state.status == Status.ERROR -> colors.warning
            heroLevel == Level.CRIT -> colors.danger
            heroLevel == Level.WARN -> colors.warning
            else -> colors.muted
        }

        val summary = buildString {
            append("LimitLight. ")
            rings.forEach { r ->
                append("${r.name} ${r.pct?.let { "${it.roundToInt()}%" } ?: "no data"}. ")
            }
            append(statusLine)
        }

        val col = LayoutElementBuilders.Column.Builder()
            .setHorizontalAlignment(HORIZONTAL_ALIGN_CENTER)
            .setModifiers(
                ModifiersBuilders.Modifiers.Builder()
                    .setPadding(ModifiersBuilders.Padding.Builder().setAll(dp(34f)).build())
                    .setSemantics(
                        ModifiersBuilders.Semantics.Builder()
                            .setContentDescription(summary)
                            .build(),
                    )
                    .build(),
            )
            .addContent(
                tileText(heroTitle, sizeSp = 11f, colorArgb = colors.muted, bold = false),
            )
            .addContent(
                tileText(pctText, sizeSp = 24f, colorArgb = pctColor, bold = true),
            )
            .addContent(
                tileText(statusLine, sizeSp = 10f, colorArgb = statusColor, bold = true),
            )
            .addContent(
                LayoutElementBuilders.Spacer.Builder().setHeight(dp(5f)).build(),
            )
            .addContent(buildRefreshPill(colors))

        return col.build()
    }

    private fun buildEmptyCenter(
        colors: TileColors,
        refreshHint: String?,
    ): LayoutElementBuilders.LayoutElement =
        LayoutElementBuilders.Column.Builder()
            .setHorizontalAlignment(HORIZONTAL_ALIGN_CENTER)
            .setModifiers(
                ModifiersBuilders.Modifiers.Builder()
                    .setPadding(ModifiersBuilders.Padding.Builder().setAll(dp(26f)).build())
                    .setSemantics(
                        ModifiersBuilders.Semantics.Builder()
                            .setContentDescription("LimitLight: open the phone app to link AI accounts")
                            .build(),
                    )
                    .build(),
            )
            .addContent(tileText("LimitLight", sizeSp = 13f, colorArgb = colors.signature, bold = true))
            .addContent(LayoutElementBuilders.Spacer.Builder().setHeight(dp(4f)).build())
            .addContent(
                tileText(
                    refreshHint ?: "Open phone app",
                    sizeSp = 11f,
                    colorArgb = colors.muted,
                    bold = false,
                ),
            )
            .addContent(LayoutElementBuilders.Spacer.Builder().setHeight(dp(8f)).build())
            .addContent(buildRefreshPill(colors))
            .build()

    private fun buildRefreshPill(colors: TileColors): LayoutElementBuilders.LayoutElement {
        val refreshClick = ModifiersBuilders.Clickable.Builder()
            .setId(CLICK_ID_REFRESH)
            .setOnClick(ActionBuilders.LoadAction.Builder().build())
            .build()

        return LayoutElementBuilders.Row.Builder()
            .setVerticalAlignment(VERTICAL_ALIGN_CENTER)
            .setWidth(wrap())
            .setHeight(wrap())
            .setModifiers(
                ModifiersBuilders.Modifiers.Builder()
                    .setBackground(
                        ModifiersBuilders.Background.Builder()
                            .setColor(argb(colors.surface))
                            .setCorner(
                                ModifiersBuilders.Corner.Builder()
                                    .setRadius(dp(16f))
                                    .build(),
                            )
                            .build(),
                    )
                    .setPadding(
                        ModifiersBuilders.Padding.Builder()
                            .setStart(dp(12f))
                            .setEnd(dp(12f))
                            .setTop(dp(6f))
                            .setBottom(dp(6f))
                            .build(),
                    )
                    .setClickable(refreshClick)
                    .setSemantics(
                        ModifiersBuilders.Semantics.Builder()
                            .setContentDescription("Refresh AI limits from phone")
                            .build(),
                    )
                    .build(),
            )
            .addContent(
                @Suppress("DEPRECATION")
                LayoutElementBuilders.Image.Builder()
                    .setResourceId(RES_REFRESH_ICON)
                    .setWidth(dp(12f))
                    .setHeight(dp(12f))
                    .setColorFilter(
                        LayoutElementBuilders.ColorFilter.Builder()
                            .setTint(argb(colors.accent))
                            .build(),
                    )
                    .build(),
            )
            .addContent(LayoutElementBuilders.Spacer.Builder().setWidth(dp(4f)).build())
            .addContent(tileText("Sync", sizeSp = 10f, colorArgb = colors.text, bold = true))
            .build()
    }

    private fun tileText(
        text: String,
        sizeSp: Float,
        colorArgb: Int,
        bold: Boolean,
    ): LayoutElementBuilders.Text =
        LayoutElementBuilders.Text.Builder()
            .setText(text)
            .setMaxLines(1)
            .setOverflow(TEXT_OVERFLOW_ELLIPSIZE)
            .setFontStyle(
                LayoutElementBuilders.FontStyle.Builder()
                    .setSize(sp(sizeSp))
                    .setColor(argb(colorArgb))
                    .setWeight(if (bold) FONT_WEIGHT_BOLD else FONT_WEIGHT_NORMAL)
                    .build(),
            )
            .build()

    private fun withAlpha(argbColor: Int, alphaByte: Int): Int =
        ((alphaByte and 0xFF) shl 24) or (argbColor and 0x00FFFFFF)
}
