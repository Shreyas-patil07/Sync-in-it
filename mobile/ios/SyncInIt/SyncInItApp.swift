// SPDX-License-Identifier: Apache-2.0
import SwiftUI

@main
struct SyncInItApp: App {
    @StateObject private var store = SyncInItStore()

    var body: some Scene {
        WindowGroup {
            ContentView(store: store)
        }
    }
}
