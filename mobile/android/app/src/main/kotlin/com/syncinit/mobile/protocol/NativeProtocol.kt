// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.protocol

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

const val NATIVE_PROTOCOL_VERSION = 1
const val NATIVE_PLATFORM = "android"
val REQUIRED_NATIVE_CAPABILITIES = setOf("rooms", "shared-audio", "scheduled-playback", "ntp-clock")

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

    fun encode(message: JsonObject): String = message.toString()

    fun parseServerEvent(raw: String): NativeServerEvent? = runCatching {
        val value = json.parseToJsonElement(raw).jsonObject
        fun string(name: String) = value[name]?.jsonPrimitive?.contentOrNull
        fun integer(name: String) = string(name)?.toIntOrNull()
        fun long(name: String) = string(name)?.toLongOrNull()
        val capabilities = (value["capabilities"] as? JsonArray)
            ?.mapNotNull { runCatching { it.jsonPrimitive.contentOrNull }.getOrNull() }
            ?.toSet().orEmpty()

        NativeServerEvent(
            type = string("type") ?: return null,
            requestId = string("requestId"),
            code = string("code"),
            message = string("message"),
            protocolVersion = integer("protocolVersion"),
            platform = string("platform"),
            peerId = string("peerId"),
            serverTime = long("serverTime"),
            capabilities = capabilities,
            roomCode = value["snapshot"]?.jsonObject?.get("roomCode")?.jsonPrimitive?.contentOrNull,
            hostToken = string("hostToken"),
            snapshot = value["snapshot"] as? JsonObject,
            raw = value,
        )
    }.getOrNull()
}
