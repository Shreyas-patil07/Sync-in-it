// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.protocol

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

const val NATIVE_PROTOCOL_VERSION = 1
const val NATIVE_PLATFORM = "android"
val REQUIRED_NATIVE_CAPABILITIES = setOf("rooms", "shared-audio", "scheduled-playback", "ntp-clock", "chat")

data class NativeTrack(
    val id: String,
    val name: String,
    val url: String,
    val contentType: String,
    val sizeBytes: Long,
)

data class NativeChatMessage(
    val id: String,
    val peerId: String,
    val username: String,
    val message: String,
    val sentAt: Long,
)

data class NativeServerEvent(
    val type: String,
    val requestId: String? = null,
    val code: String? = null,
    val message: String? = null,
    val protocolVersion: Int? = null,
    val platform: String? = null,
    val peerId: String? = null,
    val serverTime: Long? = null,
    val capabilities: Set<String> = emptySet(),
    val roomCode: String? = null,
    val hostToken: String? = null,
    val snapshot: JsonObject? = null,
    val playbackTrackId: String? = null,
    val track: NativeTrack? = null,
    val tracks: List<NativeTrack> = emptyList(),
    val chat: NativeChatMessage? = null,
    val chatMessages: List<NativeChatMessage> = emptyList(),
    val trackId: String? = null,
    val trackPositionSeconds: Double? = null,
    val serverTimeToExecute: Long? = null,
    val t0: Long? = null,
    val t1: Long? = null,
    val t2: Long? = null,
    val readyPeers: Int? = null,
    val readyPeerIds: Set<String> = emptySet(),
    val totalPeers: Int? = null,
    val resumePlayback: Boolean? = null,
    val raw: JsonObject,
)

object NativeProtocol {
    private val json = Json { ignoreUnknownKeys = true; isLenient = false }

    fun hello(appVersion: String, requestId: String) = buildJsonObject {
        put("type", "hello")
        put("requestId", requestId)
        put("protocolVersion", NATIVE_PROTOCOL_VERSION)
        put("platform", NATIVE_PLATFORM)
        put("appVersion", appVersion)
    }

    fun createRoom(username: String, requestId: String) = buildJsonObject {
        put("type", "create-room")
        put("requestId", requestId)
        put("username", username.trim().ifBlank { "Host" }.take(32))
    }

    fun joinRoom(roomCode: String, username: String, requestId: String) = buildJsonObject {
        put("type", "join-room")
        put("requestId", requestId)
        put("roomCode", roomCode.trim().uppercase())
        put("username", username.trim().ifBlank { "Listener" }.take(32))
    }

    fun leaveRoom(requestId: String) = buildJsonObject {
        put("type", "leave-room")
        put("requestId", requestId)
    }

    fun chatMessage(message: String, requestId: String) = buildJsonObject {
        put("type", "chat-message")
        put("requestId", requestId)
        put("message", message.trim().take(500))
    }

    fun selectTrack(trackId: String, requestId: String) = buildJsonObject {
        put("type", "select-track")
        put("requestId", requestId)
        put("trackId", trackId)
    }

    fun reorderTracks(trackIds: List<String>, requestId: String) = buildJsonObject {
        put("type", "reorder-tracks")
        put("requestId", requestId)
        put("trackIds", JsonArray(trackIds.map(::JsonPrimitive)))
    }

    fun trackReady(trackId: String) = buildJsonObject {
        put("type", "track-ready")
        put("trackId", trackId)
    }

    fun playRequest(trackId: String, positionSeconds: Double, requestId: String) = buildJsonObject {
        put("type", "play-request")
        put("requestId", requestId)
        put("trackId", trackId)
        put("trackPositionSeconds", positionSeconds.coerceAtLeast(0.0))
    }

    fun pauseRequest(requestId: String) = buildJsonObject {
        put("type", "pause-request")
        put("requestId", requestId)
    }

    fun seekRequest(trackId: String, positionSeconds: Double, requestId: String) = buildJsonObject {
        put("type", "seek-request")
        put("requestId", requestId)
        put("trackId", trackId)
        put("trackPositionSeconds", positionSeconds.coerceAtLeast(0.0))
    }

    fun ntpProbe(t0: Long, requestId: String) = buildJsonObject {
        put("type", "ntp-probe")
        put("requestId", requestId)
        put("t0", t0)
    }

    fun ntpQuality(rttMs: Double, offsetMs: Double) = buildJsonObject {
        put("type", "ntp-quality")
        put("rttMs", rttMs.coerceAtLeast(0.0))
        put("offsetMs", offsetMs)
    }

