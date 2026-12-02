// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.protocol

import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NativeProtocolTest {
    @Test
    fun helloContainsVersionPlatformAndRequestId() {
        val hello = NativeProtocol.hello("0.1.0", "test-request")
        assertEquals("hello", hello["type"]?.jsonPrimitive?.content)
        assertEquals("1", hello["protocolVersion"]?.jsonPrimitive?.content)
        assertEquals("android", hello["platform"]?.jsonPrimitive?.content)
        assertEquals("0.1.0", hello["appVersion"]?.jsonPrimitive?.content)
        assertEquals("test-request", hello["requestId"]?.jsonPrimitive?.content)
    }

    @Test
    fun createAndJoinUseServerWireNames() {
        val create = NativeProtocol.createRoom("  Host  ", "create-id")
        val join = NativeProtocol.joinRoom(" abcd2345 ", " Speaker ", "join-id")
        assertEquals("create-room", create["type"]?.jsonPrimitive?.content)
        assertEquals("Host", create["username"]?.jsonPrimitive?.content)
        assertEquals("join-room", join["type"]?.jsonPrimitive?.content)
        assertEquals("ABCD2345", join["roomCode"]?.jsonPrimitive?.content)
        assertEquals("Speaker", join["username"]?.jsonPrimitive?.content)
    }

    @Test
    fun parsesHandshakeCapabilities() {
        val event = NativeProtocol.parseServerEvent(
            """{"type":"hello-ack","requestId":"hello-id","protocolVersion":1,"platform":"android","peerId":"peer-1","serverTime":1796220000000,"capabilities":["rooms","shared-audio","scheduled-playback","ntp-clock"]}""",
        )
        assertNotNull(event)
        assertEquals(1, event?.protocolVersion)
        assertEquals("peer-1", event?.peerId)
        assertTrue(event?.capabilities?.containsAll(REQUIRED_NATIVE_CAPABILITIES) == true)
    }

    @Test
    fun parsesRoomCreatedSnapshot() {
        val event = NativeProtocol.parseServerEvent(
            """{"type":"room-created","requestId":"create-id","hostToken":"secret-token","snapshot":{"roomCode":"ABCD2345"}}""",
        )
        assertEquals("ABCD2345", event?.roomCode)
        assertEquals("secret-token", event?.hostToken)
    }

    @Test
    fun malformedMessagesAreRejected() {
        assertNull(NativeProtocol.parseServerEvent("not-json"))
        assertNull(NativeProtocol.parseServerEvent("[]"))
        assertNull(NativeProtocol.parseServerEvent("""{"requestId":"missing-type"}"""))
    }
}
