# llama-spike

Proves the bundled writer path on a Mac: llama.cpp (C API, release b12977 = v1.1.1, MIT) as an xcframework binaryTarget, the model
`gemma-4-E2B-it-Q4_0.gguf` (Apache-2.0), one roast line per beat. `Sources/LlamaWriter` is the code lifted into the real package.

## The xcframework (build output, never committed)

The official `llama-b12977-xcframework.zip` has only `ios-arm64` and a universal `macos-arm64_x86_64` slice (the simulator slice was
dropped in August 2026, ggml-org/llama.cpp#27252), and a universal slice makes ggml use its generic CPU code (about 6x slower). So it is
built from the same tag, arm64 only, with the official script (needs cmake: `python3 -m venv v && v/bin/pip install cmake`):

```sh
git clone --depth 1 --branch b12977 https://github.com/ggml-org/llama.cpp.git && cd llama.cpp
sed -e 's/-DCMAKE_OSX_ARCHITECTURES="arm64;x86_64"/-DCMAKE_OSX_ARCHITECTURES="arm64"/g' -e 's/archs="arm64 x86_64"/archs="arm64"/g' \
  build-xcframework.sh > build-xcframework-arm64.sh && chmod +x build-xcframework-arm64.sh
./build-xcframework-arm64.sh ios-sim ios-device macos     # about 2 min on an M5 Pro
mkdir -p <repo>/mobile/localreel/vendor-local/b12977-arm64 && cp -R build-apple/llama.xcframework <repo>/mobile/localreel/vendor-local/b12977-arm64/
cd <repo>/mobile/localreel/spikes/llama-spike && ln -sfn ../../vendor-local/b12977-arm64/llama.xcframework llama.xcframework
```

Slices: `ios-arm64` (device, Metal), `ios-arm64-simulator` (CPU), `macos-arm64`. 14 MB each, plus dSYMs.

## Model (never committed)

```sh
curl -L -o mobile/localreel/models-local/gemma-4-E2B-it-Q4_0.gguf \
  https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF/resolve/main/gemma-4-E2B-it-Q4_0.gguf
# sha256 8e30dff3ac4c8434c49a7036fa15564bdbb6044e42bf04550bf1a096ad7e6a52, 2841481184 bytes
```

## Run

```sh
swift build -c release
.build/release/llama-spike ../../models-local/gemma-4-E2B-it-Q4_0.gguf          # Metal
.build/release/llama-spike ../../models-local/gemma-4-E2B-it-Q4_0.gguf --cpu    # CPU only, as in the simulator
```
