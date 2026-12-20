// SPDX-License-Identifier: Apache-2.0
import SwiftUI

struct AppTheme {
    let isDark: Bool

    var page: Color { isDark ? Color(hex: 0x050610) : Color(hex: 0xF5F7FB) }
    var panel: Color { isDark ? Color(hex: 0x0E1220) : .white }
    var panelRaised: Color { isDark ? Color(hex: 0x141A2C) : Color(hex: 0xEEF2F8) }
    var ink: Color { isDark ? Color(hex: 0xF4F5FF) : Color(hex: 0x172033) }
    var muted: Color { isDark ? Color(hex: 0xAAB2CA) : Color(hex: 0x58657A) }
    var quiet: Color { isDark ? Color(hex: 0x7E89A8) : Color(hex: 0x778399) }
    var line: Color { isDark ? Color(hex: 0x21D2DCFF) : Color(hex: 0x24172033) }
    var cyan: Color { isDark ? Color(hex: 0x20DFF2) : Color(hex: 0x087F91) }
    var secondary: Color { isDark ? Color(hex: 0xB69BF7) : Color(hex: 0x7048A8) }
    var dangerSurface: Color { isDark ? Color(hex: 0x251B21) : Color(hex: 0xFFF1F3) }
    var dangerLine: Color { isDark ? Color(hex: 0x563642) : Color(hex: 0xE7BEC7) }
    var dangerInk: Color { isDark ? Color(hex: 0xE5A0AC) : Color(hex: 0xA12D41) }
    var error: Color { isDark ? Color(hex: 0xFFB5B8) : Color(hex: 0xB42336) }
    var selectedSurface: Color { isDark ? Color(hex: 0x1A2940) : Color(hex: 0xE8F0F9) }
    var accentText: Color { isDark ? Color(hex: 0x91EAF6) : Color(hex: 0x087F91) }
    var chatBubble: Color { isDark ? Color(hex: 0x202A47) : Color(hex: 0xE5ECF7) }
    var online: Color { isDark ? Color(hex: 0x67E7C7) : Color(hex: 0x14815C) }
    var connecting: Color { isDark ? Color(hex: 0xFFC36F) : Color(hex: 0xA56611) }
    var offline: Color { Color(hex: 0x657080) }
    var softSurface: Color { isDark ? Color.white.opacity(0.025) : Color(hex: 0xF1F4F9) }

    static let brandGradient = LinearGradient(
        colors: [
            Color(hex: 0x20DFF2),
            Color(hex: 0x2474FF),
            Color(hex: 0x8E39F5),
            Color(hex: 0xED35CF),
            Color(hex: 0xFF9C24)
        ],
        startPoint: .leading,
        endPoint: .trailing
    )
}

extension Color {
    init(hex: UInt32) {
        if hex > 0xFFFFFF {
            self.init(
                .sRGB,
                red: Double((hex >> 24) & 0xFF) / 255,
                green: Double((hex >> 16) & 0xFF) / 255,
                blue: Double((hex >> 8) & 0xFF) / 255,
                opacity: Double(hex & 0xFF) / 255
            )
        } else {
            self.init(
                .sRGB,
                red: Double((hex >> 16) & 0xFF) / 255,
                green: Double((hex >> 8) & 0xFF) / 255,
                blue: Double(hex & 0xFF) / 255,
                opacity: 1
            )
        }
    }
}

extension Font {
    static func geist(_ size: CGFloat, weight: GeistWeight = .regular) -> Font {
        .custom(weight.postScriptName, size: size)
    }

    static func geistMono(_ size: CGFloat) -> Font {
        .custom("GeistMono-Regular", size: size)
    }
}

enum GeistWeight {
    case regular, medium, semibold, bold

    var postScriptName: String {
        switch self {
        case .regular: "Geist-Regular"
        case .medium: "Geist-Medium"
        case .semibold: "Geist-SemiBold"
        case .bold: "Geist-Bold"
        }
    }
}
