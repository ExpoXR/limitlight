package com.expoxr.limitlight.wear.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.wear.compose.foundation.pager.HorizontalPager
import androidx.wear.compose.foundation.pager.rememberPagerState
import androidx.wear.compose.material3.AnimatedPage
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.HorizontalPagerScaffold
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.TimeText
import androidx.wear.compose.material3.TimeTextDefaults
import androidx.wear.compose.material3.timeTextCurvedText
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.wear.theme.LimitLightWearTheme
import com.expoxr.limitlight.wear.theme.LocalExpoPalette

/**
 * Root Wear OS Compose hierarchy:
 * - Theme honors [Snapshot.theme] (`DARK` / `LIGHT`) via [LimitLightWearTheme].
 * - [AppScaffold] anchors Wear `TimeText`.
 * - [HorizontalPagerScaffold] hosts 2 pages:
 *   - Page 0: [ConcentricRingsScreen] (concentric rings + highest-risk hero + tap to refresh).
 *   - Page 1: [ProviderListScreen] (all providers, all windows, reset countdowns, refresh button).
 */
@Composable
fun LimitLightWearApp(
    snapshot: Snapshot?,
    nowMs: Long,
    phoneConnected: Boolean,
    refreshing: Boolean,
    refreshMessage: String?,
    onRequestRefresh: () -> Unit,
) {
    LimitLightWearTheme(theme = snapshot?.theme ?: Theme.DARK) {
        val palette = LocalExpoPalette.current
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(palette.page),
        ) {
            AppScaffold(
                timeText = {
                    val timeStyle = TimeTextDefaults.timeTextStyle(color = palette.text)
                    TimeText(backgroundColor = palette.page.copy(alpha = 0.85f)) { time ->
                        timeTextCurvedText(time = time, style = timeStyle)
                    }
                },
            ) {
                val pagerState = rememberPagerState(pageCount = { 2 })
                HorizontalPagerScaffold(pagerState = pagerState) {
                    HorizontalPager(
                        state = pagerState,
                        modifier = Modifier.fillMaxSize(),
                    ) { page ->
                        AnimatedPage(pageIndex = page, pagerState = pagerState) {
                            when (page) {
                                0 -> ScreenScaffold {
                                    ConcentricRingsScreen(
                                        snapshot = snapshot,
                                        nowMs = nowMs,
                                        phoneConnected = phoneConnected,
                                        refreshing = refreshing,
                                        refreshMessage = refreshMessage,
                                        onRequestRefresh = onRequestRefresh,
                                    )
                                }
                                else -> ProviderListScreen(
                                    snapshot = snapshot,
                                    nowMs = nowMs,
                                    phoneConnected = phoneConnected,
                                    refreshing = refreshing,
                                    refreshMessage = refreshMessage,
                                    onRequestRefresh = onRequestRefresh,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
