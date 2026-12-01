
// SPDX-License-Identifier: Apache-2.0
package com.syncinit.backend

import com.google.gson.JsonParser
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.MockWebServer
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

private fun expect(value: Boolean, message: String) {
    check(value) { message }
}

private fun createSessionUsesExpectedContract() {
    val server = MockWebServer()
    server.start()
    try {
        server.enqueue(
            MockResponse().setResponseCode(201).setBody(
                """
                {
                    "session_id":"session-123",
                    "join_code":"ABCD2345",
                    "host_token":"hhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhhh",
                    "host_name":"Living room",
                    "protocol_version":1,
                    "max_speakers":8,
                    "state":"active",
                    "created_at":1000.0,
                    "expires_at":8200.0
                }
                """.trimIndent()
            )
        )

        val client = BackendApiClient(server.url("/").toString())
        val session = client.createSession(hostName = "Living room", maxSpeakers = 8)
        val request = server.takeRequest(3, TimeUnit.SECONDS)
            ?: error("create-session request was not received")
        val body = JsonParser.parseString(request.body!!.readUtf8()).asJsonObject

        expect(request.method == "POST", "session creation uses POST")
        expect(request.path == "/api/v1/sessions", "session creation uses the v1 endpoint")
        expect(body.get("host_name").asString == "Living room", "host name is serialized")
        expect(body.get("protocol_version").asInt == 1, "protocol version is serialized")
        expect(body.get("max_speakers").asInt == 8, "speaker limit is serialized")
        expect(session.joinCode == "ABCD2345", "session response is decoded")
    } finally {
        server.shutdown()
    }
}

private fun joinSendsNormalizedCodeAndPlatform() {
    val server = MockWebServer()
    server.start()
    try {
        server.enqueue(
            MockResponse().setResponseCode(201).setBody(
                """
                {
                    "session_id":"session-123",
                    "device_id":"device-456",
                    "device_token":"ddddddddddddddddddddddddddddddddddddddddddd",
                    "state":"joining",
                    "heartbeat_interval_seconds":5
                }
                """.trimIndent()
            )
        )

        val joined = BackendApiClient(server.url("/").toString()).joinSession(
            joinCode = "abcd2345",
            deviceName = "Speaker One",
            platform = BackendPlatform.ANDROID
        )
        val request = server.takeRequest(3, TimeUnit.SECONDS)
            ?: error("join request was not received")
        val body = JsonParser.parseString(request.body!!.readUtf8()).asJsonObject

        expect(request.path == "/api/v1/sessions/join", "join uses the v1 endpoint")
        expect(body.get("join_code").asString == "ABCD2345", "join code is normalized")
        expect(body.get("platform").asString == "android", "platform is serialized")
        expect(joined.deviceId == "device-456", "device response is decoded")
    } finally {
        server.shutdown()
    }
}

private fun speakerCanLeaveItsOwnBackendSession() {
    val server = MockWebServer()
    server.start()
    try {
        server.enqueue(MockResponse().setResponseCode(204))
        val token = "d".repeat(43)
        BackendApiClient(server.url("/").toString()).leaveSession("session-123", token)
        val request = server.takeRequest(3, TimeUnit.SECONDS)
            ?: error("speaker leave request was not received")

        expect(request.method == "DELETE", "speaker leave uses DELETE")
        expect(
            request.path == "/api/v1/sessions/session-123/devices/me",
            "speaker leave targets only the authenticated device"
        )
        expect(
            request.headers["Authorization"] == "Bearer $token",
            "speaker token stays in the authorization header"
        )
    } finally {
        server.shutdown()
    }
}

private fun hostAuthorizationAndConflictArePreserved() {
    val server = MockWebServer()
    server.start()
    try {
        server.enqueue(
            MockResponse().setResponseCode(409)
                .setBody("""{"detail":"protocol_version_mismatch"}""")
        )
        val token = "h".repeat(43)
        var apiError: BackendApiException? = null
        try {
            BackendApiClient(server.url("/").toString()).getSession("session-123", token)
        } catch (caught: BackendApiException) {
            apiError = caught
        }
        val request = server.takeRequest(3, TimeUnit.SECONDS)
            ?: error("session request was not received")

        expect(
            request.headers["Authorization"] == "Bearer $token",
            "host bearer token stays in the authorization header"
        )
        expect(request.path == "/api/v1/sessions/session-123", "session path is correctly encoded")
        expect(apiError?.statusCode == 409, "HTTP conflict status is preserved")
        expect(apiError?.errorCode == "protocol_version_mismatch", "backend detail code is preserved")
    } finally {
        server.shutdown()
    }
}

