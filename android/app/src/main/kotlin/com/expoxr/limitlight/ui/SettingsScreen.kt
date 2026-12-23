package com.expoxr.limitlight.ui

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.expoxr.limitlight.core.design.ExpoTokens
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.core.model.Thresholds
import com.expoxr.limitlight.data.LimitLightUiState
import com.expoxr.limitlight.data.PhoneSettings
import com.expoxr.limitlight.theme.LocalPhonePalette
import com.expoxr.limitlight.widget.LimitLightWidgetProvider

private val REFRESH_OPTIONS = listOf(
    60 to "1 min",
    180 to "3 min",
    300 to "5 min",
    900 to "15 min",
    0 to "Manual",
)

@Composable
fun SettingsScreen(
    uiState: LimitLightUiState,
    onUpdateSettings: ((PhoneSettings) -> PhoneSettings) -> Unit,
    onCheckWatch: () -> Unit,
    onSyncWatch: () -> Unit,
    onClearCache: () -> Unit,
    onUnlinkAll: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalPhonePalette.current
    val settings = uiState.settings
    var confirmUnlinkAll by remember { mutableStateOf(false) }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "title") {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = "Settings",
                    color = palette.text,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "Appearance, warning levels, refresh schedule, and Wear OS watch sync.",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
            }
        }

        item(key = "appearance") {
            SettingsCard(title = "Appearance") {
                Text(
                    text = "Theme (synced to Wear OS watch)",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    ThemeOptionButton(
                        label = "Dark",
                        selected = settings.theme == Theme.DARK,
                        onClick = { onUpdateSettings { it.copy(theme = Theme.DARK) } },
                        modifier = Modifier.weight(1f),
                    )
                    ThemeOptionButton(
                        label = "Light",
                        selected = settings.theme == Theme.LIGHT,
                        onClick = { onUpdateSettings { it.copy(theme = Theme.LIGHT) } },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }

        item(key = "thresholds") {
            SettingsCard(title = "Warning Thresholds") {
                Text(
                    text = "Controls amber (▲ Nearing limit) and red (■ Critical) cues on phone and watch.",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
                StepperRow(
                    label = "Warning at",
                    valueText = "${settings.warnPct}%",
                    onDecrement = {
                        val next = (settings.warnPct - 5).coerceAtLeast(10)
                        if (next < settings.critPct) onUpdateSettings { it.copy(warnPct = next) }
                    },
                    onIncrement = {
                        val next = (settings.warnPct + 5).coerceAtMost(settings.critPct - 5)
                        if (next < settings.critPct) onUpdateSettings { it.copy(warnPct = next) }
                    },
                )
                StepperRow(
                    label = "Critical at",
                    valueText = "${settings.critPct}%",
                    onDecrement = {
                        val next = (settings.critPct - 5).coerceAtLeast(settings.warnPct + 5)
                        if (next > settings.warnPct) onUpdateSettings { it.copy(critPct = next) }
                    },
                    onIncrement = {
                        val next = (settings.critPct + 5).coerceAtMost(100)
                        if (next > settings.warnPct) onUpdateSettings { it.copy(critPct = next) }
                    },
                )
                if (settings.warnPct != Thresholds.DEFAULT_WARN || settings.critPct != Thresholds.DEFAULT_CRIT) {
                    TextButton(
                        onClick = {
                            onUpdateSettings {
                                it.copy(warnPct = Thresholds.DEFAULT_WARN, critPct = Thresholds.DEFAULT_CRIT)
                            }
                        },
                        contentPadding = PaddingValues(0.dp),
                    ) {
                        Text("Reset to defaults (80% / 95%)", color = palette.signature, fontSize = 12.sp)
                    }
                }
            }
        }

        item(key = "refresh") {
            SettingsCard(title = "Auto Refresh") {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    REFRESH_OPTIONS.forEach { (sec, label) ->
                        val selected = settings.refreshIntervalSec == sec
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(ExpoTokens.radius.dp))
                                .background(if (selected) palette.accent else palette.surfaceStrong)
                                .clickable { onUpdateSettings { it.copy(refreshIntervalSec = sec) } }
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                        ) {
                            Text(
                                text = label,
                                color = if (selected) palette.onAccent else palette.text,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                    }
                }
                Text(
                    text = "Claude is checked at most every 3 minutes; other cloud providers every 60 seconds. Rate-limited providers back off automatically.",
                    color = palette.mutedSoft,
                    fontSize = 11.sp,
                )
            }
        }

        item(key = "widget_screensaver") {
            val context = LocalContext.current
            var widgetNote by remember { mutableStateOf<String?>(null) }
            SettingsCard(title = "Widget & Screensaver") {
                Text(
                    text = "Add the LimitLight widget to your home screen or enable the OLED concentric-rings screensaver while charging.",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button(
                        onClick = {
                            val mgr = AppWidgetManager.getInstance(context)
                            val provider = ComponentName(context, LimitLightWidgetProvider::class.java)
                            if (mgr != null && mgr.isRequestPinAppWidgetSupported) {
                                mgr.requestPinAppWidget(provider, null, null)
                                widgetNote = "Follow your launcher prompt to place the widget."
                            } else {
                                widgetNote = "Long-press your home screen -> Widgets -> LimitLight."
                            }
                        },
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = palette.accent,
                            contentColor = palette.onAccent,
                        ),
                    ) {
                        Text("Add Widget", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                    OutlinedButton(
                        onClick = {
                            val started = runCatching {
                                context.startActivity(Intent(Settings.ACTION_DREAM_SETTINGS))
                                true
                            }.getOrDefault(false)
                            if (!started) {
                                widgetNote = "Open Android Settings -> Display -> Screen saver -> LimitLight."
                            }
                        },
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("Screensaver", color = palette.text, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                if (widgetNote != null) {
                    Text(text = widgetNote ?: "", color = palette.mutedSoft, fontSize = 11.sp)
                }
            }
        }

        if (uiState.watches.isNotEmpty()) {
            item(key = "watch") {
                SettingsCard(title = "Wear OS Watch Sync") {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Auto-sync to Watch",
                                color = palette.text,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                text = "Push secret-free usage snapshots whenever limits update.",
                                color = palette.muted,
                                fontSize = 11.sp,
                            )
                        }
                        Switch(
                            checked = settings.autoSyncWatch,
                            onCheckedChange = { checked -> onUpdateSettings { it.copy(autoSyncWatch = checked) } },
                        )
                    }

                    val watchText = uiState.watches.joinToString(", ") { w ->
                        "${w.displayName} (${if (w.hasApp) "LimitLight installed" else "watch app not detected"})"
                    }
                    Text(text = watchText, color = palette.muted, fontSize = 12.sp)
                    Text(text = uiState.watchSyncStatus, color = palette.mutedSoft, fontSize = 11.sp)

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Button(
                            onClick = onSyncWatch,
                            modifier = Modifier.weight(1f),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = palette.accent,
                                contentColor = palette.onAccent,
                            ),
                        ) {
                            Text("Sync now", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        }
                        OutlinedButton(onClick = onCheckWatch) {
                            Text("Check watch", color = palette.text, fontSize = 13.sp)
                        }
                    }
                }
            }
        }

        item(key = "data_security") {
            SettingsCard(title = "Data & Security") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedButton(
                        onClick = onClearCache,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("Clear cache", color = palette.text, fontSize = 12.sp)
                    }
                    OutlinedButton(
                        onClick = { confirmUnlinkAll = true },
                        enabled = uiState.linkedIds.isNotEmpty(),
                        modifier = Modifier.weight(1f),
                    ) {
                        Text("Unlink all", color = palette.danger, fontSize = 12.sp)
                    }
                }
            }
        }
    }

    if (confirmUnlinkAll) {
        AlertDialog(
            onDismissRequest = { confirmUnlinkAll = false },
            containerColor = palette.surface,
            title = { Text("Unlink all AI accounts?", color = palette.text, fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    text = "This removes every encrypted credential stored on this phone and clears the snapshot on your Wear OS watch.",
                    color = palette.muted,
                    fontSize = 13.sp,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        onUnlinkAll()
                        confirmUnlinkAll = false
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = palette.danger,
                        contentColor = palette.page,
                    ),
                ) {
                    Text("Unlink all")
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmUnlinkAll = false }) {
                    Text("Cancel", color = palette.text)
                }
            },
        )
    }
}

