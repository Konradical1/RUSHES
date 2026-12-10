// swift-tools-version: 6.2
// LocalReel: the on-device reel maker. README.md ("For module builders") says who edits what; only the package owner edits this file.
import Foundation
import PackageDescription

// llama.cpp b12977 (ios-arm64, ios-arm64-simulator, macos-arm64), unpacked by hand into gitignored vendor-local/ (README.md "Contracts").
// Linked only when the build asks for it with LOCALREEL_LLAMA=1 (the Lab's build.sh, `LOCALREEL_LLAMA=1 swift build`) and the framework is
// on disk: an app that embeds the package (the RUSHES app) never gets its 14 MB. Linked: ReelWriters compiles LlamaWriter (`#if canImport(llama)`).
let llamaPath = "vendor-local/b12977-arm64/llama.xcframework"
let hasLlama = Context.environment["LOCALREEL_LLAMA"] == "1" && FileManager.default.fileExists(atPath: Context.packageDirectory + "/" + llamaPath)

let core: Target.Dependency = "ReelCore"

let package = Package(
    name: "LocalReel",
    // iOS 16.4: the RUSHES app's own minimum (ExpoModulesCore). What needs newer (SpeechTranscriber, Foundation Models...) is behind
    // @available, and reelSupport() says when a phone cannot make reels at all. The Mac CLI stays on macOS 26.
    platforms: [.iOS("16.4"), .macOS(.v26)],
    products: [
        .library(name: "LocalReel", targets: ["LocalReel"]),
        .executable(name: "localreel", targets: ["ReelCLI"]),
    ],
    targets: [
        // Shared Codable types and protocols only (the engine's JSON, mirrored key for key).
        .target(name: "ReelCore"),
        // Picked media -> sensed items (the engine's ingest): AVFoundation, Vision, Sound Analysis, Speech.
        .target(name: "ReelSenses", dependencies: [core]),
        // The engine's decision logic, bundled JavaScript run in JavaScriptCore. Resources/engine.bundle.js (gitignored) is copied in by
        // scripts/build-bundle.sh; without it the target builds and EngineJS.bundledScript is nil.
        // .process, not .copy("Resources"): a bundle with a top folder named Resources fails codesign on iOS ("bundle format unrecognized").
        .target(name: "ReelEngineJS", dependencies: [core], resources: [.process("Resources")]),
        // NotesMaker and LineWriter: Apple Foundation Models, a bundled llama model, the line bank.
        .target(name: "ReelWriters", dependencies: [core] + (hasLlama ? ["llama"] : []), swiftSettings: hasLlama ? [.define("LLAMA")] : []),
        // Captions, cards, chat bubbles and speaker pictures drawn with Core Text / Core Graphics. Resources/fonts: the engine's OFL fonts.
        .target(name: "ReelSprites", dependencies: [core], resources: [.process("Resources")]),
        // AVFoundation composition, custom compositor, effects, transitions, grades, export.
        .target(name: "ReelVideo", dependencies: [core, "ReelSprites"]),
        // The sound mix and loudness.
        .target(name: "ReelAudio", dependencies: [core]),
        // Fish Audio client (the one network call of a make) and the offline stand-in voice.
        .target(name: "ReelVoice", dependencies: [core]),
        // The pipeline: media files + style + writer -> reel.mp4 and a JSON report.
        .target(name: "LocalReel", dependencies: [core, "ReelSenses", "ReelEngineJS", "ReelWriters", "ReelSprites", "ReelVideo", "ReelAudio", "ReelVoice"]),
        // The Mac command-line tool `localreel` (target ReelCLI: a module named localreel would collide with LocalReel on APFS).
        .executableTarget(name: "ReelCLI", dependencies: ["LocalReel"]),

        .testTarget(name: "ReelCoreTests", dependencies: [core]),
        .testTarget(name: "ReelSensesTests", dependencies: ["ReelSenses"]),
        .testTarget(name: "ReelEngineJSTests", dependencies: ["ReelEngineJS"]),
        .testTarget(name: "ReelWritersTests", dependencies: ["ReelWriters"], exclude: ["tools"]),
        .testTarget(name: "ReelSpritesTests", dependencies: ["ReelSprites"]),
        .testTarget(name: "ReelVideoTests", dependencies: ["ReelVideo"]),
        .testTarget(name: "ReelAudioTests", dependencies: ["ReelAudio"]),
        .testTarget(name: "ReelVoiceTests", dependencies: ["ReelVoice"]),
        .testTarget(name: "LocalReelTests", dependencies: ["LocalReel"]),
    ] + (hasLlama ? [.binaryTarget(name: "llama", path: llamaPath)] : []),
    swiftLanguageModes: [.v5]
)
