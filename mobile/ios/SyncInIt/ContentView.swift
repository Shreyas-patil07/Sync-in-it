// SPDX-License-Identifier: Apache-2.0
import SwiftUI
import UniformTypeIdentifiers
import UIKit

struct ContentView: View {
    @ObservedObject var store: SyncInItStore
    @AppStorage("dark_theme") private var isDarkTheme = true
    @State private var showIntro = true
    @State private var introExpanded = false
    @State private var showFilePicker = false
    @State private var showChat = false
    @State private var showQR = false
    @State private var showScanner = false
    @State private var introTaskStarted = false

    private var theme: AppTheme { AppTheme(isDark: isDarkTheme) }

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            theme.page.ignoresSafeArea()

            ScrollView {
                VStack(alignment: .leading, spacing: 17) {
                    BrandHeader(
                        connection: store.connectionState,
                        isDark: isDarkTheme,
                        onThemeChange: { isDarkTheme = $0 },
                        onStopSession: store.disconnect,
                        theme: theme
                    )

                    VStack(alignment: .leading, spacing: 5) {
                        HStack(spacing: 9) {
                            Text("Listen together.")
                                .font(.geist(30, weight: .bold))
                                .tracking(-1.4)
                                .foregroundStyle(theme.ink)
                            ConnectionIndicator(connection: store.connectionState, theme: theme)
                        }
                        Text("One room. One shared timeline.")
                            .font(.geist(14))
                            .foregroundStyle(theme.muted)
                    }

                    if store.connectionState == .inRoom {
                        RoomContent(
                            store: store,
                            theme: theme,
                            onUpload: { showFilePicker = true },
                            onShowQR: { showQR = true }
                        )
                    } else {
                        EntryContent(
                            store: store,
                            theme: theme,
                            onScanQR: { showScanner = true }
                        )
                    }

                    if !store.message.isEmpty && !Self.isRoutineMessage(store.message) {
                        Text(store.message)
                            .font(.geist(11))
                            .foregroundStyle(theme.quiet)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(.horizontal, 18)
                .padding(.top, 12)
                .padding(.bottom, store.connectionState == .inRoom ? 94 : 24)
            }
            .scrollIndicators(.hidden)

            if store.connectionState == .inRoom {
                Button {
                    showChat = true
                } label: {
                    Image(systemName: "bubble.left.and.bubble.right")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(theme.ink)
                        .frame(width: 54, height: 54)
                        .background(theme.panelRaised, in: Circle())
                        .overlay(Circle().stroke(theme.line, lineWidth: 1))
                        .shadow(color: .black.opacity(isDarkTheme ? 0.25 : 0.08), radius: 16, y: 6)
                }
                .accessibilityLabel("Open room chat")
                .padding(.trailing, 18)
                .padding(.bottom, 22)
                .transition(.scale.combined(with: .opacity))
            }

            if showIntro {
                IntroOverlay(theme: theme, expanded: introExpanded)
                    .transition(.opacity)
                    .zIndex(20)
                    .task {
                        guard !introTaskStarted else { return }
                        introTaskStarted = true
                        try? await Task.sleep(for: .milliseconds(1_750))
                        withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.65)) {
                            introExpanded = true
                        }
                        try? await Task.sleep(for: .milliseconds(700))
                        withAnimation(.easeOut(duration: 0.2)) {
                            showIntro = false
                        }
                    }
            }
        }
        .preferredColorScheme(isDarkTheme ? .dark : .light)
        .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.75), value: isDarkTheme)
        .fileImporter(
            isPresented: $showFilePicker,
            allowedContentTypes: [.audio],
            allowsMultipleSelection: false
        ) { result in
            switch result {
            case .success(let urls):
                if let url = urls.first { store.uploadFile(url) }
            case .failure(let error):
                store.presentMessage(error.localizedDescription)
            }
        }
        .sheet(isPresented: $showChat) {
            RoomChatSheet(store: store, theme: theme)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
                .presentationBackground(theme.panel)
        }
        .sheet(isPresented: $showQR) {
            if let code = store.activeRoomCode {
                SessionQRCodeSheet(roomCode: code, theme: theme)
                    .presentationDetents([.medium])
                    .presentationDragIndicator(.visible)
                    .presentationBackground(theme.panel)
            }
        }
        .sheet(isPresented: $showScanner) {
            NavigationStack {
                QRScannerView { code in
                    showScanner = false
                    store.joinRoom(code: code)
                }
                .ignoresSafeArea()
                .navigationTitle("Scan room QR")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button("Close") { showScanner = false }
                    }
                }
            }
        }
    }

    private static func isRoutineMessage(_ message: String) -> Bool {
        [
            "Clock synchronized. Audio can be scheduled when every device is ready.",
            "Synchronized play command executed.",
            "Synchronized pause command executed."
        ].contains(message)
    }
}