private fun pairedClockProbesUseServerMonotonicTime() {
    val server = MockWebServer()
    val knownOffsetNs = 2_750_000_000L
    server.dispatcher = object : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse {
            expect(
                request.path == "/api/v1/sessions/session-clock/clock",
                "clock probe uses the authenticated session clock endpoint"
            )
            val serverTimeNs = System.nanoTime() + knownOffsetNs
            return MockResponse().setResponseCode(200).setBody(
                """{"server_monotonic_ns":$serverTimeNs}"""
            )
        }
    }
    server.start()
    try {
        val client = BackendApiClient(server.url("/").toString())
        val offset = client.estimateServerClockOffsetNs(
            sessionId = "session-clock",
            bearerToken = "h".repeat(40),
            sampleCount = 3
        )
        expect(
            kotlin.math.abs(offset - knownOffsetNs) < 50_000_000L,
            "paired NTP probes estimate the server-minus-local monotonic offset"
        )
        expect(server.requestCount == 6, "clock sync performs two probes per pair")
    } finally {
        server.shutdown()
    }
}

private fun indexedPcmPacketPreservesSampleTimeline() {
    val pcm = ByteArray(BackendIndexedPcmPacket.PCM_BYTES) { (it % 127).toByte() }
    val encoded = BackendIndexedPcmPacket.encode(3L * BackendIndexedPcmPacket.FRAMES_PER_PACKET, pcm)
    val decoded = BackendIndexedPcmPacket.decode(encoded)

    expect(
        encoded.size == BackendIndexedPcmPacket.HEADER_BYTES + BackendIndexedPcmPacket.PCM_BYTES,
        "indexed PCM header and payload sizes are stable"
    )
    expect(
        decoded.firstSampleIndex == 3L * BackendIndexedPcmPacket.FRAMES_PER_PACKET,
        "indexed PCM first sample index survives the wire codec"
    )
    expect(decoded.pcm16LittleEndian.contentEquals(pcm), "PCM payload survives the wire codec")

    var invalidIndexRejected = false
    try {
        BackendIndexedPcmPacket.encode(1L, pcm)
    } catch (_: IllegalArgumentException) {
        invalidIndexRejected = true
    }
    expect(invalidIndexRejected, "unaligned source sample indices are rejected")
}

private fun websocketAuthenticatesInFirstFrameAndSendsCommands() {
    val server = MockWebServer()
    server.start()

    val received = ArrayBlockingQueue<String>(4)
    val authenticated = CountDownLatch(1)
    val serverClosed = CountDownLatch(1)
    val clientClosed = CountDownLatch(1)
    val serverSocket = java.util.concurrent.atomic.AtomicReference<WebSocket?>()

    val serverListener = object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: okhttp3.Response) {
            serverSocket.set(webSocket)
            webSocket.send("""{"type":"authenticated","role":"host"}""")
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            received.offer(text)
        }

        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
            serverClosed.countDown()
        }
    }

    var connection: BackendEventConnection? = null

    try {
        server.enqueue(MockResponse().withWebSocketUpgrade(serverListener))

        val events = ArrayBlockingQueue<BackendEvent>(2)
        val failure = ArrayBlockingQueue<Throwable>(1)
        val token = "s".repeat(43)

        connection = BackendApiClient(server.url("/").toString()).openSessionEvents(
            sessionId = "session-123",
            bearerToken = token,
            listener = object : BackendEventListener {
                override fun onEvent(event: BackendEvent) {
                    events.offer(event)
                    if (event.type == "authenticated") authenticated.countDown()
                }

                override fun onFailure(error: Throwable) {
                    failure.offer(error)
                }

                override fun onClosed(code: Int, reason: String) {
                    clientClosed.countDown()
                }
            }
        )

        val request = server.takeRequest(3, TimeUnit.SECONDS)
            ?: error("WebSocket upgrade request was not received")
        val authFrame = received.poll(3, TimeUnit.SECONDS)
            ?: error("WebSocket authentication frame was not received")

        expect(
            request.path == "/api/v1/sessions/session-123/ws",
            "WebSocket uses the session event route"
        )
        expect(
            !request.path.orEmpty().contains(token),
            "bearer token is not put in the URL"
        )

        val auth = JsonParser.parseString(authFrame).asJsonObject
        expect(auth.get("type").asString == "authenticate", "authentication is the first client frame")
        expect(auth.get("token").asString == token, "authentication token is sent in the frame")
        expect(authenticated.await(3, TimeUnit.SECONDS), "server events reach the client listener")

        expect(
            connection.sendControlCommand(
                BackendControlCommand.REQUEST_CLOCK_SYNC,
                listOf("device-1")
            ),
            "host control command is queued"
        )

        val commandFrame = received.poll(3, TimeUnit.SECONDS)
            ?: error("control command was not received")
        val command = JsonParser.parseString(commandFrame).asJsonObject

        expect(command.get("type").asString == "control.command", "command uses the backend event schema")
        expect(command.get("command").asString == "request_clock_sync", "clock-sync command is serialized")
        expect(
            command.getAsJsonArray("target_device_ids").first().asString == "device-1",
            "target device is serialized"
        )

        failure.poll()?.let { throw it }

        check(serverSocket.get()?.close(1000, "test complete") == true) {
            "Server WebSocket rejected close"
        }

        check(serverClosed.await(3, TimeUnit.SECONDS)) {
            "Server WebSocket did not close"
        }

        check(clientClosed.await(3, TimeUnit.SECONDS)) {
            "Client WebSocket did not close"
        }
    } finally {
        connection?.close()
        server.shutdown()
    }
}

