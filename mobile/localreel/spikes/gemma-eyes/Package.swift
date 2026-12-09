// swift-tools-version: 6.2
// Spike: Gemma 4 E2B reads a picture on this Mac through llama.cpp b12977's mtmd (in the same xcframework the package already links).
// One 512 px frame in, a short description out, with seconds, tokens and peak footprint, on Metal or the CPU (what the simulator does).
import PackageDescription

let package = Package(
    name: "gemma-eyes",
    platforms: [.macOS(.v26)],
    targets: [
        // llama.xcframework: a gitignored symlink to ../../vendor-local/b12977-arm64/llama.xcframework (spikes/llama-spike/README.md says how it is built).
        .binaryTarget(name: "llama", path: "llama.xcframework"),
        .executableTarget(name: "gemma-eyes", dependencies: ["llama"], swiftSettings: [.swiftLanguageMode(.v5)]),
    ]
)
