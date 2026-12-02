// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.network

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ServerClockEstimatorTest {
    @Test
    fun estimatesRoundTripAndServerMinusClientOffset() {
        val sample = ServerClockEstimator.estimate(
            t0 = 1_000L,
            t1 = 1_012L,
            t2 = 1_013L,
            t3 = 1_021L,
        )
        assertEquals(20.0, sample?.roundTripMs ?: -1.0, 0.001)
        assertEquals(2.0, sample?.serverMinusClientOffsetMs ?: -1.0, 0.001)
    }

    @Test
    fun rejectsUnusableRoundTripSamples() {
        assertNull(ServerClockEstimator.estimate(1_000, 1_100, 1_101, 1_050))
        assertNull(ServerClockEstimator.estimate(1_000, 1_600, 1_601, 1_700))
    }
}