private struct BrandHeader: View {
    let connection: NativeConnectionState
    let isDark: Bool
    let onThemeChange: (Bool) -> Void
    let onStopSession: () -> Void
    let theme: AppTheme

    var body: some View {
        HStack(spacing: 8) {
            BrandIdentity(theme: theme)
            ThemeSwitch(isDark: isDark, onThemeChange: onThemeChange)
            Spacer(minLength: 4)
            Button(action: onStopSession) {
                HStack(spacing: 6) {
                    Circle().fill(theme.dangerInk).frame(width: 6, height: 6)
                    Text("Stop session")
                        .font(.geist(10, weight: .semibold))
                        .lineLimit(1)
                }
                .foregroundStyle(theme.dangerInk)
                .padding(.horizontal, 11)
                .frame(height: 36)
                .background(theme.dangerSurface, in: Capsule())
                .overlay(Capsule().stroke(theme.dangerLine, lineWidth: 1))
            }
            .disabled(!connection.isActive)
            .opacity(connection.isActive ? 1 : 0.48)
            .accessibilityLabel("Stop session and disconnect")
        }
    }
}

private struct BrandIdentity: View {
    let theme: AppTheme

    var body: some View {
        HStack(spacing: 8) {
            Image("SyncInItLogo")
                .resizable()
                .scaledToFit()
                .frame(width: 26, height: 26)
                .accessibilityHidden(true)
            (
                Text("sync").foregroundColor(theme.ink) +
                Text("in").foregroundColor(Color(hex: 0x20DFF2)) +
                Text("it").foregroundColor(theme.ink)
            )
            .font(.geist(19, weight: .bold))
            .tracking(-1.2)
            .fixedSize()
            .accessibilityLabel("Sync In It")
        }
    }
}

private struct ThemeSwitch: View {
    let isDark: Bool
    let onThemeChange: (Bool) -> Void
    @State private var dragProgress: CGFloat?

    private var progress: CGFloat { dragProgress ?? (isDark ? 1 : 0) }

    var body: some View {
        ZStack(alignment: .leading) {
            Capsule()
                .fill(isDark ? Color(hex: 0x101729) : Color(hex: 0xE9EDF5))
                .overlay(Capsule().stroke(isDark ? Color(hex: 0x1FDCE1FF) : Color(hex: 0x14172033), lineWidth: 1))

            HStack {
                Image(systemName: "sun.max")
                    .foregroundStyle(Color(hex: 0xC98720))
                    .opacity(isDark ? 1 : 0)
                    .rotationEffect(.degrees(isDark ? 0 : -110))
                    .scaleEffect(isDark ? 1 : 0.65)
                Spacer()
                Image(systemName: "moon")
                    .foregroundStyle(Color(hex: 0x65738A))
                    .opacity(isDark ? 0 : 1)
                    .rotationEffect(.degrees(isDark ? -110 : 0))
                    .scaleEffect(isDark ? 0.65 : 1)
            }
            .font(.system(size: 15, weight: .medium))
            .padding(.horizontal, 15)

            HStack(spacing: 5) {
                Image(systemName: isDark ? "moon" : "sun.max")
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(isDark ? Color(hex: 0x9BA9C0) : Color(hex: 0xC98720))
                Text(isDark ? "Dark" : "Light")
                    .font(.geist(11, weight: .semibold))
                    .foregroundStyle(isDark ? Color(hex: 0xF5F7FF) : Color(hex: 0x182338))
                    .lineLimit(1)
            }
            .padding(.horizontal, 9)
            .frame(width: 64, height: 34)
            .background(isDark ? Color(hex: 0x29354D) : .white, in: Capsule())
            .overlay(Capsule().stroke(isDark ? Color.white.opacity(0.08) : Color.white.opacity(0.95), lineWidth: 1))
            .shadow(color: .black.opacity(0.16), radius: 3, y: 1)
            .offset(x: 4 + 40 * progress)
        }
        .frame(width: 112, height: 42)
        .contentShape(Capsule())
        .gesture(
            DragGesture(minimumDistance: 0)
                .onChanged { value in
                    let starting = isDark ? CGFloat(1) : CGFloat(0)
                    dragProgress = min(1, max(0, starting + value.translation.width / 40))
                }
                .onEnded { value in
                    let next: Bool
                    if abs(value.translation.width) < 5 {
                        next = !isDark
                    } else {
                        next = (dragProgress ?? (isDark ? 1 : 0)) >= 0.5
                    }
                    dragProgress = nil
                    onThemeChange(next)
                }
        )
        .accessibilityElement()
        .accessibilityLabel("Appearance")
        .accessibilityValue(isDark ? "Dark" : "Light")
        .accessibilityAdjustableAction { direction in
            switch direction {
            case .increment: onThemeChange(true)
            case .decrement: onThemeChange(false)
            @unknown default: break
            }
        }
    }
}

