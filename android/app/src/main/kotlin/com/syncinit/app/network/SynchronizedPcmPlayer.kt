// SPDX-License-Identifier: Apache-2.0
package com.syncinit.app.network

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTimestamp
import android.media.AudioTrack as PlatformAudioTrack
import android.os.Build
import android.os.Process
import com.syncinit.backend.BackendIndexedPcmPacket
import io.livekit.android.room.track.RemoteAudioTrack
import java.io.Closeable
import java.io.IOException
import java.util.TreeMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import java.util.concurrent.locks.LockSupport

/**
 * Sample-indexed PCM receiver. LiveKit is the relay; every packet retains its Host sample index.
 * A late Speaker discards older frames and starts at the exact sample index paired with its
 * future shared-clock schedule.
 */
internal class SynchronizedPcmPlayer(
    private val serverMinusLocalClockOffsetNs: AtomicLong,
    private val onStatus: (String) -> Unit,
    private val onPlaybackStarted: () -> Unit,
    private val onPlaybackDegraded: (String) -> Unit
) : Closeable {
    private val closed = AtomicBoolean(false)
    private val scheduled = AtomicBoolean(false)
    private val cancelled = AtomicBoolean(false)
    private val playbackStarted = AtomicBoolean(false)
    private val primedStatusSent = AtomicBoolean(false)
    private val firstPcmStatusSent = AtomicBoolean(false)
    private val failure = AtomicReference<Throwable?>(null)
    private val writtenBytes = AtomicLong(0L)
    private val pendingWriteBytes = AtomicLong(0L)
    private val outputLatencyNs = AtomicLong(0L)
    private val playbackHeadStartPosition = AtomicLong(0L)
    private val remoteTrackRef = AtomicReference<RemoteAudioTrack?>(null)
    private val outputRef = AtomicReference<PlatformAudioTrack?>(null)

    private val bufferLock = ReentrantLock()
    private val bufferChanged = bufferLock.newCondition()
    private val bufferedChunks = TreeMap<Long, ByteArray>()
    private var bufferedBytes = 0L
    private var nextWriteSampleIndex: Long? = null
    private var scheduledStartSampleIndex: Long? = null
    private var lastPacketReceivedAtNs = 0L
    private var gapStartedAtNs = 0L

    private var writerThread: Thread? = null
    private var schedulerThread: Thread? = null
    private var driftThread: Thread? = null

    @Synchronized
    fun attach(track: RemoteAudioTrack) {
        check(!closed.get()) { "synchronized PCM player is closed" }
        failure.get()?.let {
            throw IOException("Synchronized PCM output cannot recover after a playback failure", it)
        }

        val currentTrack = remoteTrackRef.get()
        if (currentTrack === track) return
        if (scheduled.get() || playbackStarted.get()) {
            val error = IOException(
                "The LiveKit audio track changed after synchronized playback was scheduled. " +
                    "Rejoin and restart to preserve the audio timeline."
            )
            fail(error)
            throw error
        }

        remoteTrackRef.set(track)
        if (outputRef.get() == null) outputRef.set(createOutputTrack())
        if (writerThread == null) {
            writerThread = Thread(
                { writeAudioLoop() },
                "syncinit-indexed-audio-write"
            ).apply {
                isDaemon = true
                start()
            }
        }
        onStatus("LiveKit audio track subscribed · waiting for indexed PCM frames.")
    }

    @Synchronized
    fun detach(track: RemoteAudioTrack) {
        if (!remoteTrackRef.compareAndSet(track, null)) return
        if (scheduled.get() || playbackStarted.get()) {
            fail(
                IOException(
                    "The LiveKit audio track was interrupted after playback was scheduled. " +
                        "Rejoin and restart the synchronized session to restore alignment."
                )
            )
        }
    }

    fun accept(packet: BackendIndexedPcmPacket) {
        if (closed.get() || cancelled.get() || failure.get() != null) return
        if (packet.pcm16LittleEndian.size != PCM_CHUNK_BYTES) {
            fail(IOException("Indexed PCM packet has an invalid payload size"))
            return
        }

        var firstSampleIndex = packet.firstSampleIndex
        var pcm = packet.pcm16LittleEndian
        val packetFrames = pcm.size / BYTES_PER_FRAME
        val packetEnd = firstSampleIndex + packetFrames
        if (firstSampleIndex < 0L || packetEnd < firstSampleIndex) {
            fail(IOException("Indexed PCM packet has an invalid sample range"))
            return
        }

        var overflow = false
        bufferLock.withLock {
            if (closed.get() || cancelled.get() || failure.get() != null) return
            lastPacketReceivedAtNs = System.nanoTime()

            val next = nextWriteSampleIndex
            if (next != null) {
                if (packetEnd <= next) return
                if (firstSampleIndex < next) {
                    val trimFrames = (next - firstSampleIndex).toInt()
                    pcm = pcm.copyOfRange(trimFrames * BYTES_PER_FRAME, pcm.size)
                    firstSampleIndex = next
                }
            }

            val previous = bufferedChunks.floorEntry(firstSampleIndex)
            if (previous != null) {
                val previousEnd = previous.key + previous.value.size / BYTES_PER_FRAME
                if (previousEnd > firstSampleIndex) {
                    val currentEnd = firstSampleIndex + pcm.size / BYTES_PER_FRAME
                    if (previousEnd >= currentEnd) return
                    val trimFrames = (previousEnd - firstSampleIndex).toInt()
                    pcm = pcm.copyOfRange(trimFrames * BYTES_PER_FRAME, pcm.size)
                    firstSampleIndex = previousEnd
                }
            }

            val following = bufferedChunks.ceilingEntry(firstSampleIndex)
            if (following != null) {
                val currentEnd = firstSampleIndex + pcm.size / BYTES_PER_FRAME
                if (following.key < currentEnd) {
                    val keepFrames = (following.key - firstSampleIndex).toInt()
                    if (keepFrames <= 0) return
                    pcm = pcm.copyOfRange(0, keepFrames * BYTES_PER_FRAME)
                }
            }

            if (pcm.isEmpty()) return
            if (!bufferedChunks.containsKey(firstSampleIndex)) {
                bufferedChunks[firstSampleIndex] = pcm
                bufferedBytes += pcm.size
            }

            if (!scheduled.get()) {
                while (bufferedBytes > MAX_BUFFERED_BYTES && bufferedChunks.isNotEmpty()) {
                    val oldest = bufferedChunks.pollFirstEntry()
                    bufferedBytes -= oldest.value.size
                }
            } else if (bufferedBytes > MAX_BUFFERED_BYTES) {
                overflow = true
            }
            bufferChanged.signalAll()
        }

        if (firstPcmStatusSent.compareAndSet(false, true)) {
            onStatus("Sample-indexed PCM received · 48 kHz stereo timeline active.")
        }
        if (overflow) {
            fail(IOException("Indexed Speaker PCM buffer exceeded its bounded capacity"))
        }
    }

    fun hasAttachedTrack(): Boolean = remoteTrackRef.get() != null
    fun hasScheduleArmed(): Boolean = scheduled.get()
    fun hasPlaybackStarted(): Boolean = playbackStarted.get()

    fun markTransportInterrupted(detail: String) {
        if (scheduled.get() || playbackStarted.get()) fail(IOException(detail))
    }

    fun schedule(serverStartAtNs: Long, startSampleIndex: Long) {
        check(!closed.get()) { "synchronized PCM player is closed" }
        check(!cancelled.get()) { "synchronized playback schedule was cancelled" }
        check(remoteTrackRef.get() != null && outputRef.get() != null) {
            "LiveKit media track is not ready"
        }
        check(startSampleIndex >= 0L && startSampleIndex % CHUNK_FRAMES == 0L) {
            "playback schedule contains an invalid source sample index"
        }

        val offsetNs = serverMinusLocalClockOffsetNs.get()
        check(offsetNs != Long.MIN_VALUE) { "shared clock estimate is unavailable" }
        val localTargetNs = serverStartAtNs - offsetNs - outputLatencyNs.get()
        check(localTargetNs - System.nanoTime() >= MINIMUM_SCHEDULE_LEAD_NS) {
            "playback schedule arrived too late to arm the local audio output"
        }
        check(scheduled.compareAndSet(false, true)) {
            "a synchronized playback schedule is already armed"
        }

        bufferLock.withLock {
            scheduledStartSampleIndex = startSampleIndex
            nextWriteSampleIndex = startSampleIndex
            discardBeforeSampleLocked(startSampleIndex)
            gapStartedAtNs = 0L
            bufferChanged.signalAll()
        }
        onStatus("Playback armed · source sample $startSampleIndex at the shared clock target.")

        schedulerThread = Thread({
            try {
                while (!closed.get() && !cancelled.get()) {
                    val remainingNs = localTargetNs - System.nanoTime()
                    if (remainingNs <= 0L) break
                    LockSupport.parkNanos(min(remainingNs, MAX_PARK_NS))
                }
                if (closed.get() || cancelled.get()) return@Thread
                failure.get()?.let {
                    throw IOException("Indexed PCM receiver failed before scheduled start", it)
                }
                val output = outputRef.get()
                    ?: throw IOException("Android audio output is unavailable")
                val bufferedFrames = pendingFramesBeforePlayback()
                if (bufferedFrames < MIN_START_BUFFER_FRAMES) {
                    val bufferedMs = bufferedFrames * 1_000L / SAMPLE_RATE_HZ
                    val requiredMs = MIN_START_BUFFER_FRAMES * 1_000L / SAMPLE_RATE_HZ
                    throw IOException(
                        "Insufficient indexed PCM prebuffer at the shared start " +
                            "($bufferedMs ms available; $requiredMs ms required). " +
                            "Check the Host uplink and Speaker network before retrying."
                    )
                }
                playbackHeadStartPosition.set(
                    output.playbackHeadPosition.toLong() and 0xffff_ffffL
                )
                output.play()
                playbackStarted.set(true)
                onPlaybackStarted()
                onStatus("Sample-indexed synchronized playback started.")
                monitorPlaybackClock(output)
            } catch (error: Exception) {
                if (!closed.get() && !cancelled.get()) fail(error)
            }
        }, "syncinit-indexed-audio-start").apply {
            isDaemon = true
            start()
        }
    }

    fun cancelScheduledPlayback() {
        cancelled.set(true)
        schedulerThread?.interrupt()
        bufferLock.withLock { bufferChanged.signalAll() }
        if (!playbackStarted.get()) onStatus("Synchronized playback schedule cancelled.")
    }

    private fun discardBeforeSampleLocked(startSampleIndex: Long) {
        val entries = bufferedChunks.entries.toList()
        for ((index, pcm) in entries) {
            val frames = pcm.size / BYTES_PER_FRAME
            val end = index + frames
            if (end <= startSampleIndex) {
                bufferedChunks.remove(index)
                bufferedBytes -= pcm.size
            } else if (index < startSampleIndex) {
                bufferedChunks.remove(index)
                bufferedBytes -= pcm.size
                val trimFrames = (startSampleIndex - index).toInt()
                val remainder = pcm.copyOfRange(trimFrames * BYTES_PER_FRAME, pcm.size)
                bufferedChunks[startSampleIndex] = remainder
                bufferedBytes += remainder.size
            }
        }
    }

    private fun writeAudioLoop() {
        try {
            Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
            while (!closed.get() && failure.get() == null) {
                val pcm = takeNextChunk() ?: continue
                val output = outputRef.get()
                    ?: throw IOException("Android audio output was not initialized")
                var offset = 0
                pendingWriteBytes.set(pcm.size.toLong())
                while (offset < pcm.size && !closed.get() && failure.get() == null) {
                    val written = output.write(
                        pcm,
                        offset,
                        pcm.size - offset,
                        PlatformAudioTrack.WRITE_BLOCKING
                    )
                    if (written < 0) {
                        throw IOException("Android AudioTrack write failed: $written")
                    }
                    if (written == 0) {
                        Thread.yield()
                    } else {
                        offset += written
                        writtenBytes.addAndGet(written.toLong())
                        pendingWriteBytes.addAndGet(-written.toLong())
                    }
                }
                pendingWriteBytes.set(0L)
                if (writtenBytes.get() >= MIN_PRIMED_BYTES &&
                    primedStatusSent.compareAndSet(false, true)
                ) {
                    onStatus("Speaker output buffer primed from indexed PCM.")
                }
            }
        } catch (error: InterruptedException) {
            if (!closed.get()) fail(error)
            Thread.currentThread().interrupt()
        } catch (error: Exception) {
            if (!closed.get()) fail(error)
        }
    }

    private fun takeNextChunk(): ByteArray? {
        var timeoutError: IOException? = null
        val result = bufferLock.withLock {
            while (!closed.get() && !cancelled.get() && failure.get() == null) {
                val expected = nextWriteSampleIndex
                if (expected != null) {
                    val pcm = bufferedChunks.remove(expected)
                    if (pcm != null) {
                        bufferedBytes -= pcm.size
                        nextWriteSampleIndex = expected + pcm.size / BYTES_PER_FRAME
                        gapStartedAtNs = 0L
                        bufferChanged.signalAll()
                        return@withLock pcm
                    }

                    if (playbackStarted.get()) {
                        val now = System.nanoTime()
                        val hasFutureFrames = bufferedChunks.isNotEmpty() &&
                            bufferedChunks.firstKey() > expected
                        val streamStopped = lastPacketReceivedAtNs > 0L &&
                            now - lastPacketReceivedAtNs > DATA_GAP_TIMEOUT_NS
                        if (hasFutureFrames || streamStopped) {
                            if (gapStartedAtNs == 0L) gapStartedAtNs = now
                            if (now - gapStartedAtNs > DATA_GAP_TIMEOUT_NS) {
                                timeoutError = IOException(
                                    "Indexed PCM stream has a gap at source sample $expected"
                                )
                                break
                            }
                        } else {
                            gapStartedAtNs = 0L
                        }
                    }
                }
                bufferChanged.await(WAIT_FOR_FRAME_MS, TimeUnit.MILLISECONDS)
            }
            null
        }
        timeoutError?.let(::fail)
        return result
    }

    private fun pendingFramesBeforePlayback(): Long {
        val submittedBytes = writtenBytes.get() + pendingWriteBytes.get()
        val queuedFrames = bufferLock.withLock { contiguousBufferedFramesLocked() }
        return submittedBytes / BYTES_PER_FRAME + queuedFrames
    }

    private fun pendingFramesDuringPlayback(output: PlatformAudioTrack): Long {
        val totalWrittenFrames = writtenBytes.get() / BYTES_PER_FRAME
        val rawPlayedFrames = output.playbackHeadPosition.toLong() and 0xffff_ffffL
        val playedFrames = (
            rawPlayedFrames - playbackHeadStartPosition.get()
            ) and 0xffff_ffffL
        val outputPendingFrames = max(0L, totalWrittenFrames - playedFrames)
        val appPendingFrames = pendingWriteBytes.get() / BYTES_PER_FRAME +
            bufferLock.withLock { contiguousBufferedFramesLocked() }
        return outputPendingFrames + appPendingFrames
    }

    private fun contiguousBufferedFramesLocked(): Long {
        var cursor = nextWriteSampleIndex ?: return 0L
        val start = cursor
        for ((index, pcm) in bufferedChunks) {
            if (index < cursor) continue
            if (index != cursor) break
            cursor += pcm.size / BYTES_PER_FRAME
        }
        return cursor - start
    }

    private fun monitorPlaybackClock(output: PlatformAudioTrack) {
        driftThread = Thread({
            var lastRate = SAMPLE_RATE_HZ
            while (!closed.get() && playbackStarted.get() && failure.get() == null) {
                try {
                    Thread.sleep(DRIFT_SAMPLE_INTERVAL_MS)
                } catch (_: InterruptedException) {
                    return@Thread
                }
                val pendingFrames = pendingFramesDuringPlayback(output)
                val errorFrames = pendingFrames - TARGET_PENDING_FRAMES
                val correctionHz = (errorFrames * RATE_CONTROL_GAIN)
                    .roundToInt()
                    .coerceIn(-MAX_RATE_CORRECTION_HZ, MAX_RATE_CORRECTION_HZ)
                val nextRate = SAMPLE_RATE_HZ + correctionHz
                if (abs(nextRate - lastRate) >= RATE_UPDATE_STEP_HZ) {
                    if (output.setPlaybackRate(nextRate) >= 0) lastRate = nextRate
                }
            }
        }, "syncinit-indexed-audio-clock").apply {
            isDaemon = true
            start()
        }
    }

    private fun createOutputTrack(): PlatformAudioTrack {
        val format = AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(SAMPLE_RATE_HZ)
            .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
            .build()
        val attributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
            .build()
        val minBufferBytes = PlatformAudioTrack.getMinBufferSize(
            SAMPLE_RATE_HZ,
            AudioFormat.CHANNEL_OUT_STEREO,
            AudioFormat.ENCODING_PCM_16BIT
        )
        if (minBufferBytes <= 0) {
            throw IOException("Android audio output does not support 48 kHz stereo PCM")
        }
        val bufferBytes = max(minBufferBytes * 2, CHUNK_BYTES * OUTPUT_BUFFER_CHUNKS)
        val builder = PlatformAudioTrack.Builder()
            .setAudioAttributes(attributes)
            .setAudioFormat(format)
            .setBufferSizeInBytes(bufferBytes)
            .setTransferMode(PlatformAudioTrack.MODE_STREAM)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder.setPerformanceMode(PlatformAudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
        }
        val output = builder.build()
        if (output.state != PlatformAudioTrack.STATE_INITIALIZED) {
            output.release()
            throw IOException("Android AudioTrack failed to initialize")
        }
        outputLatencyNs.set(measureOutputLatencyNs(output))
        return output
    }

    /**
     * Measures frame-zero presentation delay using a muted silence probe.
     * AudioTimestamp uses the monotonic clock, so it can be compared with System.nanoTime().
     * A route without stable timestamps falls back to uncompensated scheduling.
     */
    private fun measureOutputLatencyNs(output: PlatformAudioTrack): Long {
        val silence = ByteArray(SAMPLE_RATE_HZ / 5 * BYTES_PER_FRAME)
        var latencyNs = 0L
        var calibrationStarted = false
        try {
            output.setVolume(0f)
            var written = 0
            while (written < silence.size && !closed.get()) {
                val count = output.write(
                    silence,
                    written,
                    silence.size - written,
                    PlatformAudioTrack.WRITE_BLOCKING
                )
                if (count < 0) throw IOException("AudioTrack calibration write failed: $count")
                if (count == 0) {
                    Thread.yield()
                } else {
                    written += count
                }
            }
            if (written != silence.size || closed.get()) return 0L

            val playRequestedNs = System.nanoTime()
            output.play()
            calibrationStarted = true
            val timestamp = AudioTimestamp()
            var lastFramePosition = -1L
            val estimates = ArrayList<Long>(OUTPUT_LATENCY_SAMPLE_COUNT)
            val deadlineNs = playRequestedNs + OUTPUT_LATENCY_PROBE_TIMEOUT_NS
            while (
                !closed.get() &&
                System.nanoTime() < deadlineNs &&
                estimates.size < OUTPUT_LATENCY_SAMPLE_COUNT
            ) {
                if (output.getTimestamp(timestamp)) {
                    val framePosition = timestamp.framePosition
                    val timestampNs = timestamp.nanoTime
                    if (framePosition > lastFramePosition && framePosition > 0L && timestampNs > 0L) {
                        val frameOffsetNs = (
                            framePosition.toDouble() * NANOS_PER_SECOND / SAMPLE_RATE_HZ
                            ).toLong()
                        val frameZeroPresentationNs = timestampNs - frameOffsetNs
                        val estimateNs = frameZeroPresentationNs - playRequestedNs
                        if (estimateNs in 0L..MAX_OUTPUT_LATENCY_NS) {
                            estimates += estimateNs
                        }
                        lastFramePosition = framePosition
                    }
                }
                LockSupport.parkNanos(OUTPUT_LATENCY_POLL_INTERVAL_NS)
            }
            if (estimates.isNotEmpty()) {
                latencyNs = estimates.sorted()[estimates.size / 2]
            }
        } catch (error: Exception) {
            onStatus(
                "Audio output latency probe unavailable · using uncompensated route timing: " +
                    (error.message ?: error.javaClass.simpleName)
            )
        } finally {
            if (calibrationStarted) runCatching { output.pause() }
            runCatching { output.flush() }
            runCatching { output.setVolume(1f) }
        }

        if (latencyNs > 0L) {
            onStatus(
                "Audio output latency calibrated · \${latencyNs / 1_000_000L} ms compensation."
            )
        } else {
            onStatus(
                "Audio output timestamp unavailable · output-latency compensation disabled."
            )
        }
        return latencyNs
    }

    private fun fail(error: Throwable) {
        if (failure.compareAndSet(null, error) && !closed.get()) {
            val detail = error.message ?: error.javaClass.simpleName
            onStatus("Synchronized playback degraded: $detail")
            onPlaybackDegraded(detail)
        }
    }

    override fun close() {
        if (!closed.compareAndSet(false, true)) return
        cancelled.set(true)
        bufferLock.withLock {
            bufferedChunks.clear()
            bufferedBytes = 0L
            bufferChanged.signalAll()
        }
        schedulerThread?.interrupt()
        driftThread?.interrupt()
        writerThread?.interrupt()
        outputRef.getAndSet(null)?.let { output ->
            runCatching { output.pause() }
            runCatching { output.flush() }
            runCatching { output.stop() }
            runCatching { output.release() }
        }
        remoteTrackRef.set(null)
    }

    private companion object {
        const val SAMPLE_RATE_HZ = BackendIndexedPcmPacket.SAMPLE_RATE_HZ
        const val CHANNELS = BackendIndexedPcmPacket.CHANNELS
        const val CHUNK_FRAMES = BackendIndexedPcmPacket.FRAMES_PER_PACKET
        const val BYTES_PER_FRAME = CHANNELS * 2
        const val CHUNK_BYTES = CHUNK_FRAMES * BYTES_PER_FRAME
        const val PCM_CHUNK_BYTES = BackendIndexedPcmPacket.PCM_BYTES
        const val OUTPUT_BUFFER_CHUNKS = 12
        const val MAX_BUFFERED_BYTES = SAMPLE_RATE_HZ * 7L * BYTES_PER_FRAME
        const val MIN_PRIMED_BYTES = SAMPLE_RATE_HZ / 5L * BYTES_PER_FRAME
        const val MINIMUM_SCHEDULE_LEAD_NS = 250_000_000L
        const val MIN_START_BUFFER_FRAMES = SAMPLE_RATE_HZ * 7L / 2L
        const val TARGET_PENDING_FRAMES = SAMPLE_RATE_HZ * 9L / 2L
        const val MAX_PARK_NS = 1_000_000L
        const val WAIT_FOR_FRAME_MS = 25L
        const val NANOS_PER_SECOND = 1_000_000_000L
        const val MAX_OUTPUT_LATENCY_NS = 250_000_000L
        const val OUTPUT_LATENCY_PROBE_TIMEOUT_NS = 350_000_000L
        const val OUTPUT_LATENCY_POLL_INTERVAL_NS = 10_000_000L
        const val OUTPUT_LATENCY_SAMPLE_COUNT = 3
        const val DATA_GAP_TIMEOUT_NS = 750_000_000L
        const val DRIFT_SAMPLE_INTERVAL_MS = 1_000L
        const val RATE_CONTROL_GAIN = 0.001
        const val MAX_RATE_CORRECTION_HZ = 24
        const val RATE_UPDATE_STEP_HZ = 2
    }
}
