// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class SessionQrTest {
    @Test
    fun parsesPrefixedSessionPayload() {
        assertEquals("ABCD2345", SessionQr.parsePayload("SYNCINIT:JOIN:ABCD2345"))
    }

    @Test
    fun acceptsManualEightCharacterRoomCodePayload() {
        assertEquals("ABCD2345", SessionQr.parsePayload("abcd2345"))
    }

    @Test
    fun rejectsForeignOrMalformedPayloads() {
        assertNull(SessionQr.parsePayload("https://example.com/room/ABCD2345"))
        assertNull(SessionQr.parsePayload("SYNCINIT:JOIN:ABCD-2345"))
        assertNull(SessionQr.parsePayload("SYNCINIT:JOIN:ABCDEFG"))
        assertNull(SessionQr.parsePayload(null))
    }
}