private struct ConnectionIndicator: View {
    let connection: NativeConnectionState
    let theme: AppTheme

    private var color: Color {
        switch connection {
        case .ready, .inRoom: theme.online
        case .connecting, .negotiating: theme.connecting
        case .disconnected, .failed: theme.offline
        }
    }

    var body: some View {
        HStack(spacing: 5) {
            Circle().fill(color).frame(width: 7, height: 7)
            Text(connection.label.uppercased())
                .font(.geist(8, weight: .semibold))
                .tracking(1)
                .foregroundStyle(theme.quiet)
        }
        .padding(.horizontal, 9)
        .padding(.vertical, 6)
        .background(theme.panelRaised, in: Capsule())
    }
}

private struct EntryContent: View {
    @ObservedObject var store: SyncInItStore
    let theme: AppTheme
    let onScanQR: () -> Void

    var body: some View {
        switch store.connectionState {
        case .disconnected, .failed:
            VStack(spacing: 12) {
                if store.connectionState == .failed && !store.message.isEmpty {
                    Text(store.message)
                        .font(.geist(12))
                        .foregroundStyle(theme.error)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                BrandButton(
                    title: store.connectionState == .failed ? "Try again" : "Connect",
                    theme: theme,
                    action: store.connect
                )
                Button {
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                } label: {
                    Text("Background playback settings")
                        .font(.geist(12))
                        .foregroundStyle(theme.quiet)
                }
            }
        case .connecting, .negotiating:
            AppPanel(theme: theme) {
                VStack(alignment: .leading, spacing: 5) {
                    Text("Connecting to Sync In It…")
                        .font(.geist(16, weight: .semibold))
                        .foregroundStyle(theme.ink)
                    Text("This usually takes a moment.")
                        .font(.geist(12))
                        .foregroundStyle(theme.muted)
                }
                ProgressView().tint(theme.cyan)
            }
        case .ready:
            VStack(spacing: 12) {
                AppPanel(theme: theme) {
                    FieldLabel(title: "YOUR NAME", theme: theme)
                    TextField("Listener", text: $store.username)
                        .textInputAutocapitalization(.words)
                        .autocorrectionDisabled()
                        .font(.geist(15))
                        .foregroundStyle(theme.ink)
                        .padding(13)
                        .background(theme.softSurface, in: RoundedRectangle(cornerRadius: 13))
                    BrandButton(title: "Create a room", theme: theme, action: store.createRoom)
                }

                HStack(spacing: 10) {
                    Rectangle().fill(theme.line).frame(height: 1)
                    Text("OR JOIN")
                        .font(.geist(9, weight: .semibold))
                        .tracking(1.4)
                        .foregroundStyle(theme.quiet)
                    Rectangle().fill(theme.line).frame(height: 1)
                }

                AppPanel(theme: theme) {
                    FieldLabel(title: "ROOM CODE", theme: theme)
                    HStack(spacing: 8) {
                        TextField("Enter 8-character code", text: Binding(
                            get: { store.roomCodeInput },
                            set: { store.updateRoomCode($0) }
                        ))
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .keyboardType(.asciiCapable)
                        .font(.geistMono(15))
                        .tracking(1.5)
                        .foregroundStyle(theme.ink)
                        .padding(13)
                        .background(theme.softSurface, in: RoundedRectangle(cornerRadius: 13))
                        Button(action: onScanQR) {
                            Image(systemName: "qrcode.viewfinder")
                                .font(.system(size: 21, weight: .medium))
                                .foregroundStyle(theme.cyan)
                                .frame(width: 46, height: 46)
                                .background(theme.panelRaised, in: RoundedRectangle(cornerRadius: 12))
                        }
                        .accessibilityLabel("Scan session QR code")
                    }
                    SoftButton(
                        title: "Join room",
                        theme: theme,
                        enabled: store.roomCodeInput.count == 8,
                        action: store.joinRoom
                    )
                }
            }
        case .inRoom:
            EmptyView()
        }
    }
}

private struct RoomContent: View {
    @ObservedObject var store: SyncInItStore
    let theme: AppTheme
    let onUpload: () -> Void
    let onShowQR: () -> Void

