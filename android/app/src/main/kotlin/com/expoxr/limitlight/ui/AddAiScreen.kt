package com.expoxr.limitlight.ui

import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.core.net.toUri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.expoxr.limitlight.core.model.ErrorCode
import com.expoxr.limitlight.core.model.ProviderState
import com.expoxr.limitlight.core.model.Status
import com.expoxr.limitlight.data.LimitLightUiState
import com.expoxr.limitlight.data.LinkOutcome
import com.expoxr.limitlight.data.ProviderRegistry
import com.expoxr.limitlight.data.ProviderSpec
import com.expoxr.limitlight.theme.LocalPhonePalette
import com.expoxr.limitlight.theme.phoneProviderColor
import kotlinx.coroutines.launch

@Composable
fun AddAiScreen(
    uiState: LimitLightUiState,
    onLinkProvider: suspend (providerId: String, rawCredential: String, forceSave: Boolean) -> LinkOutcome,
    onUnlinkProvider: (String) -> Unit,
    onSetProviderEnabled: (String, Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val palette = LocalPhonePalette.current
    var linkingSpec by remember { mutableStateOf<ProviderSpec?>(null) }
    var unlinkSpec by remember { mutableStateOf<ProviderSpec?>(null) }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(key = "header") {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    text = "Add AI Accounts",
                    color = palette.text,
                    fontSize = 22.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "Credentials are verified live against each provider and stored encrypted on your phone. Your watch never receives keys.",
                    color = palette.muted,
                    fontSize = 12.sp,
                )
            }
        }

        items(ProviderRegistry.ALL, key = { it.id }) { spec ->
            val isLinked = spec.id in uiState.linkedIds
            val isEnabled = spec.id !in uiState.settings.disabledProviders
            val state = uiState.states[spec.id]
            AccountRowCard(
                spec = spec,
                linked = isLinked,
                enabled = isEnabled,
                state = state,
                onLinkOrUpdate = { linkingSpec = spec },
                onUnlink = { unlinkSpec = spec },
                onToggleEnabled = { onSetProviderEnabled(spec.id, it) },
            )
        }
    }

    linkingSpec?.let { spec ->
        LinkProviderDialog(
            spec = spec,
            isUpdate = spec.id in uiState.linkedIds,
            onDismiss = { linkingSpec = null },
            onLink = { raw, force ->
                val outcome = onLinkProvider(spec.id, raw, force)
                if (outcome is LinkOutcome.Linked) {
                    linkingSpec = null
                }
                outcome
            },
        )
    }

    unlinkSpec?.let { spec ->
        AlertDialog(
            onDismissRequest = { unlinkSpec = null },
            containerColor = palette.surface,
            title = {
                Text(
                    text = "Unlink ${spec.name}?",
                    color = palette.text,
                    fontWeight = FontWeight.Bold,
                )
            },
            text = {
                Text(
                    text = "This deletes the encrypted credential from this device and removes ${spec.name} from your dashboard and Wear OS watch.",
                    color = palette.muted,
                    fontSize = 13.sp,
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        onUnlinkProvider(spec.id)
                        unlinkSpec = null
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = palette.danger,
                        contentColor = palette.page,
                    ),
                ) {
                    Text("Unlink")
                }
            },
            dismissButton = {
                TextButton(onClick = { unlinkSpec = null }) {
                    Text("Cancel", color = palette.text)
                }
            },
        )
    }
}

