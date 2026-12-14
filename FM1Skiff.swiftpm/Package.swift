// swift-tools-version: 5.9

// FM1 Skiff: an app package for Swift Playgrounds (on the iPad itself) and Xcode.
// The web front end and the Skiff engine live in Web/ (a copy of the repository's web/ folder: tools/sync-web.sh).

import PackageDescription
import AppleProductTypes

let package = Package(
    name: "FM1 Skiff",
    platforms: [
        .iOS("16.0")
    ],
    products: [
        .iOSApplication(
            name: "FM1 Skiff",
            targets: ["AppModule"],
            bundleIdentifier: "com.fm1skiff.player",
            teamIdentifier: "",
            displayVersion: "1.0",
            bundleVersion: "1",
            appIcon: .asset("AppIcon"),
            accentColor: .presetColor(.orange),
            supportedDeviceFamilies: [
                .pad,
                .phone
            ],
            supportedInterfaceOrientations: [
                .portrait,
                .landscapeRight,
                .landscapeLeft,
                .portraitUpsideDown(.when(deviceFamilies: [.pad]))
            ],
            appCategory: .music
        )
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            path: ".",
            resources: [
                .copy("Web")
            ]
        )
    ]
)