    var body: some View {
        VStack(spacing: 15) {
            HStack(alignment: .center, spacing: 8) {
                VStack(alignment: .leading, spacing: 5) {
                    Text(store.role == "Host" ? "HOST ROOM" : "LISTENING ROOM")
                        .font(.geist(9, weight: .semibold))
                        .tracking(1.4)
                        .foregroundStyle(theme.quiet)
                    Text(store.activeRoomCode ?? "—")
                        .font(.geistMono(27))
                        .tracking(2)
                        .foregroundStyle(theme.ink)
                }
                Spacer(minLength: 0)
                if store.isHost {
                    SoftButton(title: "Show QR", theme: theme, action: onShowQR)
                }
                SoftButton(title: "Copy", theme: theme) {
                    if let code = store.copyRoomCode() {
                        UIPasteboard.general.string = code
                    }
                }
            }

            if store.isHost {
                DiscoverMusicCard(store: store, theme: theme, onUpload: onUpload)
            }

            if !store.tracks.isEmpty {
                PlaybackCard(store: store, theme: theme)
                LocalTimingCard(store: store, theme: theme)
                PlaylistCard(store: store, theme: theme)
            } else {
                AppPanel(theme: theme) {
                    Text(store.isHost ? "Add a song to start listening." : "Waiting for the Host to add a song.")
                        .font(.geist(13))
                        .foregroundStyle(theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }

            HStack {
                Spacer()
                DangerButton(title: "Leave room", theme: theme, action: store.leaveRoom)
            }
        }
    }
}

private struct DiscoverMusicCard: View {
    @ObservedObject var store: SyncInItStore
    let theme: AppTheme
    let onUpload: () -> Void

    var body: some View {
        AppPanel(theme: theme) {
            FieldLabel(title: "DISCOVER MUSIC", theme: theme)
            HStack(spacing: 8) {
                TextField("Try a genre, title or artist", text: $store.catalogQuery)
                    .font(.geist(13))
                    .foregroundStyle(theme.ink)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .padding(12)
                    .background(theme.softSurface, in: RoundedRectangle(cornerRadius: 12))
                    .disabled(store.isUploading || store.isSearchingCatalog)
                Button(action: onUpload) {
                    Label("Upload", systemImage: "arrow.up.doc")
                        .font(.geist(11, weight: .semibold))
                        .foregroundStyle(theme.cyan)
                        .padding(.horizontal, 10)
                        .frame(height: 44)
                        .background(theme.panelRaised, in: RoundedRectangle(cornerRadius: 12))
                }
                .disabled(store.isUploading)
            }
            BrandButton(
                title: store.isSearchingCatalog ? "Searching…" : "Search music",
                theme: theme,
                enabled: store.catalogQuery.trimmingCharacters(in: .whitespacesAndNewlines).count >= 2 &&
                    !store.isSearchingCatalog && !store.isUploading
            ) {
                store.searchCatalog()
            }
            Text("Internet Archive results only. Licence details are uploader-provided; review the source before sharing.")
                .font(.geist(10))
                .lineSpacing(3)
                .foregroundStyle(theme.quiet)

            if let destination = downloadSearchURL(store.catalogQuery) {
                Link("Search YTMP3 in browser ↗", destination: destination)
                    .font(.geist(12, weight: .semibold))
                    .foregroundStyle(theme.cyan)
            }
            Text("Download searches YTMP3 by title and artist. Return here and use Upload for audio you can share.")
                .font(.geist(11))
                .foregroundStyle(theme.muted)

            if store.isSearchingCatalog {
                HStack(spacing: 8) {
                    ProgressView().tint(theme.cyan)
                    Text("Searching eligible audio items…")
                        .font(.geist(11))
                        .foregroundStyle(theme.muted)
                }
            } else if store.catalogTracks.isEmpty && store.catalogQuery.count >= 2 {
                Text("No eligible results yet. Search to load matching tracks.")
                    .font(.geist(11))
                    .foregroundStyle(theme.quiet)
            }

            ForEach(store.catalogTracks) { track in
                CatalogResultRow(
                    track: track,
                    theme: theme,
                    isPreparing: store.preparingCatalogTrackID == track.id,
                    isDisabled: store.isUploading,
                    onAdd: { store.addCatalogTrack(track) }
                )
            }
        }
    }
}

private func downloadSearchURL(_ query: String) -> URL? {
    let text = query.trimmingCharacters(in: .whitespacesAndNewlines)
    guard text.count >= 2,
          let encoded = text.addingPercentEncoding(withAllowedCharacters: .alphanumerics)
    else { return nil }
    return URL(string: "https://ytmp3s.lt/#q=" + encoded)
}

private struct CatalogResultRow: View {
    let track: CatalogTrack
    let theme: AppTheme
    let isPreparing: Bool
    let isDisabled: Bool
    let onAdd: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(track.title)
                .font(.geist(14, weight: .semibold))
                .foregroundStyle(theme.ink)
                .lineLimit(2)
            Text(track.artist)
                .font(.geist(11))
                .foregroundStyle(theme.muted)
                .lineLimit(1)
            Text(track.licenseSummary)
                .font(.geist(10))
                .foregroundStyle(theme.quiet)
            if let attribution = track.attributionText {
                Text(attribution)
                    .font(.geist(10))
                    .foregroundStyle(theme.quiet)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let destination = downloadSearchURL(track.title + " " + track.artist) {
                Link("Download via YTMP3 ↗", destination: destination)
                    .font(.geist(12, weight: .semibold))
                    .foregroundStyle(theme.cyan)
            }
            HStack {
                Link("Source", destination: track.sourcePageURL)
                    .font(.geist(11, weight: .semibold))
                    .foregroundStyle(theme.cyan)
                Spacer()
                Button(action: onAdd) {
                    Text(isPreparing ? "Preparing…" : "Add to room")
                        .font(.geist(11, weight: .semibold))
                        .foregroundStyle(theme.cyan)
                }
                .disabled(isDisabled)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.panelRaised, in: RoundedRectangle(cornerRadius: 12))
    }
}

private struct PlaybackCard: View {
    @ObservedObject var store: SyncInItStore
    let theme: AppTheme
    @State private var isSeeking = false
    @State private var seekValue = 0.0

    private var activeTrack: NativeTrack? {
        store.tracks.first(where: { $0.id == store.activeTrackID }) ?? store.tracks.last
    }

    private var activeReady: Bool {
        guard let id = store.activeTrackID else { return false }
        return store.locallyReadyTrackIDs.contains(id)
    }

    private var readinessLabel: String {
        guard let id = store.activeTrackID else { return "No audio loaded." }
        if let counts = store.readyPeerCounts[id] {
            return "Ready on \(counts.ready)/\(counts.total) devices"
        }
        return activeReady ? "Ready on this device" : (store.trackStatuses[id] ?? "Preparing…")
    }

    var body: some View {
        AppPanel(theme: theme) {
            if store.isHost {
                BrandButton(
                    title: store.isPlaying ? "Pause together" : "Play together",
                    theme: theme,
                    enabled: store.isPlaying || store.canStartPlayback,
                    action: store.isPlaying ? store.pause : store.play
                )
            } else {
                Text(store.isPlaying ? "Playing together" : "Waiting for the Host to start")
                    .font(.geist(14, weight: .semibold))
                    .foregroundStyle(theme.ink)
            }

            FieldLabel(title: "NOW PLAYING", theme: theme)
            Text(activeTrack?.name ?? "No audio loaded.")
                .font(.geist(16, weight: .semibold))
                .foregroundStyle(theme.ink)
                .lineLimit(2)
            Text(readinessLabel)
                .font(.geist(11))
                .foregroundStyle(theme.muted)

            if store.playbackDuration > 0 {
                Slider(
                    value: Binding(
                        get: { isSeeking ? seekValue : store.playbackPosition },
                        set: {
                            isSeeking = true
                            seekValue = $0
                        }
                    ),
                    in: 0...max(store.playbackDuration, 0.1),
                    onEditingChanged: { editing in
                        if !editing {
                            isSeeking = false
                            store.seekTo(seekValue)
                        }
                    }
                )
                .tint(theme.cyan)
                .disabled(!store.isHost)

                HStack {
                    Text(formatTime(isSeeking ? seekValue : store.playbackPosition))
                    Spacer()
                    Text(formatTime(store.playbackDuration))
                }
                .font(.geistMono(10))
                .foregroundStyle(theme.quiet)
            } else {
                Text("Preparing playback controls…")
                    .font(.geist(10))
                    .foregroundStyle(theme.quiet)
            }

            if store.isHost {
                HStack(spacing: 8) {
                    SoftIconButton(symbol: "backward.end.fill", label: "Previous track", theme: theme) {
                        store.skipTrack(-1)
                    }
                    SoftIconButton(symbol: "gobackward.10", label: "Back 10 seconds", theme: theme) {
                        store.seekBy(-10)
                    }
                    SoftIconButton(symbol: "goforward.10", label: "Forward 10 seconds", theme: theme) {
                        store.seekBy(10)
                    }
                    SoftIconButton(symbol: "forward.end.fill", label: "Next track", theme: theme) {
                        store.skipTrack(1)
                    }
                }
            }
        }
    }

    private func formatTime(_ value: Double) -> String {
        let seconds = max(0, Int(value))
        return String(format: "%d:%02d", seconds / 60, seconds % 60)
    }
}

private struct LocalTimingCard: View {
    @ObservedObject var store: SyncInItStore
    let theme: AppTheme
    @State private var sliderValue = 0.0
    @State private var editing = false

    var body: some View {
        AppPanel(theme: theme) {
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 3) {
                    FieldLabel(title: "LOCAL TIMING", theme: theme)
                    Text("− advances · + delays this device")
                        .font(.geist(10))
                        .foregroundStyle(theme.muted)
                }
                Spacer()
                Text("\(store.timingOffsetMs > 0 ? "+" : "")\(store.timingOffsetMs) ms")
                    .font(.geistMono(13))
                    .foregroundStyle(theme.accentText)
            }
            Slider(
                value: Binding(
                    get: { editing ? sliderValue : Double(store.timingOffsetMs) },
                    set: { editing = true; sliderValue = $0 }
                ),
                in: -250...250,
                onEditingChanged: { active in
                    if !active {
                        editing = false
                        store.setTimingOffsetMs(Int(sliderValue.rounded()))
                    }
                }
            )
            .tint(theme.cyan)

            HStack(spacing: 8) {
                SoftButton(title: "−10 ms", theme: theme) {
                    store.setTimingOffsetMs(max(-250, store.timingOffsetMs - 10))
                }
                SoftButton(title: "Reset", theme: theme) {
                    store.setTimingOffsetMs(0)
                }
                SoftButton(title: "+10 ms", theme: theme) {
                    store.setTimingOffsetMs(min(250, store.timingOffsetMs + 10))
                }
            }
        }
    }
}

private struct PlaylistCard: View {
    @ObservedObject var store: SyncInItStore
    let theme: AppTheme

