import AVFoundation
import Foundation
import ReelCore
#if os(macOS)
import VideoToolbox
#endif

// The engine's last steps, with AVAssetWriter: each part `-c:v h264_videotoolbox -b:v 8M -pix_fmt yuv420p -colorspace bt709
// -color_primaries bt709 -color_trc bt709 -color_range tv -r 30`, the mix `-c:a aac -b:a 160k`, joined `-c copy -movflags +faststart
// -t total`. One writer here: frames go in as they are made (a pool of pixel buffers, nothing held), the sound is read and encoded
// alongside, kept about a second ahead so the writer can interleave.

final class Encoder {
    private let writer: AVAssetWriter
    private let video: AVAssetWriterInput
    private let adaptor: AVAssetWriterInputPixelBufferAdaptor
    private var sound: (reader: AVAssetReader, output: AVAssetReaderTrackOutput, input: AVAssetWriterInput)?
    private var soundDone = false
    private let end: CMTime

    /// `frames`: the reel's length (the sound is cut there: `-t`).
    init(output: URL, frames: Int, audio: URL?, hardware: Bool) async throws {
        try? FileManager.default.removeItem(at: output)
        writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
        writer.shouldOptimizeForNetworkUse = true // faststart
        end = CMTime(value: CMTimeValue(frames), timescale: 30)
        var settings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: Reel.width, AVVideoHeightKey: Reel.height,
            AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
                                        AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
                                        AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2],
            AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 8_000_000,
                                              AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
                                              AVVideoExpectedSourceFrameRateKey: 30,
                                              // As the engine's h264_videotoolbox: no B-frames, a key frame every 12 (ffmpeg's default gop).
                                              AVVideoAllowFrameReorderingKey: false, AVVideoMaxKeyFrameIntervalKey: 12],
        ]
        #if os(macOS)
        if !hardware { settings[AVVideoEncoderSpecificationKey] = [kVTVideoEncoderSpecification_EnableHardwareAcceleratedVideoEncoder as String: false] }
        #endif
        video = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        video.expectsMediaDataInRealTime = false
        adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange,
            kCVPixelBufferWidthKey as String: Reel.width, kCVPixelBufferHeightKey as String: Reel.height,
            kCVPixelBufferIOSurfacePropertiesKey as String: [:],
        ])
        writer.add(video)
        if let audio {
            let asset = AVURLAsset(url: audio)
            if let track = try await asset.loadTracks(withMediaType: .audio).first {
                let reader = try AVAssetReader(asset: asset)
                reader.timeRange = CMTimeRange(start: .zero, duration: end)
                let out = AVAssetReaderTrackOutput(track: track, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 2,
                                                                                   AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsNonInterleaved: false])
                reader.add(out)
                let input = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 48000,
                                                                                   AVNumberOfChannelsKey: 2, AVEncoderBitRateKey: 160_000])
                input.expectsMediaDataInRealTime = false
                writer.add(input)
                guard reader.startReading() else { throw reader.error ?? ReelError.failed("cannot read \(audio.lastPathComponent)") }
                sound = (reader, out, input)
            }
        }
        guard writer.startWriting() else { throw writer.error ?? ReelError.failed("cannot write \(output.lastPathComponent)") }
        writer.startSession(atSourceTime: .zero)
    }

    /// Sound up to `t` + 1 s, as far as the writer takes it now.
    private func pumpSound(to t: CMTime) {
        guard let s = sound, !soundDone else { return }
        let ahead = CMTimeAdd(t, CMTime(value: 1, timescale: 1))
        while s.input.isReadyForMoreMediaData {
            guard let sb = s.output.copyNextSampleBuffer() else { s.input.markAsFinished(); soundDone = true; return }
            s.input.append(sb)
            if CMTimeCompare(CMSampleBufferGetPresentationTimeStamp(sb), ahead) > 0 { return }
        }
    }

    func append(_ pic: Pic, frame n: Int) async throws {
        let t = CMTime(value: CMTimeValue(n), timescale: 30)
        pumpSound(to: t)
        while !video.isReadyForMoreMediaData {
            if writer.status == .failed { throw writer.error ?? ReelError.failed("writer failed") }
            pumpSound(to: CMTimeAdd(t, CMTime(value: 1, timescale: 1)))
            try await Task.sleep(nanoseconds: 1_000_000)
        }
        guard let pool = adaptor.pixelBufferPool else { throw writer.error ?? ReelError.failed("no pixel buffer pool") }
        var pb: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pb)
        guard let pb else { throw ReelError.failed("no pixel buffer") }
        CVBufferSetAttachment(pb, kCVImageBufferColorPrimariesKey, kCVImageBufferColorPrimaries_ITU_R_709_2, .shouldPropagate)
        CVBufferSetAttachment(pb, kCVImageBufferTransferFunctionKey, kCVImageBufferTransferFunction_ITU_R_709_2, .shouldPropagate)
        CVBufferSetAttachment(pb, kCVImageBufferYCbCrMatrixKey, kCVImageBufferYCbCrMatrix_ITU_R_709_2, .shouldPropagate)
        pic.put(into: pb)
        guard adaptor.append(pb, withPresentationTime: t) else { throw writer.error ?? ReelError.failed("frame \(n) not written") }
    }

    func finish() async throws {
        video.markAsFinished()
        while sound != nil && !soundDone {
            if writer.status == .failed { break }
            pumpSound(to: .positiveInfinity)
            if !soundDone { try await Task.sleep(nanoseconds: 1_000_000) }
        }
        writer.endSession(atSourceTime: end)
        await writer.finishWriting()
        if writer.status != .completed { throw writer.error ?? ReelError.failed("writing the reel failed") }
    }

    func cancel() { writer.cancelWriting(); sound?.reader.cancelReading() }
}