@Composable
private fun AccountRowCard(
    spec: ProviderSpec,
    linked: Boolean,
    enabled: Boolean,
    state: ProviderState?,
    onLinkOrUpdate: () -> Unit,
    onUnlink: () -> Unit,
    onToggleEnabled: (Boolean) -> Unit,
) {
    val palette = LocalPhonePalette.current
    val dotColor = phoneProviderColor(spec.color, palette)
    val needsAttention = linked && state != null &&
        (state.error?.code == ErrorCode.UNAUTHORIZED || state.error?.code == ErrorCode.NOT_LINKED)

    val statusSummary = when {
        !linked -> "Not linked"
        state == null || state.status == Status.LOADING -> "Linked · checking..."
        state.status == Status.CURRENT -> state.data?.plan?.let { "Linked · $it" } ?: "Linked"
        needsAttention -> state.error?.message ?: "Needs attention"
        state.status == Status.STALE -> "Linked · ${state.error?.message ?: "stale"}"
        else -> "Linked · ${state.error?.message ?: "temporarily unavailable"}"
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .background(palette.surface)
            .border(
                width = 1.dp,
                color = if (needsAttention) palette.danger else palette.surfaceStrong,
                shape = RoundedCornerShape(14.dp),
            )
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                modifier = Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(dotColor),
            )
            Text(
                text = spec.name,
                color = palette.text,
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (spec.beta) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(palette.surfaceStrong)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = "BETA",
                        color = palette.muted,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
            Spacer(modifier = Modifier.weight(1f))
            if (linked) {
                Switch(
                    checked = enabled,
                    onCheckedChange = onToggleEnabled,
                )
            }
        }

        Text(
            text = statusSummary,
            color = when {
                needsAttention -> palette.danger
                linked -> palette.success
                else -> palette.mutedSoft
            },
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
        )

        Text(
            text = spec.helpText,
            color = palette.muted,
            fontSize = 12.sp,
        )

        val context = LocalContext.current
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            TextButton(
                onClick = {
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, spec.loginUrl.toUri()))
                    }
                },
                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = "${spec.loginLabel} ↗",
                    color = palette.signature,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            TextButton(
                onClick = {
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, spec.docsUrl.toUri()))
                    }
                },
                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = "${spec.docsLabel} ↗",
                    color = palette.accent,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Button(
                onClick = onLinkOrUpdate,
                modifier = Modifier.weight(1f),
                colors = ButtonDefaults.buttonColors(
                    containerColor = if (linked) palette.surfaceStrong else palette.accent,
                    contentColor = if (linked) palette.text else palette.onAccent,
                ),
            ) {
                Text(
                    text = if (linked) "Update key" else "Link ${spec.name}",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (linked) {
                OutlinedButton(onClick = onUnlink) {
                    Text(
                        text = "Unlink",
                        color = palette.danger,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
            }
        }
    }
}

@Composable
private fun LinkProviderDialog(
    spec: ProviderSpec,
    isUpdate: Boolean,
    onDismiss: () -> Unit,
    onLink: suspend (rawCredential: String, forceSave: Boolean) -> LinkOutcome,
) {
    val palette = LocalPhonePalette.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var input by remember { mutableStateOf("") }
    var reveal by remember { mutableStateOf(false) }
    var verifying by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var canSaveAnyway by remember { mutableStateOf(false) }

    fun submit(forceSave: Boolean) {
        if (verifying) return
        val localErr = spec.validateInput(input)
        if (localErr != null) {
            errorMsg = localErr
            canSaveAnyway = false
            return
        }
        verifying = true
        errorMsg = null
        canSaveAnyway = false
        scope.launch {
            when (val res = onLink(input, forceSave)) {
                is LinkOutcome.Linked -> Unit
                is LinkOutcome.Rejected -> {
                    errorMsg = res.message
                    canSaveAnyway = res.canSaveAnyway
                }
            }
            verifying = false
        }
    }

    AlertDialog(
        onDismissRequest = { if (!verifying) onDismiss() },
        containerColor = palette.surface,
        title = {
            Text(
                text = if (isUpdate) "Update ${spec.name}" else "Link ${spec.name}",
                color = palette.text,
                fontWeight = FontWeight.Bold,
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = spec.helpText,
                    color = palette.muted,
                    fontSize = 12.sp,
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
                            val clip = cm?.primaryClip?.getItemAt(0)?.coerceToText(context)?.toString()
                            if (!clip.isNullOrBlank()) {
                                input = clip.trim()
                                errorMsg = null
                                canSaveAnyway = false
                            }
                        },
                        enabled = !verifying,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                    ) {
                        Text("Paste", color = palette.text, fontSize = 12.sp)
                    }
                    OutlinedButton(
                        onClick = { reveal = !reveal },
                        enabled = !verifying,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                    ) {
                        Text(if (reveal) "Hide" else "Show", color = palette.text, fontSize = 12.sp)
                    }
                    TextButton(
                        onClick = {
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, spec.loginUrl.toUri()))
                            }
                        },
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                    ) {
                        Text("${spec.loginLabel} ↗", color = palette.signature, fontSize = 12.sp)
                    }
                    TextButton(
                        onClick = {
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, spec.docsUrl.toUri()))
                            }
                        },
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 4.dp),
                    ) {
                        Text("${spec.docsLabel} ↗", color = palette.accent, fontSize = 12.sp)
                    }
                }

                OutlinedTextField(
                    value = input,
                    onValueChange = {
                        input = it
                        errorMsg = null
                        canSaveAnyway = false
                    },
                    label = { Text(spec.authLabel, fontSize = 12.sp) },
                    placeholder = { Text(spec.placeholder, fontSize = 12.sp) },
                    enabled = !verifying,
                    visualTransformation = if (reveal) VisualTransformation.None else PasswordVisualTransformation(),
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth(),
                )

                if (verifying) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = palette.accent,
                        )
                        Text(
                            text = "Verifying credential with ${spec.name}...",
                            color = palette.muted,
                            fontSize = 12.sp,
                        )
                    }
                }

                if (errorMsg != null) {
                    Text(
                        text = errorMsg ?: "",
                        color = palette.danger,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                if (canSaveAnyway && !verifying) {
                    OutlinedButton(
                        onClick = { submit(forceSave = true) },
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Save anyway (retry later)", color = palette.warning, fontSize = 12.sp)
                    }
                }
            }
        },
        confirmButton = {
            Button(
                onClick = { submit(forceSave = false) },
                enabled = !verifying && input.isNotBlank(),
                colors = ButtonDefaults.buttonColors(
                    containerColor = palette.accent,
                    contentColor = palette.onAccent,
                ),
            ) {
                Text(if (verifying) "Checking..." else "Link & Verify")
            }
        },
        dismissButton = {
            TextButton(
                onClick = onDismiss,
                enabled = !verifying,
            ) {
                Text("Cancel", color = palette.text)
            }
        },
    )
}