    var body: some View {
        AppPanel(theme: theme) {
            HStack(spacing: 8) {
                FieldLabel(title: "SESSION PLAYLIST", theme: theme)
                Spacer(minLength: 0)
                if store.isHost && store.tracks.count > 1 {
                    SoftButton(title: "Shuffle", theme: theme, compact: true, action: store.shuffleTracks)
                }
                if store.isHost {
                    SoftButton(
                        title: store.loopPlaylistEnabled ? "Loop on" : "Loop",
                        theme: theme,
                        compact: true
                    ) {
                        store.setLoopPlaylistEnabled(!store.loopPlaylistEnabled)
                    }
                }
            }

            ForEach(store.tracks.indices, id: \.self) { index in
                let track = store.tracks[index]
                let selected = track.id == store.activeTrackID
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(track.name)
                            .font(.geist(12, weight: .semibold))
                            .foregroundStyle(selected ? theme.ink : theme.muted)
                            .lineLimit(1)
                        Text(selected ? "Selected" : (store.trackStatuses[track.id] ?? "Waiting"))
                            .font(.geist(10))
                            .foregroundStyle(selected ? theme.accentText : theme.quiet)
                    }
                    Spacer(minLength: 4)
                    if selected {
                        Text("ACTIVE")
                            .font(.geist(9, weight: .bold))
                            .foregroundStyle(theme.accentText)
                    } else if store.isHost {
                        Button("SELECT") { store.selectTrack(track) }
                            .font(.geist(9, weight: .bold))
                            .foregroundStyle(theme.quiet)
                    }
                    if store.isHost {
                        VStack(spacing: 2) {
                            Button { store.moveTrack(track, by: -1) } label: {
                                Image(systemName: "chevron.up")
                                    .font(.system(size: 10, weight: .bold))
                                    .frame(width: 28, height: 23)
                            }
                            .disabled(index == 0)
                            Button { store.moveTrack(track, by: 1) } label: {
                                Image(systemName: "chevron.down")
                                    .font(.system(size: 10, weight: .bold))
                                    .frame(width: 28, height: 23)
                            }
                            .disabled(index == store.tracks.count - 1)
                        }
                        .foregroundStyle(theme.muted)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(selected ? theme.selectedSurface : theme.softSurface, in: RoundedRectangle(cornerRadius: 12))
                .contentShape(RoundedRectangle(cornerRadius: 12))
                .onTapGesture {
                    if store.isHost && !selected { store.selectTrack(track) }
                }
            }
        }
    }
}

private struct RoomChatSheet: View {
    @Environment(\.dismiss) private var dismiss
    @ObservedObject var store: SyncInItStore
    let theme: AppTheme
    @State private var draft = ""

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Room chat")
                        .font(.geist(19, weight: .bold))
                        .foregroundStyle(theme.ink)
                    Text("Messages for everyone in this room")
                        .font(.geist(11))
                        .foregroundStyle(theme.quiet)
                }
                Spacer()
                Button("Close") { dismiss() }
                    .font(.geist(12, weight: .semibold))
                    .foregroundStyle(theme.muted)
            }

            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 9) {
                        if store.chatMessages.isEmpty {
                            VStack(spacing: 5) {
                                Text("No messages yet")
                                    .font(.geist(14, weight: .semibold))
                                    .foregroundStyle(theme.ink)
                                Text("Start the conversation.")
                                    .font(.geist(11))
                                    .foregroundStyle(theme.quiet)
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 55)
                        }
                        ForEach(store.chatMessages) { message in
                            ChatBubble(message: message, currentPeerID: store.peerID, theme: theme)
                                .id(message.id)
                        }
                    }
                    .padding(.vertical, 5)
                }
                .onChange(of: store.chatMessages.count) {
                    if let last = store.chatMessages.last {
                        withAnimation(.easeOut(duration: 0.2)) { proxy.scrollTo(last.id, anchor: .bottom) }
                    }
                }
            }

            HStack(alignment: .bottom, spacing: 8) {
                TextField("Write a message…", text: $draft, axis: .vertical)
                    .lineLimit(1...3)
                    .font(.geist(13))
                    .foregroundStyle(theme.ink)
                    .padding(12)
                    .background(theme.softSurface, in: RoundedRectangle(cornerRadius: 14))
                    .onChange(of: draft) { draft = String(draft.prefix(500)) }
                Button {
                    if store.sendChatMessage(draft) { draft = "" }
                } label: {
                    Text("Send")
                        .font(.geist(12, weight: .bold))
                        .foregroundStyle(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? theme.quiet : theme.page)
                        .padding(.horizontal, 16)
                        .frame(height: 46)
                        .background(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? theme.panelRaised : Color(hex: 0x20DFF2), in: RoundedRectangle(cornerRadius: 13))
                }
                .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
        .padding(18)
        .background(theme.panel)
    }
}

