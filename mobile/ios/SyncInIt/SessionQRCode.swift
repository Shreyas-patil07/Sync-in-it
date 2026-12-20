// SPDX-License-Identifier: Apache-2.0
import CoreImage.CIFilterBuiltins
import UIKit

enum SessionQRCode {
    private static let context = CIContext()
    private static let prefix = "SYNCINIT:JOIN:"

    static func payload(for roomCode: String) -> String {
        prefix + roomCode.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
    }

    static func parse(_ rawValue: String?) -> String? {
        guard let rawValue else { return nil }
        var value = rawValue.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        if value.hasPrefix(prefix) { value.removeFirst(prefix.count) }
        guard NativeProtocol.isValidRoomCode(value) else { return nil }
        return value
    }

    static func image(for roomCode: String) -> UIImage? {
        guard NativeProtocol.isValidRoomCode(roomCode) else { return nil }
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(payload(for: roomCode).utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
              let cgImage = context.createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cgImage)
    }
}
