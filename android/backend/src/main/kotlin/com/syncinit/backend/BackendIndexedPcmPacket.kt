// SPDX-License-Identifier: Apache-2.0
package com.syncinit.backend

import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Fixed 20 ms PCM frame carried through LiveKit's reliable data channel. */
data class BackendIndexedPcmPacket(
    val firstSampleIndex: Long,
    val pcm16LittleEndian: ByteArray
) {
    companion object {
        const val SAMPLE_RATE_HZ = 48_000
        const val CHANNELS = 2
        const val FRAMES_PER_PACKET = 960
        const val BYTES_PER_SAMPLE = 2
        const val PCM_BYTES = FRAMES_PER_PACKET * CHANNELS * BYTES_PER_SAMPLE
        const val HEADER_BYTES = 16
        const val TOPIC = "syncinit.pcm.v1"
        private const val VERSION = 1
        private val MAGIC = byteArrayOf(0x53, 0x59, 0x50, 0x43)

        fun encode(firstSampleIndex: Long, pcm16LittleEndian: ByteArray): ByteArray {
            require(firstSampleIndex >= 0L && firstSampleIndex % FRAMES_PER_PACKET == 0L) {
                "invalid first sample index"
            }
            require(pcm16LittleEndian.size == PCM_BYTES) {
                "PCM packet must contain exactly $PCM_BYTES bytes"
            }
            return ByteBuffer.allocate(HEADER_BYTES + PCM_BYTES)
                .order(ByteOrder.LITTLE_ENDIAN)
                .apply {
                    put(MAGIC)
                    putShort(VERSION.toShort())
                    putShort(FRAMES_PER_PACKET.toShort())
                    putLong(firstSampleIndex)
                    put(pcm16LittleEndian)
                }
                .array()
        }

        fun decode(payload: ByteArray): BackendIndexedPcmPacket {
            require(payload.size == HEADER_BYTES + PCM_BYTES) {
                "invalid indexed PCM packet size"
            }
            val input = ByteBuffer.wrap(payload).order(ByteOrder.LITTLE_ENDIAN)
            val magic = ByteArray(MAGIC.size)
            input.get(magic)
            require(magic.contentEquals(MAGIC)) { "invalid indexed PCM packet magic" }
            val version = input.short.toInt() and 0xffff
            require(version == VERSION) { "unsupported indexed PCM packet version" }
            val frameCount = input.short.toInt() and 0xffff
            require(frameCount == FRAMES_PER_PACKET) { "invalid indexed PCM frame count" }
            val firstSampleIndex = input.long
            require(firstSampleIndex >= 0L && firstSampleIndex % FRAMES_PER_PACKET == 0L) {
                "invalid indexed PCM first sample index"
            }
            val pcm = ByteArray(input.remaining())
            input.get(pcm)
            return BackendIndexedPcmPacket(firstSampleIndex, pcm)
        }
    }
}