    fun encode(message: JsonObject): String = message.toString()

    fun parseServerEvent(raw: String): NativeServerEvent? = runCatching {
        val value = json.parseToJsonElement(raw).jsonObject
        fun string(name: String) = value[name]?.jsonPrimitive?.contentOrNull
        fun integer(name: String) = value[name]?.jsonPrimitive?.longOrNull?.toInt()
        fun long(name: String) = value[name]?.jsonPrimitive?.longOrNull
        fun double(name: String) = value[name]?.jsonPrimitive?.doubleOrNull
        fun boolean(name: String) = value[name]?.jsonPrimitive?.booleanOrNull

        val snapshot = value["snapshot"] as? JsonObject
        val playback = snapshot?.get("playback") as? JsonObject
        val playbackTrackId = playback?.get("trackId")?.jsonPrimitive?.contentOrNull
        val trackArray = (snapshot?.get("tracks") as? JsonArray)
            ?: (value["tracks"] as? JsonArray)
        val tracks = trackArray?.mapNotNull(::parseTrack).orEmpty()
        val chatMessages = (snapshot?.get("chat") as? JsonArray)
            ?.mapNotNull(::parseChatMessage)
            .orEmpty()
        val trackId = string("trackId")
        val peers = value["peers"] as? JsonArray
        val readyPeerIds = if (peers != null && trackId != null) {
            peers.mapNotNull { peer ->
                val peerObject = peer as? JsonObject ?: return@mapNotNull null
                val readyIds = peerObject["readyTrackIds"] as? JsonArray
                if (readyIds?.any { it.jsonPrimitive.contentOrNull == trackId } == true) {
                    peerObject["peerId"]?.jsonPrimitive?.contentOrNull
                } else {
                    null
                }
            }.toSet()
        } else {
            emptySet()
        }
        val readyPeers = if (peers != null && trackId != null) readyPeerIds.size else null

        NativeServerEvent(
            type = string("type") ?: return null,
            requestId = string("requestId"),
            code = string("code"),
            message = string("message"),
            protocolVersion = integer("protocolVersion"),
            platform = string("platform"),
            peerId = string("peerId"),
            serverTime = long("serverTime"),
            capabilities = (value["capabilities"] as? JsonArray)
                ?.mapNotNull { runCatching { it.jsonPrimitive.contentOrNull }.getOrNull() }
                ?.toSet().orEmpty(),
            roomCode = snapshot?.get("roomCode")?.jsonPrimitive?.contentOrNull,
            hostToken = string("hostToken"),
            snapshot = snapshot,
            playbackTrackId = playbackTrackId,
            track = parseTrack(value["track"]),
            tracks = tracks,
            chat = parseChatMessage(value["chat"]),
            chatMessages = chatMessages,
            trackId = trackId,
            trackPositionSeconds = double("trackPositionSeconds"),
            serverTimeToExecute = long("serverTimeToExecute"),
            t0 = long("t0"),
            t1 = long("t1"),
            t2 = long("t2"),
            readyPeers = readyPeers,
            readyPeerIds = readyPeerIds,
            totalPeers = peers?.size,
            resumePlayback = boolean("resumePlayback"),
            raw = value,
        )
    }.getOrNull()

    private fun parseChatMessage(element: JsonElement?): NativeChatMessage? {
        val value = element as? JsonObject ?: return null
        return runCatching {
            NativeChatMessage(
                id = value["id"]?.jsonPrimitive?.contentOrNull ?: return null,
                peerId = value["peerId"]?.jsonPrimitive?.contentOrNull ?: "",
                username = value["username"]?.jsonPrimitive?.contentOrNull ?: "Listener",
                message = value["message"]?.jsonPrimitive?.contentOrNull ?: return null,
                sentAt = value["sentAt"]?.jsonPrimitive?.longOrNull ?: 0L,
            )
        }.getOrNull()
    }

    private fun parseTrack(element: JsonElement?): NativeTrack? {
        val value = element as? JsonObject ?: return null
        return runCatching {
            NativeTrack(
                id = value["id"]?.jsonPrimitive?.contentOrNull ?: return null,
                name = value["name"]?.jsonPrimitive?.contentOrNull ?: "Audio track",
                url = value["url"]?.jsonPrimitive?.contentOrNull ?: return null,
                contentType = value["contentType"]?.jsonPrimitive?.contentOrNull ?: "audio/octet-stream",
                sizeBytes = value["size"]?.jsonPrimitive?.longOrNull ?: 0L,
            )
        }.getOrNull()
    }
}