private struct ChatBubble: View {
    let message: RoomChatMessage
    let currentPeerID: String?
    let theme: AppTheme

    private var mine: Bool {
        !message.peerID.isEmpty && message.peerID == currentPeerID
    }

    var body: some View {
        HStack {
            if mine { Spacer(minLength: 40) }
            VStack(alignment: .leading, spacing: 4) {
                if !mine {
                    Text(message.username)
                        .font(.geist(10, weight: .semibold))
                        .foregroundStyle(theme.accentText)
                }
                Text(message.message)
                    .font(.geist(13))
                    .foregroundStyle(theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Text(message.sentAt.formatted(date: .omitted, time: .shortened))
                    .font(.geist(9))
                    .foregroundStyle(theme.quiet)
                    .frame(maxWidth: .infinity, alignment: .trailing)
            }
            .padding(.horizontal, 13)
            .padding(.vertical, 11)
            .background(mine ? theme.chatBubble : theme.panelRaised, in: UnevenRoundedRectangle(
                topLeadingRadius: mine ? 15 : 5,
                bottomLeadingRadius: 15,
                bottomTrailingRadius: 15,
                topTrailingRadius: mine ? 5 : 15
            ))
            .frame(maxWidth: 280, alignment: mine ? .trailing : .leading)
            if !mine { Spacer(minLength: 40) }
        }
    }
}

private struct SessionQRCodeSheet: View {
    let roomCode: String
    let theme: AppTheme

