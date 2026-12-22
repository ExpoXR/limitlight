package com.expoxr.limitlight.wear.complication

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.items
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.ButtonDefaults
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import androidx.wear.compose.material3.TimeText
import androidx.wear.compose.material3.TimeTextDefaults
import androidx.wear.compose.material3.timeTextCurvedText
import com.expoxr.limitlight.R
import com.expoxr.limitlight.core.model.ComplicationSelection
import com.expoxr.limitlight.core.model.Snapshot
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.core.model.Theme
import com.expoxr.limitlight.wear.data.ComplicationPrefsStore
import com.expoxr.limitlight.wear.data.SnapshotRepository
import com.expoxr.limitlight.wear.data.SurfaceUpdater
import com.expoxr.limitlight.wear.data.WearDataSync
import com.expoxr.limitlight.wear.theme.LimitLightWearTheme
import com.expoxr.limitlight.wear.theme.LocalExpoPalette
import com.expoxr.limitlight.wear.theme.providerColor
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * Per-slot complication configuration screen launched by the Wear OS watch-face picker
 * (`android.support.wearable.complications.PROVIDER_CONFIG_ACTION`). Lets the user choose either
 * "Highest risk (auto)" or a specific synced provider and window.
 */
class ComplicationConfigActivity : ComponentActivity() {
    private val activityScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var complicationId: Int = -1

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        complicationId = intent.getIntExtra(EXTRA_CONFIG_COMPLICATION_ID, -1)
        val prefs = ComplicationPrefsStore(applicationContext)
        val currentSelection = if (complicationId >= 0) prefs.get(complicationId) else ComplicationSelection()
        val repo = SnapshotRepository.get(applicationContext)

        setContent {
            val snapshot by repo.snapshot.collectAsState()
            ComplicationConfigScreen(
                snapshot = snapshot,
                currentSelection = currentSelection,
                onSelect = { selection ->
                    if (complicationId >= 0) {
                        prefs.set(complicationId, selection)
                        SurfaceUpdater.updateComplication(applicationContext, complicationId)
                    }
                    setResult(RESULT_OK)
                    finish()
                },
            )
        }
    }

    override fun onStart() {
        super.onStart()
        // Hydrate from DataClient if the user adds a complication before opening the watch app.
        activityScope.launch {
            WearDataSync.pullLatestSnapshot(applicationContext)
        }
    }

    override fun onDestroy() {
        activityScope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_CONFIG_COMPLICATION_ID =
            "android.support.wearable.complications.EXTRA_CONFIG_COMPLICATION_ID"
    }
}

private data class ConfigOption(
    val key: String,
    val title: String,
    val subtitle: String,
    val colorHex: String?,
    val selection: ComplicationSelection,
)

@Composable
private fun ComplicationConfigScreen(
    snapshot: Snapshot?,
    currentSelection: ComplicationSelection,
    onSelect: (ComplicationSelection) -> Unit,
) {
    LimitLightWearTheme(theme = snapshot?.theme ?: Theme.DARK) {
        val palette = LocalExpoPalette.current
        val autoLabel = stringResource(R.string.complication_auto_label)
        val autoSubtitle = stringResource(R.string.complication_auto_subtitle)
        val options = buildConfigOptions(snapshot, autoLabel, autoSubtitle)
        val listState = rememberTransformingLazyColumnState()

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
                ScreenScaffold(scrollState = listState) { contentPadding ->
                    TransformingLazyColumn(
                        state = listState,
                        contentPadding = PaddingValues(
                            start = 12.dp,
                            end = 12.dp,
                            top = maxOf(contentPadding.calculateTopPadding(), 24.dp),
                            bottom = maxOf(contentPadding.calculateBottomPadding(), 28.dp),
                        ),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        item(key = "title") {
                            Text(
                                text = "Choose AI limit",
                                color = palette.text,
                                fontSize = 13.sp,
                                fontWeight = FontWeight.Bold,
                                textAlign = TextAlign.Center,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(bottom = 4.dp),
                            )
                        }

                        items(options, key = { it.key }) { option ->
                            val selected = option.selection == currentSelection
                            Button(
                                onClick = { onSelect(option.selection) },
                                modifier = Modifier.fillMaxWidth(),
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = if (selected) palette.accent else palette.surface,
                                    contentColor = if (selected) palette.onAccent else palette.text,
                                    secondaryContentColor = if (selected) palette.onAccent.copy(alpha = 0.85f) else palette.muted,
                                ),
                                icon = option.colorHex?.let { hex ->
                                    {
                                        Box(
                                            modifier = Modifier
                                                .size(10.dp)
                                                .clip(CircleShape)
                                                .background(providerColor(hex, palette)),
                                        )
                                    }
                                },
                                secondaryLabel = {
                                    Text(
                                        text = option.subtitle,
                                        fontSize = 10.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                },
                                label = {
                                    Text(
                                        text = option.title,
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                },
                            )
                        }
                    }
                }
            }
        }
    }
}

private fun buildConfigOptions(
    snapshot: Snapshot?,
    autoLabel: String,
    autoSubtitle: String,
): List<ConfigOption> = buildList {
    add(
        ConfigOption(
            key = "auto",
            title = autoLabel,
            subtitle = autoSubtitle,
            colorHex = null,
            selection = ComplicationSelection(providerId = null, windowLabel = null),
        ),
    )

    val providers = snapshot?.providers.orEmpty().filter { it.status != Status.UNLINKED }
    for (p in providers) {
        if (p.windows.size <= 1) {
            add(
                ConfigOption(
                    key = "p:${p.id}",
                    title = p.name,
                    subtitle = p.windows.firstOrNull()?.label ?: "Session window",
                    colorHex = p.color,
                    selection = ComplicationSelection(providerId = p.id, windowLabel = null),
                ),
            )
        } else {
            for (w in p.windows) {
                add(
                    ConfigOption(
                        key = "p:${p.id}:${w.label}",
                        title = "${p.name} · ${w.label}",
                        subtitle = if (w.session) "Primary window" else "Secondary window",
                        colorHex = p.color,
                        selection = ComplicationSelection(providerId = p.id, windowLabel = w.label),
                    ),
                )
            }
        }
    }
}