private fun indexedPcmPacketPreservesTheSourceTimeline() {
    val pcm = ByteArray(BackendIndexedPcmPacket.PCM_BYTES) { (it % 127).toByte() }
    val expectedSample = 3L * BackendIndexedPcmPacket.FRAMES_PER_PACKET
    val encoded = BackendIndexedPcmPacket.encode(expectedSample, pcm)
    val decoded = BackendIndexedPcmPacket.decode(encoded)

    expect(
        encoded.size == BackendIndexedPcmPacket.HEADER_BYTES + BackendIndexedPcmPacket.PCM_BYTES,
        "indexed PCM header and payload sizes are stable"
    )
    expect(decoded.firstSampleIndex == expectedSample, "source sample index survives encoding")
    expect(decoded.pcm16LittleEndian.contentEquals(pcm), "PCM payload survives encoding")

    var invalidIndexRejected = false
    try {
        BackendIndexedPcmPacket.encode(1L, pcm)
    } catch (_: IllegalArgumentException) {
        invalidIndexRejected = true
    }
    expect(invalidIndexRejected, "unaligned sample indexes are rejected")
}

private fun pairedClockProbesUseServerMonotonicTime() {
    val server = MockWebServer()
    val knownOffsetNs = 2_750_000_000L
    server.dispatcher = object : Dispatcher() {
        override fun dispatch(request: RecordedRequest): MockResponse {
            expect(
                request.path == "/api/v1/sessions/session-clock/clock",
                "clock probe uses the authenticated session clock endpoint"
            )
            val serverReceiveNs = System.nanoTime() + knownOffsetNs
            val serverSendNs = System.nanoTime() + knownOffsetNs
            return MockResponse().setResponseCode(200).setBody(
                """{"server_monotonic_ns":$serverSendNs,"server_receive_monotonic_ns":$serverReceiveNs,"server_send_monotonic_ns":$serverSendNs}"""
            )
        }
    }
    server.start()
    try {
        val client = BackendApiClient(server.url("/").toString())
        val offset = client.estimateServerClockOffsetNs(
            sessionId = "session-clock",
            bearerToken = "h".repeat(40),
            sampleCount = 3
        )
        expect(
            kotlin.math.abs(offset - knownOffsetNs) < 50_000_000L,
            "paired probes estimate the server-minus-local monotonic offset"
        )
        expect(server.requestCount == 6, "three paired probes issue six requests")
    } finally {
        server.shutdown()
    }
}

fun main() {
    createSessionUsesExpectedContract()
    joinSendsNormalizedCodeAndPlatform()
    hostAuthorizationAndConflictArePreserved()
    speakerCanLeaveItsOwnBackendSession()
    websocketAuthenticatesInFirstFrameAndSendsCommands()
    indexedPcmPacketPreservesSampleTimeline()
    pairedClockProbesUseServerMonotonicTime()
    runBackendSessionCoordinatorTests()
    println("Backend client and session coordinator contract tests passed.")
}
