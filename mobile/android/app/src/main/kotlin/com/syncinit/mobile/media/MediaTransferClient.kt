// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.media

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.syncinit.mobile.protocol.NativeTrack
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class MediaTransferClient(
    private val httpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .writeTimeout(90, TimeUnit.SECONDS)
        .retryOnConnectionFailure(false)
        .build(),
) {
    suspend fun uploadTrack(
        context: Context,
        baseUrl: String,
        roomCode: String,
        hostToken: String,
        uri: Uri,
    ): NativeTrack = withContext(Dispatchers.IO) {
        val resolver = context.contentResolver
        val fileName = queryDisplayName(context, uri)
        val mimeType = resolver.getType(uri)
            ?.takeIf { it.startsWith("audio/") }
            ?: "audio/octet-stream"
        val length = runCatching {
            resolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: -1L
        }.getOrDefault(-1L)
        if (length > MAX_TRACK_BYTES) throw IOException("Audio files must be 40 MiB or smaller.")

        val requestBody = object : RequestBody() {
            override fun contentType() = mimeType.toMediaType()
            override fun contentLength() = length

            override fun writeTo(sink: BufferedSink) {
                val input = resolver.openInputStream(uri)
                    ?: throw IOException("Android could not open the selected audio file.")
                input.use {
                    val buffer = ByteArray(COPY_BUFFER_BYTES)
                    var total = 0L
                    while (true) {
                        val read = it.read(buffer)
                        if (read < 0) break
                        if (read == 0) continue
                        total += read
                        if (total > MAX_TRACK_BYTES) {
                            throw IOException("Audio files must be 40 MiB or smaller.")
                        }
                        sink.write(buffer, 0, read)
                    }
                    if (length >= 0 && total != length) {
                        throw IOException("The selected audio file changed while uploading.")
                    }
                }
            }
        }

        executeUpload(baseUrl, roomCode, hostToken, fileName, mimeType, length, requestBody)
    }

    /** Streams a Jam Track cache file directly to the room upload endpoint. */
    suspend fun uploadTrack(
        baseUrl: String,
        roomCode: String,
        hostToken: String,
        file: File,
        fileName: String,
        contentType: String,
    ): NativeTrack = withContext(Dispatchers.IO) {
        if (!file.isFile || !file.canRead()) throw IOException("The prepared audio file is unavailable.")
        val length = file.length()
        if (length !in 1..MAX_TRACK_BYTES) {
            throw IOException("Audio files must be between 1 byte and 40 MiB.")
        }
        if (!contentType.startsWith("audio/") && contentType != "application/octet-stream") {
            throw IOException("The prepared file is not an audio asset.")
        }

        val requestBody = object : RequestBody() {
            override fun contentType() = contentType.toMediaType()
            override fun contentLength() = length

            override fun writeTo(sink: BufferedSink) {
                file.inputStream().use { input ->
                    val buffer = ByteArray(COPY_BUFFER_BYTES)
                    var total = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        if (read == 0) continue
                        total += read
                        if (total > MAX_TRACK_BYTES) {
                            throw IOException("The prepared audio file exceeds the 40 MiB limit.")
                        }
                        sink.write(buffer, 0, read)
                    }
                    if (total != length) {
                        throw IOException("The prepared audio file changed while uploading.")
                    }
                }
            }
        }

        executeUpload(baseUrl, roomCode, hostToken, fileName, contentType, length, requestBody)
    }

    private fun executeUpload(
        baseUrl: String,
        roomCode: String,
        hostToken: String,
        fileName: String,
        mimeType: String,
        length: Long,
        requestBody: RequestBody,
    ): NativeTrack {
        val encodedName = URLEncoder.encode(fileName, Charsets.UTF_8.name()).replace("+", "%20")
        val request = Request.Builder()
            .url(baseUrl.trimEnd('/') + "/upload/" + roomCode)
            .header("Authorization", "Bearer $hostToken")
            .header("X-File-Name", encodedName)
            .post(requestBody)
            .build()

        return httpClient.newCall(request).execute().use { response ->
            val responseText = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val detail = runCatching { JSONObject(responseText).optString("message") }.getOrNull()
                throw IOException(detail?.takeIf { it.isNotBlank() } ?: "Upload failed with HTTP ${response.code}.")
            }
            val trackJson = JSONObject(responseText).getJSONObject("track")
            NativeTrack(
                id = trackJson.getString("id"),
                name = trackJson.optString("name", fileName),
                url = trackJson.getString("url"),
                contentType = trackJson.optString("contentType", mimeType),
                sizeBytes = trackJson.optLong("size", length),
            )
        }
    }

    suspend fun downloadTrack(context: Context, track: NativeTrack): File = withContext(Dispatchers.IO) {
        val directory = File(context.cacheDir, "native-audio").apply {
            if (!exists() && !mkdirs()) throw IOException("Could not create the audio cache directory.")
        }
        val safeName = track.name.substringAfterLast('/')
            .replace(Regex("[^A-Za-z0-9._-]"), "_")
            .take(80)
            .ifBlank { "audio-track" }
        val target = File(directory, "${track.id}_$safeName")
        if (target.isFile && target.length() > 0 && (track.sizeBytes <= 0 || target.length() == track.sizeBytes)) {
            return@withContext target
        }
        val temporary = File(directory, "${track.id}.download")
        val request = Request.Builder().url(track.url).get().build()

        try {
            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) throw IOException("Audio download failed with HTTP ${response.code}.")
                val body = response.body ?: throw IOException("The server returned an empty audio response.")
                val responseContentType = body.contentType()?.toString()?.substringBefore(';') ?: track.contentType
                if (!responseContentType.startsWith("audio/") && responseContentType != "application/octet-stream") {
                    throw IOException("The server did not return an audio file.")
                }
                if (body.contentLength() > MAX_TRACK_BYTES) {
                    throw IOException("The audio file exceeds the 40 MiB download limit.")
                }
                var total = 0L
                body.byteStream().use { input ->
                    FileOutputStream(temporary).use { output ->
                        val buffer = ByteArray(COPY_BUFFER_BYTES)
                        while (true) {
                            val read = input.read(buffer)
                            if (read < 0) break
                            if (read == 0) continue
                            total += read
                            if (total > MAX_TRACK_BYTES) throw IOException("The downloaded audio exceeds the 40 MiB limit.")
                            output.write(buffer, 0, read)
                        }
                        output.fd.sync()
                    }
                }
                if (total == 0L || (track.sizeBytes > 0 && total != track.sizeBytes)) {
                    throw IOException("The downloaded audio file was incomplete.")
                }
            }
            if (target.exists() && !target.delete()) throw IOException("Could not replace the cached audio file.")
            if (!temporary.renameTo(target)) throw IOException("Could not finalize the downloaded audio file.")
            target
        } catch (error: Throwable) {
            temporary.delete()
            throw error
        }
    }

    private fun queryDisplayName(context: Context, uri: Uri): String {
        context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
            val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (index >= 0 && cursor.moveToFirst()) {
                cursor.getString(index)?.takeIf { it.isNotBlank() }?.let { return it.take(140) }
            }
        }
        return uri.lastPathSegment?.substringAfterLast('/')?.take(140) ?: "Audio track"
    }

    companion object {
        const val MAX_TRACK_BYTES = 40L * 1024 * 1024
        private const val COPY_BUFFER_BYTES = 64 * 1024
    }
}
