// SPDX-License-Identifier: GPL-3.0-only
// FM1 Skiff: the Skiff firmware for the M-VAVE FM-1, as an iPad app. The app is a full-screen web view over the
// bundled front end (Web/), served from the app itself on 127.0.0.1 so the page is a secure context (AudioWorklet,
// WebAssembly) and works with no network. Saves go to the app's Documents folder; MIDI comes in through CoreMIDI.

import AVFoundation
import SwiftUI

@main
struct FM1SkiffApp: App {
    @StateObject private var player = PlayerModel()
    @Environment(\.scenePhase) private var phase

    init() {
        // play through the speaker even with the silent switch on, and take the audio while the app is in front
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
        try? session.setPreferredIOBufferDuration(0.005)
        try? session.setActive(true)
    }

    var body: some Scene {
        WindowGroup {
            PlayerView(player: player)
                .ignoresSafeArea()
                .statusBarHidden(true)
                .persistentSystemOverlays(.hidden)
                .preferredColorScheme(.dark)
        }
        .onChange(of: phase) { newPhase in
            // a groovebox shouldn't go to sleep mid-pattern
            UIApplication.shared.isIdleTimerDisabled = (newPhase == .active)
            if newPhase == .active {
                try? AVAudioSession.sharedInstance().setActive(true)
            }
        }
    }
}

struct PlayerView: View {
    @ObservedObject var player: PlayerModel

    var body: some View {
        ZStack {
            Color(red: 0.043, green: 0.043, blue: 0.051).ignoresSafeArea()
            PlayerWebView(webView: player.webView)
                .ignoresSafeArea()
            if let problem = player.problem {
                VStack(spacing: 12) {
                    Text("FM1 Skiff couldn't start").font(.title2.bold())
                    Text(problem).multilineTextAlignment(.center).foregroundStyle(.secondary)
                    Button("Try again") { player.start() }
                        .buttonStyle(.borderedProminent)
                }
                .padding(32)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20))
                .padding()
            }
        }
        .onAppear { player.start() }
    }
}