    var body: some View {
        VStack(spacing: 14) {
            Text("Join this session")
                .font(.geist(19, weight: .semibold))
                .foregroundStyle(theme.ink)
            if let image = SessionQRCode.image(for: roomCode) {
                Image(uiImage: image)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 216, height: 216)
                    .padding(12)
                    .background(.white, in: RoundedRectangle(cornerRadius: 12))
            }
            Text("Scan with Sync In It on the joining device.")
                .font(.geist(12))
                .foregroundStyle(theme.muted)
            Text(roomCode)
                .font(.geistMono(17))
                .tracking(2)
                .foregroundStyle(theme.ink)
            Button {
                UIPasteboard.general.string = roomCode
            } label: {
                Label("Copy room code", systemImage: "doc.on.doc")
                    .font(.geist(12, weight: .semibold))
                    .foregroundStyle(theme.cyan)
            }
        }
        .padding(20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(theme.panel)
    }
}

private struct IntroOverlay: View {
    let theme: AppTheme
    let expanded: Bool

    var body: some View {
        GeometryReader { geometry in
            ZStack {
                theme.page.opacity(expanded ? 0 : 1)
                HStack(spacing: expanded ? 7 : 0) {
                    Image("SyncInItLogo")
                        .resizable()
                        .scaledToFit()
                        .frame(width: expanded ? 26 : 210, height: expanded ? 26 : 210)
                    (
                        Text("sync").foregroundColor(theme.ink) +
                        Text("in").foregroundColor(Color(hex: 0x20DFF2)) +
                        Text("it").foregroundColor(theme.ink)
                    )
                    .font(.geist(expanded ? 19 : 59.5, weight: .bold))
                    .tracking(expanded ? -1.2 : -3)
                    .fixedSize()
                }
                .position(
                    x: expanded ? 110 : geometry.size.width / 2,
                    y: expanded ? 36 : geometry.size.height / 2
                )
                .animation(.timingCurve(0.2, 0.8, 0.2, 1, duration: 0.65), value: expanded)
            }
            .ignoresSafeArea()
        }
        .allowsHitTesting(false)
    }
}

private struct AppPanel<Content: View>: View {
    let theme: AppTheme
    let content: Content

