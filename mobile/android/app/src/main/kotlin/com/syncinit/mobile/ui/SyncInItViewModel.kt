// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import android.app.Application
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.syncinit.mobile.BuildConfig
import com.syncinit.mobile.media.MediaTransferClient
import com.syncinit.mobile.network.NativeConnectionState
import com.syncinit.mobile.network.NativeSignalingClient
import com.syncinit.mobile.network.ServerClockEstimator
import com.syncinit.mobile.protocol.NativeServerEvent
import com.syncinit.mobile.protocol.NativeTrack
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlin.math.max
import kotlin.math.roundToLong

data class NativeTrackUi(
    val track: NativeTrack,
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
    val activeTrackId: String? = null,
    val isUploading: Boolean = false,
    val isPlaying: Boolean = false,
    val playbackMessage: String = "No audio loaded.",
    val clockRttMs: Double? = null,
    val clockOffsetMs: Double? = null,
)

class SyncInItViewModel(application: Application) : AndroidViewModel(application) {
    private val signaling = NativeSignalingClient()
    private val mediaTransfer = MediaTransferClient()
    private val player = ExoPlayer.Builder(application).build().apply {
        setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build(),
            true,
        )
    }
    private val scheduler = Handler(Looper.getMainLooper())
    private val scheduleToken = Any()
    private val _uiState = MutableStateFlow(SyncInItUiState())
    val uiState = _uiState.asStateFlow()

    private var hostToken: String? = null
    private var activeTrackId: String? = null
    private var serverClockOffsetMs: Double? = null
    private var bestClockRttMs = Double.POSITIVE_INFINITY
    private var clockProbeJob: Job? = null
    private var activeDownloadJob: Job? = null
    private val readyReported = mutableSetOf<String>()

    init {
        viewModelScope.launch {
            signaling.connectionState.collect { value ->
                _uiState.update { it.copy(connection = value) }
            }
        }
        viewModelScope.launch { signaling.events.collect(::handleEvent) }
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                when (playbackState) {
                    Player.STATE_READY -> reportLocalReady()
                    Player.STATE_BUFFERING -> _uiState.update {
                        it.copy(playbackMessage = "Buffering audio…", isPlaying = player.isPlaying)
                    }
                    Player.STATE_ENDED -> _uiState.update {
                        it.copy(playbackMessage = "Playback finished.", isPlaying = false)
                    }
                    Player.STATE_IDLE -> _uiState.update { it.copy(isPlaying = false) }
                }
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                _uiState.update {
                    it.copy(
                        isPlaying = isPlaying,
                        playbackMessage = if (isPlaying) "Playing on this device." else if (activeTrackId != null && readyReported.contains(activeTrackId)) "Ready · paused" else it.playbackMessage,
                    )
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                val message = error.message ?: "Android could not decode this audio file."
                _uiState.update { it.copy(playbackMessage = "Playback error: $message", isPlaying = false) }
                activeTrackId?.let { updateTrackStatus(it, "Playback error", false) }
            }
        })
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

    fun uploadSelectedTrack(uri: Uri) {
        val state = _uiState.value
        val roomCode = state.activeRoomCode
        val token = hostToken
        if (state.role != "Host" || roomCode == null || token == null || state.isUploading) {
            _uiState.update { it.copy(message = "Only the Host can upload an audio file.") }
            return
        }

        viewModelScope.launch {
            _uiState.update {
                it.copy(isUploading = true, message = "Uploading audio to the room…", playbackMessage = "Upload in progress.")
            }
            try {
                val track = mediaTransfer.uploadTrack(
                    getApplication(),
                    BuildConfig.MEDIA_BASE_URL,
                    roomCode,
                    token,
                    uri,
                )
                upsertTrack(track, "Preparing on this device…")
                prepareTrack(track, uri)
                _uiState.update {
                    it.copy(
                        isUploading = false,
                        message = "Uploaded ${track.name}. Wait for Speakers to finish preparing it.",
                    )
                }
            } catch (error: Throwable) {
                _uiState.update {
                    it.copy(isUploading = false, message = error.message ?: "Audio upload failed.")
                }
            }
        }
    }

    fun play() {
        val state = _uiState.value
        val trackId = activeTrackId ?: return
        if (state.role != "Host") return
        if (serverClockOffsetMs == null) {
            _uiState.update { it.copy(message = "Still measuring the server clock. Try again in a moment.") }
            return
        }
        if (!readyReported.contains(trackId)) {
            _uiState.update { it.copy(message = "This device is still preparing the audio.") }
            return
        }
        if (signaling.requestPlay(trackId, player.currentPosition.coerceAtLeast(0L) / 1000.0)) {
            _uiState.update { it.copy(message = "Waiting for every device to become ready…") }
        }
    }

    fun pause() {
        if (_uiState.value.role == "Host" && signaling.requestPause()) {
            _uiState.update { it.copy(message = "Pause scheduled for every device…") }
        }
    }

    fun leaveRoom() {
        signaling.leaveRoom()
        clearRoomState()
    }

    fun disconnect() {
        signaling.disconnect()
        hostToken = null
        clearRoomState()
        _uiState.update { it.copy(peerId = null, message = "Disconnected.") }
    }

    private fun handleEvent(event: NativeServerEvent) {
        when (event.type) {
            "hello-ack" -> _uiState.update {
                it.copy(peerId = event.peerId, message = "Protocol v1 negotiated. Create a room or join as a Speaker.")
            }
            "room-created" -> {
                hostToken = event.hostToken
                _uiState.update {
                    it.copy(
                        activeRoomCode = event.roomCode,
                        role = "Host",
                        tracks = event.tracks.map { NativeTrackUi(it) },
                        message = "Room created. Share the code, then choose one audio file.",
                    )
                }
                startClockSync()
            }
            "room-joined" -> {
                hostToken = null
                _uiState.update {
                    it.copy(
                        activeRoomCode = event.roomCode,
                        role = "Speaker",
                        tracks = event.tracks.map { NativeTrackUi(it) },
                        message = if (event.tracks.isEmpty()) "Joined the room. Waiting for the Host to upload audio." else "Joined the room. Preparing the current audio source…",
                    )
                }
                startClockSync()
                event.tracks.lastOrNull()?.let(::downloadAndPrepare)
            }
            "track-added" -> event.track?.let { track ->
                upsertTrack(track, if (_uiState.value.role == "Host") "Uploaded" else "Downloading…")
                if (_uiState.value.role == "Speaker") downloadAndPrepare(track)
            }
            "track-readiness" -> {
                val id = event.trackId
                if (id != null) {
                    _uiState.update { state ->
                        state.copy(tracks = state.tracks.map { item ->
                            if (item.track.id == id) item.copy(
                                readyPeers = event.readyPeers ?: item.readyPeers,
                                totalPeers = event.totalPeers ?: item.totalPeers,
                            ) else item
                        })
                    }
                }
            }
            "ntp-response" -> handleClockResponse(event)
            "schedule-play" -> schedulePlay(event)
            "schedule-pause" -> schedulePause(event)
            "play-scheduled" -> _uiState.update { it.copy(message = "All devices are ready. Playback start is scheduled.") }
            "pause-scheduled" -> _uiState.update { it.copy(message = "Playback pause is scheduled.") }
            "left-room", "room-closed" -> {
                hostToken = null
                clearRoomState()
                _uiState.update { it.copy(message = "You are no longer in a room.") }
            }
            "peer-joined" -> _uiState.update { it.copy(message = "A Speaker joined the room.") }
            "error" -> _uiState.update { it.copy(message = event.message ?: event.code ?: "Signaling error.") }
        }
    }

    private fun startClockSync() {
        clockProbeJob?.cancel()
        serverClockOffsetMs = null
        bestClockRttMs = Double.POSITIVE_INFINITY
        _uiState.update { it.copy(clockRttMs = null, clockOffsetMs = null) }
        clockProbeJob = viewModelScope.launch {
            repeat(CLOCK_PROBE_COUNT) {
                signaling.probeClock()
                delay(CLOCK_PROBE_INTERVAL_MS)
            }
        }
    }

    private fun handleClockResponse(event: NativeServerEvent) {
        val t0 = event.t0 ?: return
        val t1 = event.t1 ?: return
        val t2 = event.t2 ?: return
        val sample = ServerClockEstimator.estimate(t0, t1, t2, System.currentTimeMillis()) ?: return
        if (sample.roundTripMs >= bestClockRttMs) return

        bestClockRttMs = sample.roundTripMs
        serverClockOffsetMs = sample.serverMinusClientOffsetMs
        signaling.reportClockQuality(sample.roundTripMs, sample.serverMinusClientOffsetMs)
        _uiState.update {
            it.copy(
                clockRttMs = sample.roundTripMs,
                clockOffsetMs = sample.serverMinusClientOffsetMs,
                message = "Clock synchronized. Audio can be scheduled when every device is ready.",
            )
        }
    }

    private fun downloadAndPrepare(track: NativeTrack) {
        activeDownloadJob?.cancel()
        activeDownloadJob = viewModelScope.launch {
            updateTrackStatus(track.id, "Downloading…", false)
            _uiState.update { it.copy(message = "Downloading ${track.name} from the room…") }
            try {
                val file = mediaTransfer.downloadTrack(getApplication(), track)
                updateTrackStatus(track.id, "Preparing decoder…", false)
                prepareTrack(track, Uri.fromFile(file))
            } catch (error: Throwable) {
                updateTrackStatus(track.id, "Download failed", false)
                _uiState.update { it.copy(message = error.message ?: "Audio download failed.") }
            }
        }
    }

    private fun prepareTrack(track: NativeTrack, uri: Uri) {
        scheduler.removeCallbacksAndMessages(scheduleToken)
        activeTrackId = track.id
        readyReported.remove(track.id)
        updateTrackStatus(track.id, "Preparing decoder…", false)
        _uiState.update {
            it.copy(
                activeTrackId = track.id,
                isPlaying = false,
                playbackMessage = "Preparing audio decoder…",
            )
        }
        player.stop()
        player.clearMediaItems()
        player.setMediaItem(MediaItem.fromUri(uri))
        player.prepare()
    }

    private fun reportLocalReady() {
        val trackId = activeTrackId ?: return
        if (!readyReported.add(trackId)) return
        signaling.reportTrackReady(trackId)
        updateTrackStatus(trackId, "Ready on this device", true)
        _uiState.update { it.copy(playbackMessage = "Ready · waiting for the Host to start.") }
    }

    private fun schedulePlay(event: NativeServerEvent) {
        val trackId = event.trackId ?: return
        val serverTarget = event.serverTimeToExecute ?: return
        val offset = serverClockOffsetMs
        if (activeTrackId != trackId || !readyReported.contains(trackId)) {
            _uiState.update { it.copy(message = "Playback start received before this device was ready.") }
            return
        }
        if (offset == null) {
            _uiState.update { it.copy(message = "Playback start received before clock synchronization completed.") }
            return
        }
        val delayMs = max(0L, (serverTarget - offset - System.currentTimeMillis()).roundToLong())
        val positionMs = ((event.trackPositionSeconds ?: 0.0) * 1000.0).roundToLong().coerceAtLeast(0L)
        scheduler.removeCallbacksAndMessages(scheduleToken)
        scheduler.postAtTime({
            if (activeTrackId == trackId && player.playbackState == Player.STATE_READY) {
                player.seekTo(positionMs)
                player.play()
                _uiState.update { it.copy(message = "Synchronized play command executed.") }
            }
        }, scheduleToken, SystemClock.uptimeMillis() + delayMs)
    }

    private fun schedulePause(event: NativeServerEvent) {
        val serverTarget = event.serverTimeToExecute ?: return
        val offset = serverClockOffsetMs
        if (offset == null) {
            _uiState.update { it.copy(message = "Pause received before clock synchronization completed.") }
            return
        }
        val delayMs = max(0L, (serverTarget - offset - System.currentTimeMillis()).roundToLong())
        val positionMs = ((event.trackPositionSeconds ?: player.currentPosition / 1000.0) * 1000.0)
            .roundToLong().coerceAtLeast(0L)
        scheduler.removeCallbacksAndMessages(scheduleToken)
        scheduler.postAtTime({
            player.pause()
            player.seekTo(positionMs)
            _uiState.update { it.copy(message = "Synchronized pause command executed.") }
        }, scheduleToken, SystemClock.uptimeMillis() + delayMs)
    }

    private fun upsertTrack(track: NativeTrack, status: String) {
        _uiState.update { state ->
            val existing = state.tracks.indexOfFirst { it.track.id == track.id }
            val next = NativeTrackUi(track = track, status = status)
            if (existing < 0) state.copy(tracks = state.tracks + next)
            else state.copy(tracks = state.tracks.toMutableList().also { it[existing] = it[existing].copy(track = track, status = status) })
        }
    }

    private fun updateTrackStatus(trackId: String, status: String, ready: Boolean) {
        _uiState.update { state ->
            state.copy(tracks = state.tracks.map { item ->
                if (item.track.id == trackId) item.copy(status = status, localReady = ready) else item
            })
        }
    }

    private fun clearRoomState() {
        activeDownloadJob?.cancel()
        clockProbeJob?.cancel()
        scheduler.removeCallbacksAndMessages(scheduleToken)
        hostToken = null
        activeTrackId = null
        serverClockOffsetMs = null
        bestClockRttMs = Double.POSITIVE_INFINITY
        readyReported.clear()
        player.stop()
        player.clearMediaItems()
        _uiState.update {
            it.copy(
                activeRoomCode = null,
                role = null,
                tracks = emptyList(),
                activeTrackId = null,
                isUploading = false,
                isPlaying = false,
                playbackMessage = "No audio loaded.",
                clockRttMs = null,
                clockOffsetMs = null,
            )
        }
    }

    override fun onCleared() {
        scheduler.removeCallbacksAndMessages(scheduleToken)
        player.release()
        signaling.disconnect()
        super.onCleared()
    }

    companion object {
        private const val CLOCK_PROBE_COUNT = 8
        private const val CLOCK_PROBE_INTERVAL_MS = 180L
    }
}
