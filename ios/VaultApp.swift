import SwiftUI

/// Obsidian Vault for iPhone. The app shows the live Vault website (GitHub Pages), so every update you push
/// reaches computers and this app at the same time, and nothing about the website changes for computers.
@main
struct VaultApp: App {
    static let hostedURL = URL(string: "https://yartproductions.github.io/TheVault/")!

    var body: some Scene {
        WindowGroup {
            VaultWebView(hostedURL: Self.hostedURL)
                .ignoresSafeArea()
                .background(Color(red: 0.043, green: 0.059, blue: 0.055))   // #0B0F0E, the Vault's background
                .preferredColorScheme(.dark)
        }
    }
}