    init(theme: AppTheme, @ViewBuilder content: () -> Content) {
        self.theme = theme
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            content
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.panel, in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(theme.line, lineWidth: 1))
    }
}

private struct FieldLabel: View {
    let title: String
    let theme: AppTheme

    var body: some View {
        Text(title)
            .font(.geist(9, weight: .semibold))
            .tracking(1.4)
            .foregroundStyle(theme.quiet)
    }
}

private struct BrandButton: View {
    let title: String
    let theme: AppTheme
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.geist(14, weight: .bold))
                .foregroundStyle(enabled ? Color(hex: 0x080817) : theme.quiet)
                .frame(maxWidth: .infinity)
                .frame(minHeight: 48)
                .background(enabled ? AppTheme.brandGradient : LinearGradient(colors: [theme.panelRaised, theme.panelRaised], startPoint: .leading, endPoint: .trailing), in: RoundedRectangle(cornerRadius: 15))
        }
        .disabled(!enabled)
        .buttonStyle(.plain)
    }
}

private struct SoftButton: View {
    let title: String
    let theme: AppTheme
    var compact = false
    var enabled = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.geist(compact ? 10 : 11, weight: .semibold))
                .foregroundStyle(enabled ? theme.ink : theme.quiet)
                .padding(.horizontal, compact ? 9 : 13)
                .frame(minHeight: compact ? 34 : 42)
                .background(theme.softSurface, in: RoundedRectangle(cornerRadius: 13))
                .overlay(RoundedRectangle(cornerRadius: 13).stroke(theme.line, lineWidth: 1))
        }
        .disabled(!enabled)
        .buttonStyle(.plain)
    }
}

private struct SoftIconButton: View {
    let symbol: String
    let label: String
    let theme: AppTheme
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(theme.ink)
                .frame(maxWidth: .infinity)
                .frame(height: 42)
                .background(theme.softSurface, in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).stroke(theme.line, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

private struct DangerButton: View {
    let title: String
    let theme: AppTheme
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.geist(12, weight: .semibold))
                .foregroundStyle(theme.dangerInk)
                .padding(.horizontal, 15)
                .frame(height: 44)
                .background(theme.dangerSurface, in: RoundedRectangle(cornerRadius: 14))
                .overlay(RoundedRectangle(cornerRadius: 14).stroke(theme.dangerLine, lineWidth: 1))
        }
        .buttonStyle(.plain)
    }
}
