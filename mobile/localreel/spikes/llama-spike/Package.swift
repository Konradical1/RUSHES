// swift-tools-version: 6.2
// Spike: prove llama.cpp (as an xcframework binaryTarget) writes one roast line on this Mac. LlamaWriter is the part lifted into
// mobile/localreel. The xcframework is build output, kept out of git in mobile/localreel/vendor-local (README.md says how to make it).
import PackageDescription

let package = Package(
    name: "llama-spike",
    platforms: [.macOS(.v26), .iOS(.v26)],
    products: [.library(name: "LlamaWriter", targets: ["LlamaWriter"])], // a scheme to build it for iOS with xcodebuild
    targets: [
        // llama.xcframework is a gitignored symlink to vendor-local/b12977-arm64/llama.xcframework (README.md). ponytail: a local path
        // for now; to share it, upload vendor-local/b12977-arm64/llama-b12977-arm64-xcframework.zip as a release asset and use
        // .binaryTarget(name: "llama", url: "<that asset>", checksum: "1e708add165a738ce9da4cc0b9db19cd4bb2c5e4f04c1376e868b3101349c4cd").
        // Not the official release zip: since August 2026 it has no simulator slice, and its macOS slice is universal, which makes ggml
        // fall back to its slow generic CPU code.
        .binaryTarget(name: "llama", path: "llama.xcframework"),
        .target(name: "LlamaWriter", dependencies: ["llama"]),
        .executableTarget(name: "llama-spike", dependencies: ["LlamaWriter"]),
    ]
)
