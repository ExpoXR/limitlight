package com.expoxr.limitlight.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.core.net.toUri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.expoxr.limitlight.R
import com.expoxr.limitlight.data.ProviderRegistry
import com.expoxr.limitlight.theme.LocalPhonePalette

@Composable
fun AboutScreen(
    onBuildDiagnostics: () -> String,
    modifier: Modifier = Modifier,
) {
    val palette = LocalPhonePalette.current
    val context = LocalContext.current
    val versionName = remember(context) {
        runCatching {
            context.packageManager.getPackageInfo(context.packageName, 0).versionName
        }.getOrDefault("0.6.0") ?: "0.6.0"
    }
    var diagFeedback by remember { mutableStateOf<String?>(null) }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "hero") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(palette.surface)
                    .border(1.dp, palette.surfaceStrong, RoundedCornerShape(16.dp))
                    .padding(horizontal = 20.dp, vertical = 22.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Image(
                    painter = painterResource(id = R.drawable.ic_launcher_limitlight),
                    contentDescription = "LimitLight icon",
                    modifier = Modifier.size(56.dp),
                )
                Spacer(modifier = Modifier.height(2.dp))
                Text(
                    text = "LimitLight",
                    color = palette.signature,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "Version $versionName · MIT Open Source",
                    color = palette.mutedSoft,
                    fontSize = 12.sp,
                )
                Text(
                    text = "The light that watches your AI limits.",
                    color = palette.text,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    textAlign = TextAlign.Center,
                )
                Text(
                    text = "Made by ExpoXR",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
                Text(
                    text = "expoxr.com",
                    color = palette.accent,
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.clickable {
                        runCatching {
                            context.startActivity(Intent(Intent.ACTION_VIEW, "https://expoxr.com".toUri()))
                        }
                    },
                )
            }
        }

        item(key = "privacy") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(palette.surface)
                    .border(1.dp, palette.surfaceStrong, RoundedCornerShape(14.dp))
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = "Privacy & Security",
                    color = palette.text,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "• No ExpoXR server, no account, no analytics, and no telemetry.",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
                Text(
                    text = "• Credentials are encrypted with Android Keystore (AES-256-GCM) and excluded from cloud backups and device transfers.",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
                Text(
                    text = "• Your Wear OS watch never accesses the internet and receives only secret-free usage percentages and reset times.",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
            }
        }

        item(key = "endpoints") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(palette.surface)
                    .border(1.dp, palette.surfaceStrong, RoundedCornerShape(14.dp))
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = "Provider Endpoints",
                    color = palette.text,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                )
                ProviderRegistry.ALL.forEach { spec ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Text(
                            text = spec.name,
                            color = palette.text,
                            fontSize = 12.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        Text(
                            text = spec.endpointSummary,
                            color = palette.mutedSoft,
                            fontSize = 11.sp,
                        )
                    }
                }
            }
        }

        item(key = "diagnostics") {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(palette.surface)
                    .border(1.dp, palette.surfaceStrong, RoundedCornerShape(14.dp))
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = "Diagnostics",
                    color = palette.text,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "Copies app version, Android version, linked provider status codes, and watch status. Contains no API keys, tokens, prompts, or account info.",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
                OutlinedButton(
                    onClick = {
                        val text = onBuildDiagnostics()
                        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                        cm?.setPrimaryClip(ClipData.newPlainText("LimitLight Diagnostics", text))
                        diagFeedback = "Diagnostics copied to clipboard."
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Copy diagnostics", color = palette.text, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
                if (diagFeedback != null) {
                    Text(
                        text = diagFeedback ?: "",
                        color = palette.success,
                        fontSize = 12.sp,
                    )
                }
            }
        }
    }
}
