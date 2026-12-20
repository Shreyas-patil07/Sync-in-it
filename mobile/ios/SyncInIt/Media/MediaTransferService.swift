// SPDX-License-Identifier: Apache-2.0
import Foundation
import UniformTypeIdentifiers

actor MediaTransferService {
    static let maximumTrackBytes: Int64 = 40 * 1_024 * 1_024
    private let baseURL: URL
    private let session: URLSession
    private let fileManager = FileManager.default

    init(baseURL: URL = NativeProtocol.mediaBaseURL, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.session = session
    }

    func upload(
        fileURL: URL,
        roomCode: String,
        hostToken: String,
        fileName overrideName: String? = nil,
        contentType overrideType: String? = nil
    ) async throws -> NativeTrack {
        let values = try fileURL.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey])
        guard values.isRegularFile == true else { throw transferError("The selected item is not a regular file.") }
        guard let fileSize = values.fileSize, fileSize > 0 else { throw transferError("The selected audio file is empty.") }
        guard Int64(fileSize) <= Self.maximumTrackBytes else { throw transferError("Audio files must be 40 MiB or smaller.") }

        let fileName = overrideName ?? fileURL.lastPathComponent
        let contentType = overrideType ?? Self.contentType(for: fileURL)
        guard contentType.hasPrefix("audio/") || contentType == "application/octet-stream" else {
            throw transferError("The selected file is not a supported audio asset.")
        }

        let encodedName = fileName.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_.~"))) ?? "audio"
        let endpoint = baseURL.appending(path: "upload").appending(path: roomCode)
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("Bearer \(hostToken)", forHTTPHeaderField: "Authorization")
        request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        request.setValue(encodedName, forHTTPHeaderField: "X-File-Name")

        let (data, response) = try await session.upload(for: request, fromFile: fileURL)
        guard let http = response as? HTTPURLResponse else { throw transferError("The upload server returned an invalid response.") }
        guard (200..<300).contains(http.statusCode) else {
            let message = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["message"] as? String
            throw transferError(message ?? "Upload failed with HTTP \(http.statusCode).")
        }
        guard let body = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let trackObject = body["track"] as? [String: Any],
              let track = NativeTrack(json: trackObject) else {
            throw transferError("The upload response did not contain a valid track.")
        }
        return track
    }

    func download(_ track: NativeTrack) async throws -> URL {
        guard let url = URL(string: track.url, relativeTo: baseURL)?.absoluteURL,
              url.scheme == "https" else {
            throw transferError("The server returned an invalid audio URL.")
        }
        var request = URLRequest(url: url)
        request.httpMethod = "GET"
        let (temporaryURL, response) = try await session.download(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw transferError("Audio download failed.")
        }
        let mimeType = http.mimeType ?? track.contentType
        guard mimeType.hasPrefix("audio/") || mimeType == "application/octet-stream" else {
            throw transferError("The server did not return an audio file.")
        }
        let attributes = try fileManager.attributesOfItem(atPath: temporaryURL.path)
        let size = (attributes[.size] as? NSNumber)?.int64Value ?? 0
        guard size > 0, size <= Self.maximumTrackBytes,
              track.sizeBytes <= 0 || size == track.sizeBytes else {
            throw transferError("The downloaded audio file is empty, too large or incomplete.")
        }

        let directory = try cacheDirectory()
        let safeName = track.name
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "\\", with: "_")
            .filter { !$0.isNewline && $0 != ":" }
        let destination = directory.appending(path: "\(track.id)_\(safeName.prefix(80))")
        if fileManager.fileExists(atPath: destination.path) {
            try fileManager.removeItem(at: destination)
        }
        try fileManager.moveItem(at: temporaryURL, to: destination)
        return destination
    }

    private func cacheDirectory() throws -> URL {
        let caches = try fileManager.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let directory = caches.appending(path: "SyncInIt/native-audio", directoryHint: .isDirectory)
        try fileManager.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory
    }

    static func contentType(for url: URL) -> String {
        if let type = UTType(filenameExtension: url.pathExtension), let mime = type.preferredMIMEType {
            return mime
        }
        return "application/octet-stream"
    }

    private func transferError(_ message: String) -> NSError {
        NSError(domain: "SyncInIt.Transfer", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }
}
