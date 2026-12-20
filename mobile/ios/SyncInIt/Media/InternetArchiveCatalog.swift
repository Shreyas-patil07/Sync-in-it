// SPDX-License-Identifier: Apache-2.0
import Foundation

actor InternetArchiveCatalog {
    private let session: URLSession
    private let maximumBytes = MediaTransferService.maximumTrackBytes
    private let supportedTypes: [String: String] = [
        "mp3": "audio/mpeg",
        "ogg": "audio/ogg",
        "oga": "audio/ogg",
        "flac": "audio/flac",
        "m4a": "audio/mp4",
        "opus": "audio/opus",
        "wav": "audio/wav"
    ]

    init(session: URLSession = .shared) {
        self.session = session
    }

    func search(_ query: String, limit: Int = 30) async throws -> [CatalogTrack] {
        let normalized = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard normalized.count >= 2 else { throw catalogError("Enter at least two characters to search.") }

        let escaped = normalized.replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "\"", with: "\\\"")
        let archiveQuery = "mediatype:audio AND (title:\"\(escaped)\" OR creator:\"\(escaped)\")"
        var components = URLComponents(string: "https://archive.org/advancedsearch.php")!
        components.queryItems = [
            URLQueryItem(name: "q", value: archiveQuery),
            URLQueryItem(name: "output", value: "json"),
            URLQueryItem(name: "rows", value: String(min(max(limit, 1), 30))),
            URLQueryItem(name: "page", value: "1"),
            URLQueryItem(name: "fl[]", value: "identifier"),
            URLQueryItem(name: "fl[]", value: "mediatype")
        ]
        let result = try await json(from: components.url!)
        let response = result["response"] as? [String: Any]
        let docs = response?["docs"] as? [[String: Any]] ?? []
        var matches: [CatalogTrack] = []

        for document in docs {
            guard matches.count < limit,
                  (document["mediatype"] as? String ?? "audio").lowercased() == "audio",
                  let identifier = document["identifier"] as? String,
                  Self.validIdentifier(identifier) else { continue }

            let metadata = try? await metadata(for: identifier)
            guard let metadata,
                  let item = metadata["metadata"] as? [String: Any],
                  (item["mediatype"] as? String ?? "").lowercased() == "audio",
                  let license = Self.allowedLicense(item["licenseurl"] as? String) else { continue }

            let title = Self.text(item["title"])?.cleaned ?? identifier
            let artist = Self.text(item["creator"])?.cleaned ?? "Unknown artist"
            let files = metadata["files"] as? [[String: Any]] ?? []
            for file in files {
                guard matches.count < limit,
                      let name = file["name"] as? String,
                      Self.safeFileName(name),
                      (file["source"] as? String ?? "").lowercased() == "original",
                      (file["private"] as? String ?? "false").lowercased() != "true",
                      let size = Int64(Self.text(file["size"]) ?? ""),
                      size > 0, size <= maximumBytes else { continue }
                let ext = URL(fileURLWithPath: name).pathExtension.lowercased()
                guard let mime = supportedTypes[ext] else { continue }
                let fileTitle = URL(fileURLWithPath: name).deletingPathExtension().lastPathComponent
                    .replacingOccurrences(of: "_", with: " ")
                let rightsRequired = license.name != "CC0 1.0"
                let attribution = rightsRequired
                    ? "\"\(title)\" by \(artist) — https://archive.org/details/\(identifier) — \(license.url.absoluteString)"
                    : nil
                matches.append(
                    CatalogTrack(
                        id: "\(identifier)::\(name)",
                        title: title == identifier && files.count > 1 ? fileTitle : title,
                        artist: artist,
                        sourcePageURL: URL(string: "https://archive.org/details/\(identifier)")!,
                        archiveIdentifier: identifier,
                        fileName: name,
                        contentType: mime,
                        sizeBytes: size,
                        licenseName: license.name,
                        licenseURL: license.url,
                        attributionRequired: rightsRequired,
                        attributionText: attribution
                    )
                )
            }
        }
        return matches
    }

    func prepareForSession(_ track: CatalogTrack) async throws -> URL {
        guard Self.validIdentifier(track.archiveIdentifier), Self.safeFileName(track.fileName) else {
            throw catalogError("The selected catalogue result is invalid.")
        }
        let freshMetadata = try await metadata(for: track.archiveIdentifier)
        guard let item = freshMetadata["metadata"] as? [String: Any],
              (item["mediatype"] as? String ?? "").lowercased() == "audio",
              let license = Self.allowedLicense(item["licenseurl"] as? String),
              Self.normalizeLicense(license.url.absoluteString) == Self.normalizeLicense(track.licenseURL.absoluteString) else {
            throw catalogError("The item's licence changed or is no longer eligible. Search again before sharing.")
        }
        let files = freshMetadata["files"] as? [[String: Any]] ?? []
        guard let file = files.first(where: { ($0["name"] as? String) == track.fileName }),
              (file["source"] as? String ?? "").lowercased() == "original",
              (file["private"] as? String ?? "false").lowercased() != "true",
              let size = Int64(Self.text(file["size"]) ?? ""),
              size > 0, size <= maximumBytes else {
            throw catalogError("The selected audio asset is no longer available or exceeds the 40 MiB limit.")
        }

        var components = URLComponents(string: "https://archive.org/download")!
        components.path += "/\(track.archiveIdentifier)/\(track.fileName.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? track.fileName)"
        let request = URLRequest(url: components.url!)
        let (temporary, response) = try await session.download(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw catalogError("Internet Archive could not download this audio file.")
        }
        let mime = http.mimeType ?? track.contentType
        guard mime.hasPrefix("audio/") || mime == "application/octet-stream" else {
            throw catalogError("Internet Archive returned a non-audio file.")
        }
        let attributes = try FileManager.default.attributesOfItem(atPath: temporary.path)
        let downloadedSize = (attributes[.size] as? NSNumber)?.int64Value ?? 0
        guard downloadedSize == size, downloadedSize <= maximumBytes else {
            throw catalogError("The catalogue download was incomplete or exceeded the size limit.")
        }

        let caches = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let directory = caches.appending(path: "SyncInIt/catalogue", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let safeName = track.fileName.replacingOccurrences(of: "/", with: "_")
        let destination = directory.appending(path: "\(track.archiveIdentifier)_\(safeName)")
        if FileManager.default.fileExists(atPath: destination.path) {
            try FileManager.default.removeItem(at: destination)
        }
        try FileManager.default.moveItem(at: temporary, to: destination)
        return destination
    }

    private func metadata(for identifier: String) async throws -> [String: Any] {
        try await json(from: URL(string: "https://archive.org/metadata/\(identifier)")!)
    }

    private func json(from url: URL) async throws -> [String: Any] {
        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("JamTrack-iOS/0.1.0 (Sync In It)", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw catalogError("Internet Archive returned an unsuccessful response.")
        }
        guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw catalogError("Internet Archive returned invalid metadata.")
        }
        return object
    }

    private static func allowedLicense(_ rawValue: String?) -> (name: String, url: URL)? {
        guard let rawValue, var components = URLComponents(string: rawValue),
              components.host?.lowercased() == "creativecommons.org" else { return nil }
        components.scheme = "https"
        let path = components.path.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        let canonical: (String, String)?
        switch path {
        case "publicdomain/zero/1.0": canonical = ("CC0 1.0", "https://creativecommons.org/publicdomain/zero/1.0/")
        case "licenses/by/4.0": canonical = ("CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/")
        case "licenses/by-sa/4.0": canonical = ("CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/")
        default: canonical = nil
        }
        guard let canonical, let url = URL(string: canonical.1) else { return nil }
        return (canonical.0, url)
    }

    private static func normalizeLicense(_ value: String) -> String {
        value.trimmingCharacters(in: CharacterSet(charactersIn: "/")).lowercased().replacingOccurrences(of: "http://", with: "https://")
    }

    private static func validIdentifier(_ value: String) -> Bool {
        !value.isEmpty && value.range(of: "^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$", options: .regularExpression) != nil
    }

    private static func safeFileName(_ value: String) -> Bool {
        !value.isEmpty && value.count <= 240 && !value.contains("/") && !value.contains("\\") &&
        value != "." && value != ".." && !value.unicodeScalars.contains(where: CharacterSet.controlCharacters.contains)
    }

    private static func text(_ value: Any?) -> String? {
        if let string = value as? String { return string }
        if let strings = value as? [String] { return strings.joined(separator: ", ") }
        return nil
    }

    private func catalogError(_ message: String) -> NSError {
        NSError(domain: "SyncInIt.Catalog", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
    }
}

private extension String {
    var cleaned: String {
        replacingOccurrences(of: "<[^>]*>", with: " ", options: .regularExpression)
            .split(whereSeparator: \.isWhitespace)
            .joined(separator: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
