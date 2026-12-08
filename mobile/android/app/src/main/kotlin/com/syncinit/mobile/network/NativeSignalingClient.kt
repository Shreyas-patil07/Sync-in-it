// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.network

import com.syncinit.mobile.BuildConfig
import com.syncinit.mobile.protocol.NATIVE_PROTOCOL_VERSION
import com.syncinit.mobile.protocol.NativeProtocol
import com.syncinit.mobile.protocol.NativeServerEvent
import com.syncinit.mobile.protocol.REQUIRED_NATIVE_CAPABILITIES
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.UUID
import java.util.concurrent.TimeUnit

enum class NativeConnectionState { DISCONNECTED, CONNECTING, NEGOTIATING, READY, IN_ROOM, FAILED }

class NativeSignalingClient(
    private val endpoint: String = BuildConfig.SIGNALING_URL,
    private val appVersion: String = BuildConfig.VERSION_NAME,
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .build(),
) {
    private val _connectionState = MutableStateFlow(NativeConnectionState.DISCONNECTED)
    val connectionState = _connectionState.asStateFlow()
    private val _events = MutableSharedFlow<NativeServerEvent>(extraBufferCapacity = 64)
    val events = _events.asSharedFlow()
    @Volatile private var webSocket: WebSocket? = null

    fun connect() {
        val state = _connectionState.value
        if (state != NativeConnectionState.DISCONNECTED && state != NativeConnectionState.FAILED) return
        val request = runCatching { Request.Builder().url(endpoint).build() }.getOrElse {
            _connectionState.value = NativeConnectionState.FAILED
            _events.tryEmit(localError("invalid_endpoint", it.message ?: "Invalid signaling URL."))
            return
        }
        _connectionState.value = NativeConnectionState.CONNECTING
        webSocket = httpClient.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(socket: WebSocket, response: Response) {
                webSocket = socket
                _connectionState.value = NativeConnectionState.NEGOTIATING
                if (!socket.send(NativeProtocol.encode(NativeProtocol.hello(appVersion, requestId())))) {
                    failHandshake(socket, "hello_send_failed", "Could not send protocol negotiation.")
                }
            }

            override fun onMessage(socket: WebSocket, text: String) {
                val event = NativeProtocol.parseServerEvent(text)
                if (event == null) {
                    _events.tryEmit(localError("invalid_server_message", "The server sent invalid JSON."))
                    return
                }
                when (event.type) {
                    "hello-ack" -> {
                        val missing = REQUIRED_NATIVE_CAPABILITIES - event.capabilities
                        if (event.protocolVersion != NATIVE_PROTOCOL_VERSION || missing.isNotEmpty()) {
                            failHandshake(socket, "incompatible_server", "Server protocol or required capabilities do not match this app.")
                            return
                        }
                        _connectionState.value = NativeConnectionState.READY
                    }
                    "room-created", "room-joined" -> _connectionState.value = NativeConnectionState.IN_ROOM
                    "left-room", "room-closed" -> _connectionState.value = NativeConnectionState.READY
                    "error" -> if (_connectionState.value == NativeConnectionState.NEGOTIATING) {
                        _connectionState.value = NativeConnectionState.FAILED
                    }
                }
                _events.tryEmit(event)
            }

            override fun onFailure(socket: WebSocket, t: Throwable, response: Response?) {
                webSocket = null
                _connectionState.value = NativeConnectionState.FAILED
                _events.tryEmit(localError("connection_failed", t.message ?: "Signaling connection failed."))
            }

            override fun onClosed(socket: WebSocket, code: Int, reason: String) {
                webSocket = null
                if (_connectionState.value != NativeConnectionState.FAILED) {
                    _connectionState.value = NativeConnectionState.DISCONNECTED
                }
            }
        })
    }

    fun createRoom(username: String) = send(NativeProtocol.createRoom(username, requestId()))

    fun joinRoom(roomCode: String, username: String): Boolean {
        val normalized = roomCode.trim().uppercase()
        if (!normalized.matches(Regex("^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$"))) {
            _events.tryEmit(localError("invalid_room_code", "Room codes must contain eight valid characters."))
            return false
        }
        return send(NativeProtocol.joinRoom(normalized, username, requestId()))
    }

    fun leaveRoom() = send(NativeProtocol.leaveRoom(requestId()))
    fun sendChatMessage(message: String) = send(NativeProtocol.chatMessage(message, requestId()))
    fun reportTrackReady(trackId: String) = send(NativeProtocol.trackReady(trackId))
    fun selectTrack(trackId: String) = send(NativeProtocol.selectTrack(trackId, requestId()))
    fun reorderTracks(trackIds: List<String>) = send(NativeProtocol.reorderTracks(trackIds, requestId()))
    fun requestPlay(trackId: String, positionSeconds: Double) =
        send(NativeProtocol.playRequest(trackId, positionSeconds, requestId()))
    fun requestPause() = send(NativeProtocol.pauseRequest(requestId()))

    fun requestSeek(trackId: String, positionSeconds: Double) =
        send(NativeProtocol.seekRequest(trackId, positionSeconds, requestId()))

    fun probeClock() {
        send(NativeProtocol.ntpProbe(System.currentTimeMillis(), requestId()))
    }

    fun reportClockQuality(rttMs: Double, offsetMs: Double) {
        send(NativeProtocol.ntpQuality(rttMs, offsetMs))
    }

    fun disconnect() {
        val socket = webSocket
        webSocket = null
        _connectionState.value = NativeConnectionState.DISCONNECTED
        socket?.close(1000, "user-disconnect")
    }

    private fun send(message: JsonObject): Boolean {
        if (_connectionState.value != NativeConnectionState.READY &&
            _connectionState.value != NativeConnectionState.IN_ROOM
        ) {
            _events.tryEmit(localError("not_connected", "Connect and negotiate protocol v1 first."))
            return false
        }
        val socket = webSocket
        if (socket == null || !socket.send(NativeProtocol.encode(message))) {
            _events.tryEmit(localError("send_failed", "The signaling message could not be sent."))
            return false
        }
        return true
    }

    private fun failHandshake(socket: WebSocket, code: String, message: String) {
        _connectionState.value = NativeConnectionState.FAILED
        _events.tryEmit(localError(code, message))
        socket.close(1002, "protocol-incompatible")
    }

    private fun localError(code: String, message: String) = NativeServerEvent(
        type = "error",
        code = code,
        message = message,
        raw = buildJsonObject {
            put("type", "error")
            put("code", code)
            put("message", message)
        },
    )

    private fun requestId() = UUID.randomUUID().toString()
}
