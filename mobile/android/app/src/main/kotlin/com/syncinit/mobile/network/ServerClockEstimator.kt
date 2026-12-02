// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.network

data class ServerClockSample(
    val roundTripMs: Double,
    val serverMinusClientOffsetMs: Double,
)

object ServerClockEstimator {
    fun estimate(t0: Long, t1: Long, t2: Long, t3: Long): ServerClockSample? {
        if (t3 < t0 || t2 < t1) return null
        val roundTripMs = ((t3 - t0) - (t2 - t1)).toDouble()
        if (!roundTripMs.isFinite() || roundTripMs < 0.0 || roundTripMs > 500.0) return null

        val offsetMs = ((t1 - t0) + (t2 - t3)) / 2.0
        if (!offsetMs.isFinite()) return null
        return ServerClockSample(roundTripMs, offsetMs)
    }
}
