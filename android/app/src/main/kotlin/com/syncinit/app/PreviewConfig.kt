// SPDX-License-Identifier: Apache-2.0
package com.syncinit.app

/** Shared cloud-media PCM format, acoustic markers, and session limits. */
internal object PreviewConfig {
    const val MAX_SPEAKERS = 8
    const val SAMPLE_RATE_HZ = 48_000
    const val CHANNELS = 2
    const val CHUNK_FRAMES = 960
    const val CHUNK_PERIOD_NS = 20_000_000L

    const val ACOUSTIC_MARKER_DURATION_MS = 20
    const val ACOUSTIC_MARKER_FRAMES = 960
    const val ACOUSTIC_MARKER_BASE_HZ = 1_500
    const val ACOUSTIC_MARKER_STEP_HZ = 750
    const val ACOUSTIC_MARKER_AMPLITUDE = 2_500
}
