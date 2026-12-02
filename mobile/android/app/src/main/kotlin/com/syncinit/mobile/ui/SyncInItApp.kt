// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.syncinit.mobile.network.NativeConnectionState

@Composable
fun SyncInItApp(viewModel: SyncInItViewModel = viewModel()) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var notificationsAllowed by remember {
        mutableStateOf(
            Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED,
        )
    }
    val notificationPermission = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        notificationsAllowed = granted
        viewModel.connect()
    }
    val connectWithBackgroundAccess = {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            viewModel.connect()
        }
    }
    val openBackgroundSettings = {
        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
            data = Uri.parse("package:${context.packageName}")
        }
        context.startActivity(intent)
    }
    val audioPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            runCatching {
                context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            viewModel.uploadSelectedTrack(uri)
        }
    }

    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Color(0xFF65DDED),
            onPrimary = Color(0xFF07131B),
            background = Color(0xFF070A13),
            surface = Color(0xFF121A2A),
            onSurface = Color(0xFFEAF0FF),
            onBackground = Color(0xFFEAF0FF),
            secondary = Color(0xFFB9A4FF),
        ),
    ) {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Column(
                modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 22.dp, vertical = 28.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Text("Sync In It", style = MaterialTheme.typography.headlineLarge)
                Text("Native Android · Protocol v1", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.secondary)
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("CONNECTION", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                        Text(connectionLabel(state.connection), style = MaterialTheme.typography.titleMedium)
                        state.peerId?.let { Text("Peer: $it", style = MaterialTheme.typography.bodySmall) }
                        Text(state.message, style = MaterialTheme.typography.bodyMedium)
                    }
                }

                Card(
                    modifier = Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                ) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("BACKGROUND PLAYBACK", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                        Text(
                            "An active room runs in an Android media foreground service with an ongoing notification. Keep notifications enabled so Android can show the session while Sync In It is in the background.",
                            style = MaterialTheme.typography.bodySmall,
                        )
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !notificationsAllowed) {
                            Text(
                                "Notification access is off. Background playback can still start, but Android may hide its session notification. Enable notifications in App settings.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.secondary,
                            )
                        }
                        Text(
                            "For stronger reliability, set this app's battery usage to Unrestricted. On Xiaomi/Redmi devices, also enable Autostart and choose No restrictions in Battery saver, if available.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        OutlinedButton(onClick = openBackgroundSettings, modifier = Modifier.fillMaxWidth()) {
                            Text("Open background and battery settings")
                        }
                    }
                }

                if (state.connection != NativeConnectionState.IN_ROOM) {
                    OutlinedTextField(
                        value = state.username,
                        onValueChange = viewModel::onUsernameChanged,
                        label = { Text("Your name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        enabled = state.connection != NativeConnectionState.CONNECTING &&
                            state.connection != NativeConnectionState.NEGOTIATING,
                    )
                }

                when (state.connection) {
                    NativeConnectionState.DISCONNECTED, NativeConnectionState.FAILED -> {
                        Button(onClick = connectWithBackgroundAccess, modifier = Modifier.fillMaxWidth()) {
                            Text(if (state.connection == NativeConnectionState.FAILED) "Retry connection" else "Connect")
                        }
                    }
                    NativeConnectionState.CONNECTING, NativeConnectionState.NEGOTIATING -> {
                        Button(onClick = {}, enabled = false, modifier = Modifier.fillMaxWidth()) {
                            Text(if (state.connection == NativeConnectionState.CONNECTING) "Connecting…" else "Negotiating protocol…")
                        }
                    }
                    NativeConnectionState.READY -> {
                        Button(onClick = viewModel::createRoom, modifier = Modifier.fillMaxWidth()) {
                            Text("Create room as Host")
                        }
                        OutlinedTextField(
                            value = state.roomCodeInput,
                            onValueChange = viewModel::onRoomCodeChanged,
                            label = { Text("8-character room code") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                            keyboardOptions = KeyboardOptions(
                                capitalization = KeyboardCapitalization.Characters,
                                keyboardType = KeyboardType.Ascii,
                            ),
                        )
                        OutlinedButton(
                            onClick = viewModel::joinRoom,
                            enabled = state.roomCodeInput.length == 8,
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text("Join as Speaker") }
                    }
                    NativeConnectionState.IN_ROOM -> {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("${state.role ?: "Member"} room", style = MaterialTheme.typography.titleMedium)
                                Text(state.activeRoomCode ?: "Waiting for room details…", style = MaterialTheme.typography.headlineMedium)
                                Text(
                                    state.clockRttMs?.let { "Clock link · ${"%.1f".format(it)} ms RTT" } ?: "Clock link · acquiring…",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.secondary,
                                )
                            }
                        }

                        if (state.role == "Host") {
                            Button(
                                onClick = { audioPicker.launch(arrayOf("audio/*")) },
                                enabled = !state.isUploading,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(if (state.isUploading) "Uploading audio…" else "Choose song and upload")
                            }
                            Text(
                                "Select one audio file up to 40 MiB. It is uploaded once; each Speaker downloads and decodes it locally.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }

                        if (state.tracks.isNotEmpty()) {
                            Text("ROOM AUDIO", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                            state.tracks.forEach { item ->
                                Card(
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                ) {
                                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                        Text(item.track.name, style = MaterialTheme.typography.titleSmall)
                                        Text(item.status, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.secondary)
                                        if (item.totalPeers > 0) {
                                            Text(
                                                "Ready on ${item.readyPeers}/${item.totalPeers} devices",
                                                style = MaterialTheme.typography.bodySmall,
                                            )
                                        }
                                    }
                                }
                            }
                        } else if (state.role == "Speaker") {
                            Text("Waiting for the Host to upload a song.", style = MaterialTheme.typography.bodyMedium)
                        }

                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        ) {
                            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("PLAYER", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                Text(state.playbackMessage, style = MaterialTheme.typography.titleSmall)
                                if (state.role == "Host") {
                                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                                        Button(
                                            onClick = viewModel::play,
                                            enabled = state.activeTrackId != null &&
                                                state.tracks.any { it.track.id == state.activeTrackId && it.localReady } &&
                                                state.clockOffsetMs != null,
                                            modifier = Modifier.weight(1f),
                                        ) { Text("Play in sync") }
                                        OutlinedButton(
                                            onClick = viewModel::pause,
                                            enabled = state.isPlaying,
                                            modifier = Modifier.weight(1f),
                                        ) { Text("Pause") }
                                    }
                                } else {
                                    Text("Speaker playback is controlled by the Host.", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }

                        Button(onClick = viewModel::leaveRoom, modifier = Modifier.fillMaxWidth()) {
                            Text("Leave room")
                        }
                    }
                }

                if (state.connection != NativeConnectionState.IN_ROOM &&
                    state.connection != NativeConnectionState.DISCONNECTED &&
                    state.connection != NativeConnectionState.FAILED
                ) {
                    Spacer(modifier = Modifier.height(2.dp))
                    Row(horizontalArrangement = Arrangement.End, modifier = Modifier.fillMaxWidth()) {
                        OutlinedButton(onClick = viewModel::disconnect) { Text("Disconnect") }
                    }
                }
            }
        }
    }
}

private fun connectionLabel(state: NativeConnectionState): String = when (state) {
    NativeConnectionState.DISCONNECTED -> "Disconnected"
    NativeConnectionState.CONNECTING -> "Connecting"
    NativeConnectionState.NEGOTIATING -> "Negotiating protocol v1"
    NativeConnectionState.READY -> "Connected · Ready"
    NativeConnectionState.IN_ROOM -> "Connected · In room"
    NativeConnectionState.FAILED -> "Connection failed"
}
