// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.syncinit.mobile.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

data class NativeAppUpdate(
    val versionCode: Int,
    val versionName: String,
    val apkUrl: String,
    val sha256: String,
    val releaseUrl: String,
)

enum class UpdateInstallResult {
    PERMISSION_REQUIRED,
    INSTALLER_OPENED,
}

object NativeAppUpdater {
    private const val RELEASES_URL =
        "https://api.github.com/repos/Shreyas-patil07/Sync-in-it/releases?per_page=30"
    private const val APK_ASSET_NAME = "app-release.apk"
    private val http = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .callTimeout(60, TimeUnit.SECONDS)
        .build()

    suspend fun checkForUpdate(): NativeAppUpdate? = withContext(Dispatchers.IO) {
        runCatching {
            val request = Request.Builder()
                .url(RELEASES_URL)
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .header("User-Agent", "SyncInIt-Android-Updater")
                .build()

            http.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    null
                } else {
                    val releases = JSONArray(response.body?.string().orEmpty())
                    val candidates = ArrayList<NativeAppUpdate>()

                    for (index in 0 until releases.length()) {
                        val release = releases.optJSONObject(index) ?: continue
                        if (release.optBoolean("draft", true)) continue
                        if (!BuildConfig.VERSION_NAME.contains("preview", ignoreCase = true) &&
                            release.optBoolean("prerelease", false)
                        ) continue
                        val tag = release.optString("tag_name")
                        if (!tag.startsWith("native-android-v")) continue

                        val metadataText = extractUpdateMetadataJson(release.optString("body"))
                            ?: continue
                        val metadata = runCatching { JSONObject(metadataText) }.getOrNull() ?: continue
                        val versionCode = metadata.optInt("versionCode", 0)
                        val versionName = metadata.optString("versionName")
                        val sha256 = metadata.optString("sha256").lowercase()
                        if (versionCode <= BuildConfig.VERSION_CODE || versionName.isBlank()) continue
                        if (!sha256.isSha256()) continue

                        val assets = release.optJSONArray("assets") ?: continue
                        val apkUrl = (0 until assets.length())
                            .mapNotNull { assets.optJSONObject(it) }
                            .firstOrNull { it.optString("name") == APK_ASSET_NAME }
                            ?.optString("browser_download_url")
                            ?.takeIf { it.startsWith("https://") }
                            ?: continue

                        candidates += NativeAppUpdate(
                            versionCode = versionCode,
                            versionName = versionName,
                            apkUrl = apkUrl,
                            sha256 = sha256,
                            releaseUrl = release.optString("html_url"),
                        )
                    }

                    candidates.maxByOrNull { it.versionCode }
                }
            }
        }.getOrNull()
    }

    suspend fun download(update: NativeAppUpdate, context: Context): File = withContext(Dispatchers.IO) {
        val directory = File(context.cacheDir, "updates")
        if (!directory.exists() && !directory.mkdirs()) {
            throw IOException("Could not create update cache.")
        }

        val apkFile = File(directory, "sync-in-it-${update.versionCode}.apk")
        if (apkFile.isFile && sha256(apkFile).equals(update.sha256, ignoreCase = true)) {
            return@withContext apkFile
        }

        val temporaryFile = File(directory, "${apkFile.name}.download")
        temporaryFile.delete()
        val request = Request.Builder()
            .url(update.apkUrl)
            .header("User-Agent", "SyncInIt-Android-Updater")
            .build()

        http.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("Update download failed (HTTP ${response.code}).")
            val body = response.body ?: throw IOException("The update download was empty.")
            if (body.contentLength() > 100L * 1024L * 1024L) {
                throw IOException("The update package is larger than expected.")
            }

            val digest = MessageDigest.getInstance("SHA-256")
            body.byteStream().use { input ->
                FileOutputStream(temporaryFile).use { output ->
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        digest.update(buffer, 0, count)
                        output.write(buffer, 0, count)
                    }
                    output.fd.sync()
                }
            }

            val downloadedHash = digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
            if (!downloadedHash.equals(update.sha256, ignoreCase = true)) {
                temporaryFile.delete()
                throw IOException("The downloaded update failed its integrity check.")
            }
            if (!temporaryFile.renameTo(apkFile)) {
                temporaryFile.copyTo(apkFile, overwrite = true)
                temporaryFile.delete()
            }
        }

        apkFile
    }

    fun install(context: Context, apkFile: File): UpdateInstallResult {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !context.packageManager.canRequestPackageInstalls()
        ) {
            context.startActivity(
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${context.packageName}"),
                ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
            return UpdateInstallResult.PERMISSION_REQUIRED
        }

        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile,
        )
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, "application/vnd.android.package-archive")
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(intent)
        return UpdateInstallResult.INSTALLER_OPENED
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buffer = ByteArray(16 * 1024)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                digest.update(buffer, 0, count)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }
}

internal fun extractUpdateMetadataJson(body: String): String? {
    val marker = "syncinit-update:"
    var searchFrom = 0

    while (searchFrom < body.length) {
        val markerIndex = body.indexOf(marker, searchFrom)
        if (markerIndex < 0) return null

        val commentStart = body.lastIndexOf("<!--", markerIndex)
        val commentEnd = body.indexOf("-->", markerIndex)
        if (commentStart < 0 || commentEnd < 0) {
            searchFrom = markerIndex + marker.length
            continue
        }

        var jsonStart = markerIndex + marker.length
        while (jsonStart < commentEnd && body[jsonStart].isWhitespace()) jsonStart++
        if (jsonStart >= commentEnd || body[jsonStart] != '{') {
            searchFrom = markerIndex + marker.length
            continue
        }

        var depth = 0
        var inString = false
        var escaped = false
        for (index in jsonStart until commentEnd) {
            val char = body[index]
            if (inString) {
                when {
                    escaped -> escaped = false
                    char == '\\' -> escaped = true
                    char == '"' -> inString = false
                }
            } else {
                when (char) {
                    '"' -> inString = true
                    '{' -> depth++
                    '}' -> {
                        depth--
                        if (depth == 0) return body.substring(jsonStart, index + 1)
                    }
                }
            }
        }

        searchFrom = markerIndex + marker.length
    }

    return null
}

private fun String.isSha256(): Boolean =
    length == 64 && all { it in '0'..'9' || it in 'a'..'f' }
