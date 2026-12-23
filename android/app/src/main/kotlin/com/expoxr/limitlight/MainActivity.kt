package com.expoxr.limitlight

import android.graphics.Color as AndroidColor
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.data.LimitLightRepository
import com.expoxr.limitlight.theme.LimitLightPhoneTheme
import com.expoxr.limitlight.theme.LocalPhonePalette
import com.expoxr.limitlight.ui.AboutScreen
import com.expoxr.limitlight.ui.AddAiScreen
import com.expoxr.limitlight.ui.LimitsScreen
import com.expoxr.limitlight.ui.SettingsScreen
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

enum class PhoneTab(val label: String, @DrawableRes val iconRes: Int) {
    LIMITS("Limits", R.drawable.ic_nav_limits),
    ADD_AI("Add AI", R.drawable.ic_nav_add),
    SETTINGS("Settings", R.drawable.ic_nav_settings),
    ABOUT("About", R.drawable.ic_nav_about),
}

class MainActivity : ComponentActivity() {
    private val activityScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val repo = LimitLightRepository.get(this)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(AndroidColor.TRANSPARENT),
        )
        setContent {
            LimitLightPhoneApp(
                repo = repo,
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

    override fun onStart() {
        super.onStart()
        val repo = LimitLightRepository.get(this)
        activityScope.launch {
            repo.refreshWatches()
            if (repo.uiState.value.linkedIds.isNotEmpty()) {
                repo.refreshAll(force = false)
            }
        }
    }

    override fun onDestroy() {
        activityScope.cancel()
        super.onDestroy()
    }
}

@Composable
fun LimitLightPhoneApp(
    repo: LimitLightRepository,
    onThemeChanged: (Boolean) -> Unit = {},
) {
    val uiState by repo.uiState.collectAsState()
    val scope = rememberCoroutineScope()
    var activeTab by rememberSaveable { mutableStateOf(PhoneTab.LIMITS) }
    var nowMs by remember { mutableLongStateOf(System.currentTimeMillis()) }

    val isDark = uiState.settings.theme == Theme.DARK
    LaunchedEffect(isDark) {
        onThemeChanged(isDark)
    }

    // Tick clock every 30s so "Updated Xm ago" and reset countdowns stay current.
    LaunchedEffect(Unit) {
        while (true) {
            delay(30_000L)
            nowMs = System.currentTimeMillis()
        }
    }

    // Periodic background refresh when auto-refresh is enabled.
    LaunchedEffect(uiState.settings.refreshIntervalSec, uiState.linkedIds) {
        val sec = uiState.settings.refreshIntervalSec
        if (sec <= 0 || uiState.linkedIds.isEmpty()) return@LaunchedEffect
        while (true) {
            delay(sec * 1000L)
            repo.refreshAll(force = false)
            nowMs = System.currentTimeMillis()
        }
    }

    LimitLightPhoneTheme(theme = uiState.settings.theme) {
        val palette = LocalPhonePalette.current
        Scaffold(
            containerColor = palette.page,
            bottomBar = {
                NavigationBar(
                    containerColor = palette.surface,
                    contentColor = palette.text,
                ) {
                    PhoneTab.entries.forEach { tab ->
                        val selected = activeTab == tab
                        NavigationBarItem(
                            selected = selected,
                            onClick = { activeTab = tab },
                            icon = {
                                Icon(
                                    painter = painterResource(id = tab.iconRes),
                                    contentDescription = tab.label,
                                )
                            },
                            label = {
                                Text(
                                    text = tab.label,
                                    fontSize = 11.sp,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                )
                            },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = palette.onAccent,
                                selectedTextColor = palette.signature,
                                indicatorColor = palette.accent,
                                unselectedIconColor = palette.muted,
                                unselectedTextColor = palette.muted,
                            ),
                        )
                    }
                }
            },
        ) { innerPadding ->
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
            ) {
                when (activeTab) {
                    PhoneTab.LIMITS -> LimitsScreen(
                        uiState = uiState,
                        nowMs = nowMs,
                        onRefreshAll = {
                            scope.launch {
                                repo.refreshAll(force = true)
                                nowMs = System.currentTimeMillis()
                            }
                        },
                        onRefreshProvider = { id ->
                            scope.launch {
                                repo.refreshProvider(id, force = true)
                                nowMs = System.currentTimeMillis()
                            }
                        },
                        onSyncWatch = {
                            scope.launch { repo.syncSnapshotToWatch() }
                        },
                        onGoToAddAi = { activeTab = PhoneTab.ADD_AI },
                    )
                    PhoneTab.ADD_AI -> AddAiScreen(
                        uiState = uiState,
                        onLinkProvider = { id, raw, force ->
                            val out = repo.linkProvider(id, raw, force)
                            nowMs = System.currentTimeMillis()
                            out
                        },
                        onUnlinkProvider = { id ->
                            scope.launch { repo.unlinkProvider(id) }
                        },
                        onSetProviderEnabled = { id, enabled ->
                            scope.launch { repo.setProviderEnabled(id, enabled) }
                        },
                    )
                    PhoneTab.SETTINGS -> SettingsScreen(
                        uiState = uiState,
                        onUpdateSettings = { transform ->
                            scope.launch { repo.updateSettings(transform) }
                        },
                        onCheckWatch = {
                            scope.launch { repo.refreshWatches() }
                        },
                        onSyncWatch = {
                            scope.launch { repo.syncSnapshotToWatch() }
                        },
                        onClearCache = {
                            scope.launch { repo.clearUsageCache() }
                        },
                        onUnlinkAll = {
                            scope.launch { repo.unlinkAll() }
                        },
                    )
                    PhoneTab.ABOUT -> AboutScreen(
                        onBuildDiagnostics = { repo.buildDiagnostics() },
                    )
                }
            }
        }
    }
}