@Composable
private fun SettingsCard(
    title: String,
    content: @Composable () -> Unit,
) {
    val palette = LocalPhonePalette.current
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(palette.surface)
            .border(1.dp, palette.surfaceStrong, RoundedCornerShape(14.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            text = title,
            color = palette.text,
            fontSize = 15.sp,
            fontWeight = FontWeight.Bold,
        )
        content()
    }
}

@Composable
private fun ThemeOptionButton(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalPhonePalette.current
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(ExpoTokens.radius.dp))
            .background(if (selected) palette.accent else palette.surfaceStrong)
            .clickable(onClick = onClick)
            .padding(vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            color = if (selected) palette.onAccent else palette.text,
            fontSize = 13.sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
private fun StepperRow(
    label: String,
    valueText: String,
    onDecrement: () -> Unit,
    onIncrement: () -> Unit,
) {
    val palette = LocalPhonePalette.current
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(text = label, color = palette.text, fontSize = 14.sp)
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(palette.surfaceStrong)
                    .clickable(onClick = onDecrement)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
            ) {
                Text("-5", color = palette.text, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
            Text(
                text = valueText,
                color = palette.signature,
                fontSize = 15.sp,
                fontWeight = FontWeight.Bold,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(palette.surfaceStrong)
                    .clickable(onClick = onIncrement)
                    .padding(horizontal = 12.dp, vertical = 6.dp),
            ) {
                Text("+5", color = palette.text, fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }
    }
}
