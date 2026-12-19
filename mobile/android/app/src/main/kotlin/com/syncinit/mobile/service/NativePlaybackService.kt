// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.service

import android.app.Notification
import androidx.annotation.OptIn
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import com.syncinit.mobile.BuildConfig
import com.syncinit.mobile.MainActivity
import com.syncinit.mobile.media.MediaTransferClient
import com.syncinit.mobile.network.NativeConnectionState
import com.syncinit.mobile.network.NativeSignalingClient
import com.syncinit.mobile.network.ServerClockEstimator
import com.syncinit.mobile.protocol.NativeChatMessage
import com.syncinit.mobile.protocol.NativeServerEvent
import com.syncinit.mobile.protocol.NativeTrack
import com.syncinit.mobile.ui.NativeTrackUi
import com.syncinit.mobile.ui.SyncInItUiState
import dev.jamtrack.JamTrack
import dev.jamtrack.cache.AudioCache
import dev.jamtrack.cache.AudioDownloadManager
import dev.jamtrack.provider.InternetArchiveProvider
import dev.jamtrack.provider.ProviderRegistry
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlin.math.max
import kotlin.math.roundToLong

@OptIn(markerClass = [UnstableApi::class])
class NativePlaybackService : Service() {
    inner class LocalBinder : Binder() {
        val service: NativePlaybackService get() = this@NativePlaybackService
    }

    private val binder = LocalBinder()
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val scheduler = Handler(Looper.getMainLooper())
    private val scheduleToken = Any()
    private val _uiState = MutableStateFlow(SyncInItUiState())
    val uiState = _uiState.asStateFlow()

    private lateinit var signaling: NativeSignalingClient
    private lateinit var mediaTransfer: MediaTransferClient
    private lateinit var jamTrack: JamTrack
    private lateinit var jamTrackCache: AudioCache
    private lateinit var player: ExoPlayer
    private lateinit var preloader: ExoPlayer
    private var hostToken: String? = null
    private var activeTrackId: String? = null
    private var serverClockOffsetMs: Double? = null
    private var bestClockRttMs = Double.POSITIVE_INFINITY
    private var clockProbeJob: Job? = null
    private var activeDownloadJob: Job? = null
    private var preloadJob: Job? = null
    private var preloadingTrackId: String? = null
    private val preloadQueue = linkedMapOf<String, NativeTrack>()
    private val preloadCompletions = mutableMapOf<String, CompletableDeferred<Unit>>()
    private val preloadedTrackIds = mutableSetOf<String>()
    private var selectionGeneration = 0L
    private var playbackProgressJob: Job? = null
    private var trackLoadGeneration = 0L
    private val readyReported = mutableSetOf<String>()
    private val serverReadyTrackIds = mutableSetOf<String>()
    private val readyRegistrationJobs = mutableMapOf<String, Job>()
    private var autoPlayAfterReadinessTrackId: String? = null
    private var foregroundStarted = false

