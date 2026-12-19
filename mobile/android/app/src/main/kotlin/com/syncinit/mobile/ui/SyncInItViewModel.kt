// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import android.app.Application
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.Uri
import android.os.IBinder
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.syncinit.mobile.network.NativeConnectionState
import com.syncinit.mobile.protocol.NativeChatMessage
import com.syncinit.mobile.service.NativePlaybackService
import dev.jamtrack.model.MusicTrack as CatalogTrack
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

data class NativeTrackUi(
    val track: com.syncinit.mobile.protocol.NativeTrack,
    val status: String = "Waiting",
    val localReady: Boolean = false,
    val readyPeers: Int = 0,
    val totalPeers: Int = 0,
)

data class SyncInItUiState(
    val connection: NativeConnectionState = NativeConnectionState.DISCONNECTED,
    val username: String = "Listener",
    val roomCodeInput: String = "",
    val activeRoomCode: String? = null,
    val role: String? = null,
    val peerId: String? = null,
    val message: String = "Connect to the native signaling service to get started.",
    val tracks: List<NativeTrackUi> = emptyList(),
    val chatMessages: List<NativeChatMessage> = emptyList(),
    val activeTrackId: String? = null,
    val isUploading: Boolean = false,
    val isPlaying: Boolean = false,
    val playbackMessage: String = "No audio loaded.",
    val playbackPositionMs: Long = 0L,
    val playbackDurationMs: Long = 0L,
    val clockRttMs: Double? = null,
    val clockOffsetMs: Double? = null,
    val timingOffsetMs: Int = 0,
    val catalogQuery: String = "",
    val catalogTracks: List<CatalogTrack> = emptyList(),
    val isSearchingCatalog: Boolean = false,
    val preparingCatalogTrackId: String? = null,
    val loopPlaylistEnabled: Boolean = false,
)

@OptIn(markerClass = [UnstableApi::class])
class SyncInItViewModel(application: Application) : AndroidViewModel(application) {
    private val app = application
    private val _uiState = MutableStateFlow(SyncInItUiState())
    val uiState = _uiState.asStateFlow()

    private var playbackService: NativePlaybackService? = null
    private var serviceStateJob: Job? = null
    private var bound = false

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            val serviceBinder = binder as? NativePlaybackService.LocalBinder ?: return
            val service = serviceBinder.service
            playbackService = service
            service.onUsernameChanged(_uiState.value.username)
            service.onRoomCodeChanged(_uiState.value.roomCodeInput)
            serviceStateJob?.cancel()
            serviceStateJob = viewModelScope.launch {
                service.uiState.collect { _uiState.value = it }
            }
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            serviceStateJob?.cancel()
            serviceStateJob = null
            playbackService = null
            _uiState.value = _uiState.value.copy(
                connection = NativeConnectionState.DISCONNECTED,
                isPlaying = false,
                message = "Background playback service disconnected. Reopen the app and reconnect.",
            )
        }

        override fun onBindingDied(name: ComponentName?) {
            onServiceDisconnected(name)
            if (bound) {
                runCatching { app.unbindService(this) }
                bound = false
            }
        }

        override fun onNullBinding(name: ComponentName?) {
            onServiceDisconnected(name)
        }
    }

    init {
        bindToService()
    }

    fun onUsernameChanged(value: String) {
        _uiState.value = _uiState.value.copy(username = value.take(32))
        playbackService?.onUsernameChanged(value)
    }

    fun onRoomCodeChanged(value: String) {
        val normalized = value.uppercase().filter(Char::isLetterOrDigit).take(8)
        _uiState.value = _uiState.value.copy(roomCodeInput = normalized)
        playbackService?.onRoomCodeChanged(normalized)
    }

    fun connect() {
        val intent = Intent(app, NativePlaybackService::class.java)
            .setAction(NativePlaybackService.ACTION_START)
        try {
            app.startForegroundService(intent)
            bindToService()
        } catch (error: Exception) {
            _uiState.value = _uiState.value.copy(
                connection = NativeConnectionState.FAILED,
                message = error.message ?: "Android could not start background playback.",
            )
        }
    }

    fun createRoom() {
        playbackService?.createRoom() ?: setServiceUnavailableMessage()
    }

    fun joinRoom() {
        playbackService?.joinRoom() ?: setServiceUnavailableMessage()
    }

    fun joinRoom(roomCode: String) {
        onRoomCodeChanged(roomCode)
        playbackService?.joinRoom() ?: setServiceUnavailableMessage()
    }

    fun uploadSelectedTrack(uri: Uri) {
        playbackService?.uploadSelectedTrack(uri) ?: setServiceUnavailableMessage()
    }

    fun onCatalogQueryChanged(value: String) {
        playbackService?.updateCatalogQuery(value) ?: setServiceUnavailableMessage()
    }

    fun searchCatalog() {
        playbackService?.searchCatalog() ?: setServiceUnavailableMessage()
    }

    fun addCatalogTrack(trackId: String) {
        playbackService?.addCatalogTrack(trackId) ?: setServiceUnavailableMessage()
    }

    fun selectTrack(trackId: String) {
        playbackService?.selectTrack(trackId) ?: setServiceUnavailableMessage()
    }

    fun play() {
        playbackService?.play() ?: setServiceUnavailableMessage()
    }

    fun pause() {
        playbackService?.pause() ?: setServiceUnavailableMessage()
    }

    fun seekTo(positionMs: Long) {
        playbackService?.seekTo(positionMs) ?: setServiceUnavailableMessage()
    }

    fun seekBy(seconds: Long) {
        playbackService?.seekBy(seconds) ?: setServiceUnavailableMessage()
    }

    fun setTimingOffsetMs(value: Int) {
        playbackService?.setTimingOffsetMs(value) ?: setServiceUnavailableMessage()
    }

    fun skipTrack(direction: Int) {
        playbackService?.skipTrack(direction) ?: setServiceUnavailableMessage()
    }

    fun setLoopPlaylistEnabled(enabled: Boolean) {
        playbackService?.setLoopPlaylistEnabled(enabled) ?: setServiceUnavailableMessage()
    }

    fun reorderTracks(trackIds: List<String>) {
        playbackService?.reorderTracks(trackIds) ?: setServiceUnavailableMessage()
    }

    fun shuffleTracks() {
        playbackService?.shuffleTracks() ?: setServiceUnavailableMessage()
    }

    fun sendChatMessage(message: String): Boolean =
        playbackService?.sendChatMessage(message) ?: false

    fun leaveRoom() {
        playbackService?.leaveRoom() ?: setServiceUnavailableMessage()
    }

    fun disconnect() {
        playbackService?.disconnect()
        if (playbackService == null) {
            app.stopService(Intent(app, NativePlaybackService::class.java))
            _uiState.value = SyncInItUiState(message = "Disconnected.")
        }
    }

    private fun bindToService() {
        if (bound) return
        bound = app.bindService(
            Intent(app, NativePlaybackService::class.java),
            serviceConnection,
            Context.BIND_AUTO_CREATE,
        )
    }

    private fun setServiceUnavailableMessage() {
        _uiState.value = _uiState.value.copy(message = "The background playback service is not connected. Tap Connect.")
    }

    override fun onCleared() {
        serviceStateJob?.cancel()
        if (bound) {
            runCatching { app.unbindService(serviceConnection) }
            bound = false
        }
        // The started service owns room state, networking and playback after the Activity leaves.
        super.onCleared()
    }
}
