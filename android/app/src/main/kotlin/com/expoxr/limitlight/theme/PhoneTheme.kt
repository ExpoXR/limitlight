package com.expoxr.limitlight.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Level
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.parseHexColor

@Immutable
data class PhonePalette(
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

private val DarkPhonePalette = PhonePalette(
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

private val LightPhonePalette = PhonePalette(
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

val LocalPhonePalette = staticCompositionLocalOf { DarkPhonePalette }

@Composable
fun LimitLightPhoneTheme(
    theme: Theme,
    content: @Composable () -> Unit,
) {
    val palette = if (theme == Theme.DARK) DarkPhonePalette else LightPhonePalette
    val scheme = if (theme == Theme.DARK) {
        darkColorScheme(
            primary = palette.accent,
            onPrimary = palette.onAccent,
            secondary = palette.signature,
            onSecondary = palette.page,
            background = palette.page,
            onBackground = palette.text,
            surface = palette.surface,
            onSurface = palette.text,
            surfaceVariant = palette.surfaceStrong,
            onSurfaceVariant = palette.muted,
            error = palette.danger,
            onError = palette.page,
        )
    } else {
        lightColorScheme(
            primary = palette.accent,
            onPrimary = palette.onAccent,
            secondary = palette.signature,
            onSecondary = palette.text,
            background = palette.page,
            onBackground = palette.text,
            surface = palette.surface,
            onSurface = palette.text,
            surfaceVariant = palette.surfaceStrong,
            onSurfaceVariant = palette.muted,
            error = palette.danger,
            onError = palette.page,
        )
    }
    CompositionLocalProvider(LocalPhonePalette provides palette) {
        MaterialTheme(
            colorScheme = scheme,
            content = content,
        )
    }
}

fun phoneProviderColor(colorHex: String?, palette: PhonePalette): Color =
    Color(parseHexColor(colorHex, if (palette.isDark) ExpoTokens.Dark.signature else ExpoTokens.Light.signature))

fun phoneLevelColor(level: Level, providerColorHex: String?, palette: PhonePalette): Color = when (level) {
    Level.CRIT -> palette.danger
    Level.WARN -> palette.warning
    Level.NORMAL -> phoneProviderColor(providerColorHex, palette)
}
