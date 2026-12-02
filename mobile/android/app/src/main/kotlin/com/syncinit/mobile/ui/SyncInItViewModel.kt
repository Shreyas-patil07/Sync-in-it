// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.syncinit.mobile.network.NativeConnectionState
import com.syncinit.mobile.network.NativeSignalingClient
import com.syncinit.mobile.protocol.NativeServerEvent
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class SyncInItUiState(
    val connection: NativeConnectionState = NativeConnectionState.DISCONNECTED,
    val username: String = "Listener",
    val roomCodeInput: String = "",
    val activeRoomCode: String? = null,
    val role: String? = null,
    val peerId: String? = null,
    val message: String = "Connect to the native signaling service to get started.",
)

class SyncInItViewModel : ViewModel() {
    private val signaling = NativeSignalingClient()
    private val _uiState = MutableStateFlow(SyncInItUiState())
    val uiState = _uiState.asStateFlow()
    private var hostToken: String? = null

    init {
        viewModelScope.launch {
            signaling.connectionState.collect { value -> _uiState.update { it.copy(connection = value) } }
        }
        viewModelScope.launch { signaling.events.collect(::handleEvent) }
    }

    fun onUsernameChanged(value: String) = _uiState.update { it.copy(username = value.take(32)) }
    fun onRoomCodeChanged(value: String) = _uiState.update {
        it.copy(roomCodeInput = value.uppercase().filter(Char::isLetterOrDigit).take(8))
    }

    fun connect() {
        _uiState.update { it.copy(message = "Connecting and negotiating protocol v1…") }
        signaling.connect()
    }

    fun createRoom() {
        if (signaling.createRoom(_uiState.value.username)) {
            _uiState.update { it.copy(message = "Room creation requested…") }
        }
    }

    fun joinRoom() {
        if (signaling.joinRoom(_uiState.value.roomCodeInput, _uiState.value.username)) {
            _uiState.update { it.copy(message = "Joining room…") }
        }
    }

    fun leaveRoom() { signaling.leaveRoom() }

    fun disconnect() {
        signaling.disconnect()
        hostToken = null
        _uiState.update { it.copy(activeRoomCode = null, role = null, peerId = null, message = "Disconnected.") }
    }

    private fun handleEvent(event: NativeServerEvent) {
        when (event.type) {
            "hello-ack" -> _uiState.update {
                it.copy(peerId = event.peerId, message = "Protocol v1 negotiated. Required capabilities are available.")
            }
            "room-created" -> {
                hostToken = event.hostToken
                _uiState.update {
                    it.copy(activeRoomCode = event.roomCode, role = "Host", message = "Room created. Share the code with Speakers.")
                }
            }
            "room-joined" -> _uiState.update {
                it.copy(activeRoomCode = event.roomCode, role = "Speaker", message = "Joined the Host's room.")
            }
            "left-room", "room-closed" -> {
                hostToken = null
                _uiState.update { it.copy(activeRoomCode = null, role = null, message = "You are no longer in a room.") }
            }
            "peer-joined" -> _uiState.update { it.copy(message = "A Speaker joined the room.") }
            "error" -> _uiState.update { it.copy(message = event.message ?: event.code ?: "Signaling error.") }
        }
    }

    override fun onCleared() {
        signaling.disconnect()
        super.onCleared()
    }
}
