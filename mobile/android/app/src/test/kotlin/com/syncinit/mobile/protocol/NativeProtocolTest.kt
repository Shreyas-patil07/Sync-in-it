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
    fun playbackRequestsMatchNativeV1WireContract() {
        val ready = NativeProtocol.trackReady("track-1")
        val play = NativeProtocol.playRequest("track-1", 2.5, "play-id")
        val pause = NativeProtocol.pauseRequest("pause-id")
        assertEquals("track-ready", ready["type"]?.jsonPrimitive?.content)
        assertEquals("play-request", play["type"]?.jsonPrimitive?.content)
        assertEquals("2.5", play["trackPositionSeconds"]?.jsonPrimitive?.content)
        assertEquals("pause-request", pause["type"]?.jsonPrimitive?.content)
    }

    @Test
    fun chatMessagesUseNativeRoomWireContract() {
        val outbound = NativeProtocol.chatMessage("  Hello room  ", "chat-id")
        assertEquals("chat-message", outbound["type"]?.jsonPrimitive?.content)
        assertEquals("Hello room", outbound["message"]?.jsonPrimitive?.content)

        val incoming = NativeProtocol.parseServerEvent(
            """{"type":"chat-message","chat":{"id":"message-1","peerId":"peer-2","username":"Listener","message":"Hello room","sentAt":1796220001000}}""",
        )
        assertEquals("message-1", incoming?.chat?.id)
        assertEquals("peer-2", incoming?.chat?.peerId)
        assertEquals("Hello room", incoming?.chat?.message)
        assertEquals(1796220001000L, incoming?.chat?.sentAt)
    }

    @Test
    fun roomSnapshotRestoresRecentChatMessages() {
        val event = NativeProtocol.parseServerEvent(
            """{"type":"room-joined","snapshot":{"roomCode":"ABCD2345","chat":[{"id":"message-1","peerId":"peer-2","username":"Mira","message":"Hi","sentAt":1796220001000}]}}""",
        )
        assertEquals(1, event?.chatMessages?.size)
        assertEquals("Mira", event?.chatMessages?.firstOrNull()?.username)
    }

    @Test
    fun parsesHandshakeCapabilities() {
        val event = NativeProtocol.parseServerEvent(
            """{"type":"hello-ack","requestId":"hello-id","protocolVersion":1,"platform":"android","peerId":"peer-1","serverTime":1796220000000,"capabilities":["rooms","shared-audio","scheduled-playback","ntp-clock","chat"]}""",
        )
        assertNotNull(event)
        assertEquals(1, event?.protocolVersion)
        assertEquals("peer-1", event?.peerId)
        assertTrue(event?.capabilities?.containsAll(REQUIRED_NATIVE_CAPABILITIES) == true)
    }

    @Test
    fun parsesRoomCreatedSnapshotAndTrackQueue() {
        val event = NativeProtocol.parseServerEvent(
            """{"type":"room-created","requestId":"create-id","hostToken":"secret-token","snapshot":{"roomCode":"ABCD2345","tracks":[{"id":"track-1","name":"song.mp3","url":"https://example.test/song","contentType":"audio/mpeg","size":1234}]}}""",
        )
        assertEquals("ABCD2345", event?.roomCode)
        assertEquals("secret-token", event?.hostToken)
        assertEquals("track-1", event?.tracks?.firstOrNull()?.id)
        assertEquals(1234L, event?.tracks?.firstOrNull()?.sizeBytes)
    }

    @Test
    fun parsesTrackAndScheduledPlaybackEvents() {
        val trackAdded = NativeProtocol.parseServerEvent(
            """{"type":"track-added","track":{"id":"track-2","name":"mix.ogg","url":"https://example.test/mix","contentType":"audio/ogg","size":456}}""",
        )
        assertEquals("track-2", trackAdded?.track?.id)
        val scheduled = NativeProtocol.parseServerEvent(
            """{"type":"schedule-play","trackId":"track-2","trackPositionSeconds":1.25,"serverTimeToExecute":1796220001000}""",
        )
        assertEquals("track-2", scheduled?.trackId)
        assertEquals(1.25, scheduled?.trackPositionSeconds ?: -1.0, 0.0001)
        assertEquals(1796220001000L, scheduled?.serverTimeToExecute)
    }

    @Test
    fun hostTrackSelectionUsesExistingRoomProtocol() {
        val command = NativeProtocol.selectTrack("track-2", "select-id")
        assertEquals("select-track", command["type"]?.jsonPrimitive?.content)
        assertEquals("track-2", command["trackId"]?.jsonPrimitive?.content)
        assertEquals("select-id", command["requestId"]?.jsonPrimitive?.content)
    }

    @Test
    fun reorderTracksUsesNativeRoomQueueContract() {
        val command = NativeProtocol.reorderTracks(listOf("track-2", "track-1"), "reorder-id")
        assertEquals("reorder-tracks", command["type"]?.jsonPrimitive?.content)
        assertEquals("reorder-id", command["requestId"]?.jsonPrimitive?.content)
        assertEquals(
            listOf("track-2", "track-1"),
            (command["trackIds"] as kotlinx.serialization.json.JsonArray).map { it.jsonPrimitive.content },
        )
    }

    @Test
    fun parsesTrackSelectionAndQueueUpdateEvents() {
        val selected = NativeProtocol.parseServerEvent(
            """{"type":"track-selected","trackId":"track-2"}""",
        )
        assertEquals("track-2", selected?.trackId)

        val updated = NativeProtocol.parseServerEvent(
            """{"type":"tracks-updated","tracks":[{"id":"track-2","name":"mix.mp3","url":"https://example.test/mix","contentType":"audio/mpeg","size":900}]}""",
        )
        assertEquals("track-2", updated?.tracks?.singleOrNull()?.id)
    }

    @Test
    fun parsesAcknowledgedTrackReadinessForThisPeer() {
        val event = NativeProtocol.parseServerEvent(
            """{"type":"track-readiness","trackId":"track-1","peers":[{"peerId":"peer-host","readyTrackIds":["track-1"]},{"peerId":"peer-speaker","readyTrackIds":[]}]}""",
        )
        assertEquals(1, event?.readyPeers)
        assertEquals(setOf("peer-host"), event?.readyPeerIds)
        assertEquals(2, event?.totalPeers)
    }

    @Test
    fun parsesNtpResponseTimestamps() {
        val event = NativeProtocol.parseServerEvent(
            """{"type":"ntp-response","requestId":"clock-1","t0":1000,"t1":1010,"t2":1011}""",
        )
        assertEquals(1000L, event?.t0)
        assertEquals(1010L, event?.t1)
        assertEquals(1011L, event?.t2)
    }

    @Test
    fun malformedMessagesAreRejected() {
        assertNull(NativeProtocol.parseServerEvent("not-json"))
        assertNull(NativeProtocol.parseServerEvent("[]"))
        assertNull(NativeProtocol.parseServerEvent("""{"requestId":"missing-type"}"""))
    }
}