    override fun onCreate() {
        super.onCreate()
        _uiState.update {
            it.copy(
                timingOffsetMs = getSharedPreferences(TIMING_PREFERENCES_NAME, MODE_PRIVATE)
                    .getInt(TIMING_OFFSET_KEY, 0)
                    .coerceIn(TIMING_OFFSET_MIN_MS, TIMING_OFFSET_MAX_MS),
            )
        }
        createNotificationChannel()
        signaling = NativeSignalingClient()
        mediaTransfer = MediaTransferClient()
        jamTrackCache = AudioCache(
            directory = File(cacheDir, "jam-track"),
            maxBytes = 200L * 1024 * 1024,
            maxAgeMillis = 6L * 60 * 60 * 1000,
        )
        jamTrackCache.cleanup()
        val providerRegistry = ProviderRegistry().apply {
            register(InternetArchiveProvider(maxFileBytes = MediaTransferClient.MAX_TRACK_BYTES))
        }
        jamTrack = JamTrack(
            providers = providerRegistry,
            downloader = AudioDownloadManager(
                cache = jamTrackCache,
                maxTrackBytes = MediaTransferClient.MAX_TRACK_BYTES,
            ),
        )
        player = ExoPlayer.Builder(this)
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build()
            .apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(C.USAGE_MEDIA)
                        .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                        .build(),
                    true,
                )
            }
        preloader = ExoPlayer.Builder(this)
            .build()
            .apply { volume = 0f }

        serviceScope.launch {
            signaling.connectionState.collect { connection ->
                _uiState.update { it.copy(connection = connection) }
            }
        }
        serviceScope.launch { signaling.events.collect(::handleEvent) }
        serviceScope.launch { _uiState.collect(::updateNotification) }

        player.addListener(object : Player.Listener {
            override fun onTimelineChanged(timeline: androidx.media3.common.Timeline, reason: Int) {
                refreshPlaybackProgress()
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                refreshPlaybackProgress()
                when (playbackState) {
                    Player.STATE_READY -> reportLocalReady()
                    Player.STATE_BUFFERING -> _uiState.update {
                        it.copy(playbackMessage = "Buffering audio…", isPlaying = player.isPlaying)
                    }
                    Player.STATE_ENDED -> {
                        handlePlaylistTrackEnded()
                        _uiState.update {
                            it.copy(
                                playbackMessage = if (it.loopPlaylistEnabled) "Preparing the next playlist track…" else "Playback finished.",
                                isPlaying = false,
                            )
                        }
                    }
                    Player.STATE_IDLE -> _uiState.update { it.copy(isPlaying = false) }
                }
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                trackPlaybackProgress(isPlaying)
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

    override fun onBind(intent: Intent?): IBinder = binder

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_END_SESSION -> endSession()
            ACTION_START, null -> {
                enterForeground()
                signaling.connect()
            }
        }
        return START_NOT_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Do not stop the explicitly started service when the user dismisses the Activity task.
        super.onTaskRemoved(rootIntent)
    }

    fun onUsernameChanged(value: String) = _uiState.update { it.copy(username = value.take(32)) }

    fun onRoomCodeChanged(value: String) = _uiState.update {
        it.copy(roomCodeInput = value.uppercase().filter(Char::isLetterOrDigit).take(8))
    }

    fun setLoopPlaylistEnabled(enabled: Boolean) {
        if (_uiState.value.role != "Host") return
        _uiState.update {
            it.copy(
                loopPlaylistEnabled = enabled,
                message = if (enabled) "Playlist loop enabled. Tracks will advance together." else "Playlist loop disabled.",
            )
        }
    }

    fun setTimingOffsetMs(value: Int) {
        val previousOffset = _uiState.value.timingOffsetMs
        val offset = value.coerceIn(TIMING_OFFSET_MIN_MS, TIMING_OFFSET_MAX_MS)
        val adjustmentMs = offset - previousOffset

        // Apply calibration immediately to an active local playback timeline.
        // Positive offsets delay this device, so its local position moves backwards.
        if (adjustmentMs != 0 && activeTrackId != null && player.isPlaying) {
            val duration = player.duration
            val maximum = if (duration > 0L && duration != C.TIME_UNSET) duration else Long.MAX_VALUE
            val adjustedPosition = (player.currentPosition - adjustmentMs).coerceIn(0L, maximum)
            player.seekTo(adjustedPosition)
        }

        getSharedPreferences(TIMING_PREFERENCES_NAME, MODE_PRIVATE)
            .edit()
            .putInt(TIMING_OFFSET_KEY, offset)
            .apply()
        _uiState.update { it.copy(timingOffsetMs = offset) }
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
        serviceScope.launch {
            _uiState.update {
                it.copy(isUploading = true, message = "Uploading audio to the room…", playbackMessage = "Upload in progress.")
            }
            try {
                val track = mediaTransfer.uploadTrack(
                    this@NativePlaybackService,
                    BuildConfig.MEDIA_BASE_URL,
                    roomCode,
                    token,
                    uri,
                )
                _uiState.update {
                    it.copy(isUploading = false, message = "Uploaded ${track.name} to the queue. Current playback was left unchanged.")
                }
            } catch (error: Throwable) {
                _uiState.update {
                    it.copy(isUploading = false, message = error.message ?: "Audio upload failed.")
                }
            }
        }
    }


    fun updateCatalogQuery(value: String) {
        _uiState.update { it.copy(catalogQuery = value.take(100)) }
    }

    fun searchCatalog() {
        val state = _uiState.value
        if (state.role != "Host") {
            _uiState.update { it.copy(message = "Only the Host can search for music.") }
            return
        }
        val query = state.catalogQuery.trim()
        if (query.length < 2) {
            _uiState.update { it.copy(message = "Enter at least two characters to search.") }
            return
        }
        if (state.isSearchingCatalog || state.isUploading) return

        serviceScope.launch {
            _uiState.update {
                it.copy(
                    isSearchingCatalog = true,
                    catalogTracks = emptyList(),
                    message = "Searching Internet Archive…",
                )
            }
            try {
                val result = jamTrack.search(query, limitPerProvider = 30)
                _uiState.update {
                    it.copy(
                        isSearchingCatalog = false,
                        catalogTracks = result.tracks,
                        message = when {
                            result.tracks.isNotEmpty() -> "Found ${result.tracks.size} eligible tracks. Review the source and licence before adding."
                            result.failures.isNotEmpty() -> "The music provider could not complete the search. Try again later."
                            else -> "No tracks with supported redistribution licences were found."
                        },
                    )
                }
            } catch (error: CancellationException) {
                _uiState.update { it.copy(isSearchingCatalog = false) }
                throw error
            } catch (error: Throwable) {
                _uiState.update {
                    it.copy(
                        isSearchingCatalog = false,
                        message = error.message ?: "Music search failed.",
                    )
                }
            }
        }
    }

    fun addCatalogTrack(trackId: String) {
        val state = _uiState.value
        val selection = state.catalogTracks.firstOrNull { it.id == trackId }
        val roomCode = state.activeRoomCode
        val token = hostToken
        if (state.role != "Host" || roomCode == null || token == null) {
            _uiState.update { it.copy(message = "Only the Host can add catalogue tracks.") }
            return
        }
        if (selection == null) {
            _uiState.update { it.copy(message = "That catalogue result is no longer available. Search again.") }
            return
        }
        if (state.isUploading || state.preparingCatalogTrackId != null) return

        serviceScope.launch {
            _uiState.update {
                it.copy(
                    isUploading = true,
                    preparingCatalogTrackId = trackId,
                    message = "Preparing ${selection.title}…",
                    playbackMessage = "Preparing catalogue audio.",
                )
            }
            try {
                val prepared = jamTrack.prepareForSession(selection)
                val current = _uiState.value
                check(
                    current.role == "Host" &&
                        current.activeRoomCode == roomCode &&
                        hostToken == token
                ) { "The room changed while the catalogue track was being prepared. Search and add it again." }

                val uploaded = mediaTransfer.uploadTrack(
                    baseUrl = BuildConfig.MEDIA_BASE_URL,
                    roomCode = roomCode,
                    hostToken = token,
                    file = prepared.file,
                    fileName = prepared.fileName,
                    contentType = prepared.contentType,
                )
                _uiState.update {
                    it.copy(
                        isUploading = false,
                        preparingCatalogTrackId = null,
                        message = "Uploaded ${uploaded.name} to the room queue. Current playback was left unchanged.",
                    )
                }
            } catch (error: CancellationException) {
                _uiState.update {
                    it.copy(isUploading = false, preparingCatalogTrackId = null)
                }
                throw error
            } catch (error: Throwable) {
                _uiState.update {
                    it.copy(
                        isUploading = false,
                        preparingCatalogTrackId = null,
                        message = error.message ?: "Could not prepare or upload the catalogue track.",
                    )
                }
            }
        }
    }

    fun selectTrack(trackId: String) {
        val state = _uiState.value
        if (state.role != "Host") return
        autoPlayAfterReadinessTrackId = null
        val selected = state.tracks.firstOrNull { it.track.id == trackId }?.track
        if (selected == null) {
            _uiState.update { it.copy(message = "That track is no longer in this room.") }
            return
        }
        if (selected.id == activeTrackId) return
        if (signaling.selectTrack(trackId)) {
            _uiState.update { it.copy(message = "Switching everyone to ${selected.name}…") }
        }
    }

    fun play() {
        val state = _uiState.value
        val trackId = activeTrackId ?: return
        if (state.role != "Host") return
        if (player.playbackState != Player.STATE_READY ||
            !readyReported.contains(trackId) ||
            !serverReadyTrackIds.contains(trackId)
        ) {
            _uiState.update {
                it.copy(message = "Waiting for this device's readiness to be confirmed by the room.")
            }
            return
        }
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

    fun sendChatMessage(message: String): Boolean {
        val body = message.trim().take(500)
        if (body.isBlank() || _uiState.value.activeRoomCode == null) return false
        return signaling.sendChatMessage(body)
    }

    private fun appendChatMessage(message: NativeChatMessage) {
        _uiState.update { state ->
            if (state.chatMessages.any { it.id == message.id }) state
            else state.copy(chatMessages = (state.chatMessages + message).takeLast(100))
        }
    }

    fun leaveRoom() {
        signaling.leaveRoom()
        clearRoomState()
    }

    fun disconnect() = endSession()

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
                        tracks = event.tracks.map { track -> NativeTrackUi(track) },
                        chatMessages = event.chatMessages,
                        message = "Room created. Share the code and add a song.",
                    )
                }
                startClockSync()
                initializeRoomTracks(event)
            }
            "room-joined" -> {
                hostToken = null
                _uiState.update {
                    it.copy(
                        activeRoomCode = event.roomCode,
                        role = "Speaker",
                        tracks = event.tracks.map { track -> NativeTrackUi(track) },
                        chatMessages = event.chatMessages,
                        message = if (event.tracks.isEmpty()) "Joined room. Waiting for a song." else "Joined room. Preparing the queue…",
                    )
                }
                startClockSync()
                initializeRoomTracks(event)
            }
            "track-added" -> event.track?.let { track ->
                // Download and decode each new queue item without disturbing the active player.
                upsertTrack(track, "Preparing on this device…")
                queueTrackForPreload(track)
            }
            "track-selected" -> {
                val selectedId = event.trackId
                val selected = _uiState.value.tracks.firstOrNull { it.track.id == selectedId }?.track
                if (selected != null) {
                    prepareSelectedTrack(selected)
                } else {
                    _uiState.update { it.copy(message = "The selected track is no longer available.") }
                }
            }
            "tracks-updated" -> {
                val activeId = activeTrackId
                val updatedIds = event.tracks.mapTo(mutableSetOf()) { it.id }
                _uiState.update { state ->
                    state.copy(tracks = event.tracks.map { track ->
                        state.tracks.firstOrNull { it.track.id == track.id }?.copy(track = track)
                            ?: NativeTrackUi(track)
                    })
                }
                if (activeId != null && activeId !in updatedIds) {
                    activeDownloadJob?.cancel()
                    activeDownloadJob = null
                    trackLoadGeneration++
                    activeTrackId = null
                    readyReported.clear()
                    scheduler.removeCallbacksAndMessages(scheduleToken)
                    player.stop()
                    player.clearMediaItems()
                    _uiState.update {
                        it.copy(activeTrackId = null, isPlaying = false, playbackMessage = "No audio loaded.")
                    }
                }
            }
            "track-readiness" -> {
                val id = event.trackId
                if (id != null) {
                    val localPeerId = _uiState.value.peerId
                    val localReadyOnServer = localPeerId != null && localPeerId in event.readyPeerIds
                    if (localReadyOnServer) {
                        serverReadyTrackIds.add(id)
                        readyRegistrationJobs.remove(id)?.cancel()
                    } else {
                        serverReadyTrackIds.remove(id)
                        if (activeTrackId == id && readyReported.contains(id)) {
                            registerTrackReadyUntilAcknowledged(id)
                        }
                    }
                    _uiState.update { state ->
                        state.copy(tracks = state.tracks.map { item ->
                            if (item.track.id == id) item.copy(
                                readyPeers = event.readyPeers ?: item.readyPeers,
                                totalPeers = event.totalPeers ?: item.totalPeers,
                            ) else item
                        })
                    }

                    val allDevicesReady = event.readyPeers != null &&
                        event.totalPeers != null &&
                        event.readyPeers >= event.totalPeers
                    if (autoPlayAfterReadinessTrackId == id &&
                        localReadyOnServer &&
                        allDevicesReady &&
                        activeTrackId == id
                    ) {
                        autoPlayAfterReadinessTrackId = null
                        play()
                    }
                }
            }
            "chat-message" -> event.chat?.let(::appendChatMessage)
            "ntp-response" -> handleClockResponse(event)
            "schedule-play" -> schedulePlay(event)
            "schedule-pause" -> schedulePause(event)
            "play-scheduled" -> _uiState.update { it.copy(message = "All devices are ready. Playback start is scheduled.") }
            "pause-scheduled" -> _uiState.update { it.copy(message = "Playback pause is scheduled.") }
            "seek-scheduled" -> _uiState.update { it.copy(message = "Playback position updated across the room.") }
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
        clockProbeJob = serviceScope.launch {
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

    private fun initializeRoomTracks(event: NativeServerEvent) {
        val selected = event.playbackTrackId?.let { id -> event.tracks.firstOrNull { it.id == id } }
        if (selected != null) {
            downloadAndPrepare(selected)
        }
        event.tracks.filterNot { it.id == selected?.id }.forEach(::queueTrackForPreload)
    }

    private fun queueTrackForPreload(track: NativeTrack) {
        if (track.id == activeTrackId || readyReported.contains(track.id) ||
            preloadedTrackIds.contains(track.id) || track.id == preloadingTrackId
        ) return
        preloadQueue[track.id] = track
        preloadCompletions.getOrPut(track.id) { CompletableDeferred() }
        if (preloadJob?.isActive == true) return

        preloadJob = serviceScope.launch {
            while (preloadQueue.isNotEmpty()) {
                val next = preloadQueue.entries.first()
                preloadQueue.remove(next.key)
                val queuedTrack = next.value
                if (queuedTrack.id == activeTrackId || readyReported.contains(queuedTrack.id) ||
                    preloadedTrackIds.contains(queuedTrack.id)
                ) {
                    preloadCompletions.remove(queuedTrack.id)?.complete(Unit)
                    continue
                }

                preloadingTrackId = queuedTrack.id
                try {
                    updateTrackStatus(queuedTrack.id, "Downloading…", false)
                    val file = mediaTransfer.downloadTrack(this@NativePlaybackService, queuedTrack)
                    if (queuedTrack.id != activeTrackId) {
                        updateTrackStatus(queuedTrack.id, "Decoding…", false)
                        decodePreloadedTrack(queuedTrack, file)
                        if (queuedTrack.id != activeTrackId) {
                            preloadedTrackIds.add(queuedTrack.id)
                            updateTrackStatus(queuedTrack.id, "Ready on this device", true)
                        }
                    }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Throwable) {
                    if (queuedTrack.id != activeTrackId) {
                        updateTrackStatus(queuedTrack.id, "Preparation failed", false)
                    }
                } finally {
                    preloadingTrackId = null
                    preloadCompletions.remove(queuedTrack.id)?.complete(Unit)
                    preloader.pause()
                    preloader.stop()
                    preloader.clearMediaItems()
                }
            }
        }
    }

    private fun prepareSelectedTrack(track: NativeTrack) {
        readyRegistrationJobs.values.forEach { it.cancel() }
        readyRegistrationJobs.clear()
        resetTrackReadiness(track.id)
        selectionGeneration++
        val generation = selectionGeneration
        val completion = preloadCompletions[track.id]
        if (completion == null || completion.isCompleted) {
            downloadAndPrepare(track)
            return
        }

        if (preloadingTrackId != track.id) {
            val queued = preloadQueue.remove(track.id)
            if (queued != null) {
                val remaining = preloadQueue.toMap()
                preloadQueue.clear()
                preloadQueue[track.id] = queued
                remaining.forEach { (id, item) -> preloadQueue[id] = item }
            }
        }
        serviceScope.launch {
            completion.await()
            if (generation == selectionGeneration) downloadAndPrepare(track)
        }
    }

    private suspend fun decodePreloadedTrack(track: NativeTrack, file: java.io.File) {
        val prepared = CompletableDeferred<Unit>()
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_READY) prepared.complete(Unit)
            }

            override fun onPlayerError(error: PlaybackException) {
                prepared.completeExceptionally(error)
            }
        }
        preloader.addListener(listener)
        try {
            preloader.pause()
            preloader.stop()
            preloader.clearMediaItems()
            preloader.setMediaItem(
                MediaItem.Builder()
                    .setUri(Uri.fromFile(file))
                    .setMediaMetadata(
                        MediaMetadata.Builder()
                            .setTitle(track.name)
                            .setArtist("Sync In It queue")
                            .build(),
                    )
                    .build(),
            )
            preloader.prepare()
            withTimeout(45_000L) { prepared.await() }
        } finally {
            preloader.removeListener(listener)
            preloader.pause()
            preloader.stop()
            preloader.clearMediaItems()
        }
    }

    private fun downloadAndPrepare(track: NativeTrack) {
        preloadQueue.remove(track.id)
        activeDownloadJob?.cancel()
        val generation = ++trackLoadGeneration
        scheduler.removeCallbacksAndMessages(scheduleToken)
        player.pause()
        player.stop()
        player.clearMediaItems()
        activeTrackId = track.id
        resetTrackReadiness(track.id)
        _uiState.update {
            it.copy(
                activeTrackId = track.id,
                isPlaying = false,
                playbackPositionMs = 0L,
                playbackDurationMs = 0L,
                playbackMessage = "Loading ${track.name}…",
                message = "Preparing ${track.name} on this device…",
            )
        }

        activeDownloadJob = serviceScope.launch {
            updateTrackStatus(track.id, "Downloading…", false)
            try {
                val file = mediaTransfer.downloadTrack(this@NativePlaybackService, track)
                if (generation != trackLoadGeneration) return@launch
                updateTrackStatus(track.id, "Preparing decoder…", false)
                prepareTrack(track, Uri.fromFile(file))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Throwable) {
                if (generation != trackLoadGeneration) return@launch
                activeTrackId = null
                updateTrackStatus(track.id, "Download failed", false)
                _uiState.update {
                    it.copy(
                        activeTrackId = null,
                        isPlaying = false,
                        playbackMessage = "Could not load this track.",
                        message = error.message ?: "Audio download failed.",
                    )
                }
            } finally {
                if (generation == trackLoadGeneration) activeDownloadJob = null
            }
        }
    }

    private fun prepareTrack(track: NativeTrack, uri: Uri) {
        scheduler.removeCallbacksAndMessages(scheduleToken)
        activeTrackId = track.id
        resetTrackReadiness(track.id)
        updateTrackStatus(track.id, "Preparing decoder…", false)
        _uiState.update {
            it.copy(
                activeTrackId = track.id,
                isPlaying = false,
                playbackPositionMs = 0L,
                playbackDurationMs = 0L,
                playbackMessage = "Preparing audio decoder…",
            )
        }
        player.pause()
        player.stop()
        player.clearMediaItems()
        player.setMediaItem(
            MediaItem.Builder()
                .setMediaId(track.id)
                .setUri(uri)
                .setMediaMetadata(
                    MediaMetadata.Builder()
                        .setTitle(track.name)
                        .setArtist("Sync In It room")
                        .build(),
                )
                .build(),
        )
        player.prepare()
    }

    private fun resetTrackReadiness(trackId: String) {
        readyReported.remove(trackId)
        serverReadyTrackIds.remove(trackId)
        readyRegistrationJobs.remove(trackId)?.cancel()
        updateTrackStatus(trackId, "Preparing on this device…", false)
    }

    private fun reportTrackReady(trackId: String) {
        if (activeTrackId != trackId ||
            player.playbackState != Player.STATE_READY ||
            player.currentMediaItem?.mediaId != trackId
        ) return
        readyReported.add(trackId)
        updateTrackStatus(trackId, "Ready on this device", true)
        registerTrackReadyUntilAcknowledged(trackId)
    }

    private fun registerTrackReadyUntilAcknowledged(trackId: String) {
        if (serverReadyTrackIds.contains(trackId) || activeTrackId != trackId ||
            player.playbackState != Player.STATE_READY ||
            player.currentMediaItem?.mediaId != trackId ||
            readyRegistrationJobs[trackId]?.isActive == true
        ) return

        readyRegistrationJobs[trackId] = serviceScope.launch {
            repeat(TRACK_READY_MAX_ATTEMPTS) {
                if (activeTrackId != trackId ||
                    player.playbackState != Player.STATE_READY ||
                    player.currentMediaItem?.mediaId != trackId
                ) return@launch

                signaling.reportTrackReady(trackId)
                delay(TRACK_READY_RETRY_INTERVAL_MS)
                if (serverReadyTrackIds.contains(trackId)) return@launch
            }
            readyRegistrationJobs.remove(trackId)
            if (activeTrackId == trackId && !serverReadyTrackIds.contains(trackId)) {
                _uiState.update {
                    it.copy(message = "This device loaded the audio, but the room did not confirm readiness. Check the connection.")
                }
            }
        }
    }

    private fun reportLocalReady() {
        val trackId = activeTrackId ?: return
        if (player.currentMediaItem?.mediaId != trackId) return
        reportTrackReady(trackId)
        _uiState.update { it.copy(playbackMessage = "Ready · waiting for the Host to start.") }
    }

    fun seekBy(seconds: Long) {
        if (_uiState.value.role != "Host") return
        val trackId = activeTrackId ?: return
        val duration = player.duration
        val proposed = player.currentPosition + seconds * 1000L
        val position = if (duration > 0L && duration != C.TIME_UNSET) proposed.coerceIn(0L, duration)
            else proposed.coerceAtLeast(0L)
        seekTo(trackId, position)
    }

    fun seekTo(positionMs: Long) {
        if (_uiState.value.role != "Host") return
        val trackId = activeTrackId ?: return
        seekTo(trackId, positionMs)
    }

    private fun seekTo(trackId: String, positionMs: Long) {
        val duration = player.duration
        val maximum = if (duration > 0L && duration != C.TIME_UNSET) duration else Long.MAX_VALUE
        val safePosition = positionMs.coerceIn(0L, maximum)
        if (signaling.requestSeek(trackId, safePosition / 1000.0)) {
            _uiState.update { it.copy(message = "Synchronizing playback position…") }
        }
    }

    fun reorderTracks(trackIds: List<String>) {
        val state = _uiState.value
        if (state.role != "Host") return
        val currentIds = state.tracks.map { it.track.id }
        if (trackIds.size != currentIds.size ||
            trackIds.toSet().size != currentIds.size ||
            trackIds.any { it !in currentIds }
        ) {
            _uiState.update { it.copy(message = "The new playlist order is invalid.") }
            return
        }
        if (trackIds == currentIds) return
        if (signaling.reorderTracks(trackIds)) {
            _uiState.update { it.copy(message = "Session playlist order updated for everyone.") }
        }
    }

    fun shuffleTracks() {
        val ids = _uiState.value.tracks.map { it.track.id }
        if (_uiState.value.role != "Host" || ids.size < 2) return
        val shuffled = ids.shuffled().let { result ->
            if (result == ids) result.drop(1) + result.first() else result
        }
        reorderTracks(shuffled)
    }

    fun skipTrack(direction: Int) {
        val state = _uiState.value
        if (state.role != "Host" || direction == 0) return
        val tracks = state.tracks
        val currentIndex = tracks.indexOfFirst { it.track.id == activeTrackId }
        if (currentIndex < 0) return
        val step = if (direction < 0) -1 else 1
        val target = tracks.getOrNull(currentIndex + step)
            ?: if (state.loopPlaylistEnabled) {
                if (step > 0) tracks.firstOrNull() else tracks.lastOrNull()
            } else {
                null
            }
            ?: return
        selectTrack(target.track.id)
    }

    private fun handlePlaylistTrackEnded() {
        val state = _uiState.value
        if (state.role != "Host" || !state.loopPlaylistEnabled) return
        val tracks = state.tracks
        val currentIndex = tracks.indexOfFirst { it.track.id == activeTrackId }
        if (currentIndex < 0 || tracks.isEmpty()) return

        val next = tracks.getOrNull(currentIndex + 1) ?: tracks.first()
        if (next.track.id == activeTrackId) {
            seekTo(next.track.id, 0L)
            return
        }

        autoPlayAfterReadinessTrackId = next.track.id
        if (signaling.selectTrack(next.track.id)) {
            _uiState.update { it.copy(message = "Loading ${next.track.name} for synchronized playback…") }
        } else {
            autoPlayAfterReadinessTrackId = null
        }
    }

    private fun refreshPlaybackProgress() {
        if (!::player.isInitialized) return
        val duration = player.duration.takeIf { it > 0L && it != C.TIME_UNSET } ?: 0L
        val position = player.currentPosition.coerceAtLeast(0L)
        _uiState.update { it.copy(playbackPositionMs = position, playbackDurationMs = duration) }
    }

    private fun trackPlaybackProgress(isPlaying: Boolean) {
        playbackProgressJob?.cancel()
        if (isPlaying) {
            playbackProgressJob = serviceScope.launch {
                while (player.isPlaying) {
                    refreshPlaybackProgress()
                    delay(250L)
                }
                refreshPlaybackProgress()
            }
        } else {
            refreshPlaybackProgress()
        }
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
        val timingNudgeMs = _uiState.value.timingOffsetMs.toLong()
        val delayMs = max(
            0L,
            (serverTarget - offset - System.currentTimeMillis() + timingNudgeMs).roundToLong(),
        )
        val positionMs = ((event.trackPositionSeconds ?: 0.0) * 1000.0).roundToLong().coerceAtLeast(0L)
        scheduler.removeCallbacksAndMessages(scheduleToken)
        scheduler.postAtTime({
            val canStart = player.playbackState == Player.STATE_READY ||
                player.playbackState == Player.STATE_ENDED
            if (activeTrackId == trackId && canStart) {
                player.seekTo(positionMs)
                player.play()
                refreshPlaybackProgress()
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
        val timingNudgeMs = _uiState.value.timingOffsetMs.toLong()
        val delayMs = max(
            0L,
            (serverTarget - offset - System.currentTimeMillis() + timingNudgeMs).roundToLong(),
        )
        val positionMs = ((event.trackPositionSeconds ?: player.currentPosition / 1000.0) * 1000.0)
            .roundToLong().coerceAtLeast(0L)
        scheduler.removeCallbacksAndMessages(scheduleToken)
        scheduler.postAtTime({
            player.pause()
            player.seekTo(positionMs)
            refreshPlaybackProgress()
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
        activeDownloadJob = null
        preloadJob?.cancel()
        preloadJob = null
        preloadQueue.clear()
        preloadCompletions.values.forEach { it.cancel() }
        preloadCompletions.clear()
        preloadedTrackIds.clear()
        selectionGeneration++
        preloadingTrackId = null
        playbackProgressJob?.cancel()
        playbackProgressJob = null
        preloader.stop()
        preloader.clearMediaItems()
        trackLoadGeneration++
        clockProbeJob?.cancel()
        scheduler.removeCallbacksAndMessages(scheduleToken)
        hostToken = null
        activeTrackId = null
        serverClockOffsetMs = null
        bestClockRttMs = Double.POSITIVE_INFINITY
        readyReported.clear()
        readyRegistrationJobs.values.forEach { it.cancel() }
        readyRegistrationJobs.clear()
        serverReadyTrackIds.clear()
        autoPlayAfterReadinessTrackId = null
        player.stop()
        player.clearMediaItems()
        _uiState.update {
            it.copy(
                activeRoomCode = null,
                role = null,
                tracks = emptyList(),
                chatMessages = emptyList(),
                activeTrackId = null,
                isUploading = false,
                isPlaying = false,
                playbackMessage = "No audio loaded.",
                playbackPositionMs = 0L,
                playbackDurationMs = 0L,
                clockRttMs = null,
                clockOffsetMs = null,
                loopPlaylistEnabled = false,
            )
        }
    }

    private fun endSession() {
        signaling.disconnect()
        clearRoomState()
        hostToken = null
        _uiState.update { it.copy(peerId = null, message = "Session ended.") }
        if (foregroundStarted) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            foregroundStarted = false
        }
        stopSelf()
    }

    private fun enterForeground() {
        if (foregroundStarted) {
            updateNotification(_uiState.value)
            return
        }
        val notification = buildNotification(_uiState.value)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        foregroundStarted = true
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            NOTIFICATION_CHANNEL_ID,
            "Active listening session",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Keeps an active Sync In It room available while the app is in the background."
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(state: SyncInItUiState): Notification {
        val openApp = PendingIntent.getActivity(
            this,
            OPEN_APP_REQUEST,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val endSession = PendingIntent.getService(
            this,
            END_SESSION_REQUEST,
            Intent(this, NativePlaybackService::class.java).setAction(ACTION_END_SESSION),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val trackName = state.tracks.firstOrNull { it.track.id == state.activeTrackId }?.track?.name
        val title = when {
            state.role != null && trackName != null -> "Sync In It · $trackName"
            state.role != null -> "Sync In It · Room active"
            else -> "Sync In It · Connecting"
        }
        val content = when {
            state.isPlaying -> "Playing across the room · Background playback active"
            state.activeRoomCode != null -> "${state.role} room ${state.activeRoomCode} · Ready"
            state.connection == NativeConnectionState.FAILED -> "Connection needs attention · Open the app"
            else -> "Keeping the room connection active"
        }
        return Notification.Builder(this, NOTIFICATION_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(content)
            .setContentIntent(openApp)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "End session", endSession)
            .build()
    }

    private fun updateNotification(state: SyncInItUiState) {
        if (!foregroundStarted) return
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, buildNotification(state))
    }

    override fun onDestroy() {
        scheduler.removeCallbacksAndMessages(scheduleToken)
        serviceScope.cancel()
        if (::player.isInitialized) player.release()
        if (::preloader.isInitialized) preloader.release()
        if (::signaling.isInitialized) signaling.disconnect()
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "com.syncinit.mobile.action.START_SESSION"
        const val ACTION_END_SESSION = "com.syncinit.mobile.action.END_SESSION"
        private const val NOTIFICATION_CHANNEL_ID = "syncinit-active-session"
        private const val NOTIFICATION_ID = 4101
        private const val OPEN_APP_REQUEST = 4102
        private const val END_SESSION_REQUEST = 4103
        private const val CLOCK_PROBE_COUNT = 8
        private const val CLOCK_PROBE_INTERVAL_MS = 180L
        private const val TRACK_READY_RETRY_INTERVAL_MS = 650L
        private const val TRACK_READY_MAX_ATTEMPTS = 8
        private const val TIMING_PREFERENCES_NAME = "syncinit_timing"
        private const val TIMING_OFFSET_KEY = "local_offset_ms"
        private const val TIMING_OFFSET_MIN_MS = -250
        private const val TIMING_OFFSET_MAX_MS = 250
    }
}
