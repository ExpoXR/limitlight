package com.expoxr.limitlight.wear.theme

import android.content.Context
import android.provider.Settings
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.wear.compose.material3.ColorScheme
import androidx.wear.compose.material3.MaterialTheme
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.parseHexColor

/**
 * Semantic ExpoXR palette derived exclusively from the generated [ExpoTokens] constants
 * (never hand-written hex, no Material You dynamic color).
 */
@Immutable
data class ExpoPalette(
    val isDark: Boolean,
    val page: Color,
    val surface: Color,
    val surfaceStrong: Color,
    val text: Color,
    val muted: Color,
    val mutedSoft: Color,
    val accent: Color,
    val accentStrong: Color,
    val highlight: Color,
    val onAccent: Color,
    val signature: Color,
    val signatureAccent: Color,
    val info: Color,
    val warning: Color,
    val danger: Color,
    val success: Color,
)

private val DarkPalette = ExpoPalette(
    isDark = true,
    page = Color(ExpoTokens.Dark.page),
    surface = Color(ExpoTokens.Dark.surface),
    surfaceStrong = Color(ExpoTokens.Dark.surfaceStrong),
    text = Color(ExpoTokens.Dark.text),
    muted = Color(ExpoTokens.Dark.muted),
    mutedSoft = Color(ExpoTokens.Dark.mutedSoft),
    accent = Color(ExpoTokens.Dark.accent),
    accentStrong = Color(ExpoTokens.Dark.accentStrong),
    highlight = Color(ExpoTokens.Dark.highlight),
    onAccent = Color(ExpoTokens.Dark.onAccent),
    signature = Color(ExpoTokens.Dark.signature),
    signatureAccent = Color(ExpoTokens.Dark.signatureAccent),
    info = Color(ExpoTokens.Dark.info),
    warning = Color(ExpoTokens.Dark.warning),
    danger = Color(ExpoTokens.Dark.danger),
    success = Color(ExpoTokens.Dark.success),
)

private val LightPalette = ExpoPalette(
    isDark = false,
    page = Color(ExpoTokens.Light.page),
    surface = Color(ExpoTokens.Light.surface),
    surfaceStrong = Color(ExpoTokens.Light.surfaceStrong),
    text = Color(ExpoTokens.Light.text),
    muted = Color(ExpoTokens.Light.muted),
    mutedSoft = Color(ExpoTokens.Light.mutedSoft),
    accent = Color(ExpoTokens.Light.accent),
    accentStrong = Color(ExpoTokens.Light.accentStrong),
    highlight = Color(ExpoTokens.Light.highlight),
    onAccent = Color(ExpoTokens.Light.onAccent),
    signature = Color(ExpoTokens.Light.signature),
    signatureAccent = Color(ExpoTokens.Light.signatureAccent),
    info = Color(ExpoTokens.Light.info),
    warning = Color(ExpoTokens.Light.warning),
    danger = Color(ExpoTokens.Light.danger),
    success = Color(ExpoTokens.Light.success),
)

fun expoPaletteFor(theme: Theme): ExpoPalette = when (theme) {
    Theme.DARK -> DarkPalette
    Theme.LIGHT -> LightPalette
}

val LocalExpoPalette = staticCompositionLocalOf { DarkPalette }

private fun ExpoPalette.toWearColorScheme(): ColorScheme = ColorScheme(
    primary = accent,
    primaryDim = accentStrong,
    primaryContainer = surfaceStrong,
    onPrimary = onAccent,
    onPrimaryContainer = text,
    secondary = signatureAccent,
    secondaryDim = surfaceStrong,
    secondaryContainer = surface,
    onSecondary = onAccent,
    onSecondaryContainer = text,
    tertiary = signature,
    tertiaryDim = highlight,
    tertiaryContainer = surfaceStrong,
    onTertiary = onAccent,
    onTertiaryContainer = text,
    surfaceContainerLow = page,
    surfaceContainer = surface,
    surfaceContainerHigh = surfaceStrong,
    onSurface = text,
    onSurfaceVariant = muted,
    outline = mutedSoft,
    outlineVariant = surfaceStrong,
    background = page,
    onBackground = text,
    error = danger,
    onError = page,
    errorContainer = surfaceStrong,
    onErrorContainer = danger,
)

@Composable
fun LimitLightWearTheme(
    theme: Theme,
    content: @Composable () -> Unit,
) {
    val palette = expoPaletteFor(theme)
    CompositionLocalProvider(LocalExpoPalette provides palette) {
        MaterialTheme(
            colorScheme = palette.toWearColorScheme(),
            content = content,
        )
    }
}

fun providerColor(colorHex: String?, palette: ExpoPalette): Color =
    Color(parseHexColor(colorHex, if (palette.isDark) ExpoTokens.Dark.signature else ExpoTokens.Light.signature))

fun levelColor(level: Level, providerColorHex: String?, palette: ExpoPalette): Color = when (level) {
    Level.CRIT -> palette.danger
    Level.WARN -> palette.warning
    Level.NORMAL -> providerColor(providerColorHex, palette)
}

/** Honors Wear OS system reduced-motion / animator scale accessibility setting. */
fun isReducedMotionEnabled(context: Context): Boolean = runCatching {
    Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
}.getOrDefault(false)
