// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.syncinit.mobile.network.NativeConnectionState

@Composable
fun SyncInItApp(viewModel: SyncInItViewModel = viewModel()) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    MaterialTheme {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            Column(
                modifier = Modifier.fillMaxSize().padding(horizontal = 24.dp, vertical = 28.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Text("Sync In It", style = MaterialTheme.typography.headlineLarge)
                Text("Native Android · Protocol v1", style = MaterialTheme.typography.titleMedium)
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Connection", style = MaterialTheme.typography.titleSmall)
                        Text(connectionLabel(state.connection), style = MaterialTheme.typography.titleMedium)
                        state.peerId?.let { Text("Peer: $it", style = MaterialTheme.typography.bodySmall) }
                        Text(state.message, style = MaterialTheme.typography.bodyMedium)
                    }
                }
                OutlinedTextField(
                    value = state.username,
                    onValueChange = viewModel::onUsernameChanged,
                    label = { Text("Your name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    enabled = state.connection != NativeConnectionState.IN_ROOM,
                )
                when (state.connection) {
                    NativeConnectionState.DISCONNECTED, NativeConnectionState.FAILED -> {
                        Button(onClick = viewModel::connect, modifier = Modifier.fillMaxWidth()) {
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
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(modifier = Modifier.padding(16.dp)) {
                                Text(
                                    text = (state.role ?: "Member") + " room",
                                    style = MaterialTheme.typography.titleMedium,
                                )
                                Text(
                                    state.activeRoomCode ?: "Waiting for room details…",
                                    style = MaterialTheme.typography.headlineMedium,
                                )
                            }
                        }
                        Spacer(modifier = Modifier.height(4.dp))
                        Button(onClick = viewModel::leaveRoom, modifier = Modifier.fillMaxWidth()) {
                            Text("Leave room")
                        }
                    }
                }
                Spacer(modifier = Modifier.weight(1f))
                Text(
                    "First milestone: native connection and room lifecycle. Audio playback is not wired yet.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (state.connection != NativeConnectionState.IN_ROOM &&
                    state.connection != NativeConnectionState.DISCONNECTED &&
                    state.connection != NativeConnectionState.FAILED
                ) {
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
