// SPDX-License-Identifier: Apache-2.0
package com.syncinit.mobile.ui

import android.graphics.Bitmap
import android.graphics.Color
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import java.util.Locale

internal object SessionQr {
    private const val PREFIX = "SYNCINIT:JOIN:"
    private val roomCodePattern = Regex("^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$")

    fun parsePayload(rawValue: String?): String? {
        val value = rawValue?.trim()?.uppercase(Locale.ROOT) ?: return null
        val roomCode = if (value.startsWith(PREFIX)) value.removePrefix(PREFIX) else value
        return roomCode.takeIf(roomCodePattern::matches)
    }

    fun createBitmap(roomCode: String, size: Int = 720): Bitmap {
        val normalizedCode = roomCode.trim().uppercase(Locale.ROOT)
        require(roomCodePattern.matches(normalizedCode)) { "Invalid Sync In It room code." }

        val matrix = QRCodeWriter().encode(
            "$PREFIX$normalizedCode",
            BarcodeFormat.QR_CODE,
            size,
            size,
            mapOf(EncodeHintType.MARGIN to 2),
        )
        return Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).also { bitmap ->
            for (y in 0 until size) {
                for (x in 0 until size) {
                    bitmap.setPixel(x, y, if (matrix.get(x, y)) Color.BLACK else Color.WHITE)
                }
            }
        }
    }
}
