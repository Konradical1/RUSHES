// The Android side of RushesPhotos (index.ts has the shapes, ios/RushesPhotosModule.swift the iPhone's). Android gives
// the app no camera roll to read (no READ_MEDIA permission: Google Play refuses it for an app like this), so every id
// is a uri the app may already read: a file the system photo picker handed over (src/lib/roll.ts keeps it out of the
// cache), or what RUSHES shot and saved to the gallery itself (content://media/..., the app's own). Each item lands in
// the cache's rushes-send folder for make.ts to upload, as on the iPhone. A clip goes as it is when it already suits
// the reel; else Media3 Transformer encodes it at the asked size. A failure rejects with a short code that the phone's
// report keeps: gone (not there any more), kind (a photo asked for as a clip or the other way), read and copy (the
// file could not be read or written), file (faces: no picture in it), export:<n> (the encode failed, n Media3's error
// code or slow, big, error, and the original does not fit). `fallback` says why an encode gave way to the original:
// encode:<n>, encode:slow (no progress for stallMs), encode:big (it came out over the limit), encode:error.
package expo.modules.rushesphotos

import android.annotation.SuppressLint
import android.content.ContentResolver
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.media.ExifInterface
import android.media.MediaCodecList
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.OpenableColumns
import android.system.Os
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import androidx.core.content.pm.PackageInfoCompat
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.AudioEncoderSettings
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import com.google.android.gms.tasks.Tasks
import com.google.android.material.navigation.NavigationBarItemView
import com.google.android.material.navigation.NavigationBarView
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.text.ParseException
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

class Described : Record {
  @Field var ext: String = ""
  @Field var seconds: Double = 0.0
  @Field var w: Int = 0
  @Field var h: Int = 0
  @Field var bytes: Double? = null
  @Field var name: String? = null
  @Field var at: Double? = null // when it was taken (a photo's EXIF, a clip's own date), ms since 1970; null when it doesn't say
}

class Fetched : Record {
  @Field var uri: String = ""
  @Field var ext: String = ""
  @Field var bytes: Double = 0.0
  @Field var w: Int = 0
  @Field var h: Int = 0
  @Field var seconds: Double = 0.0
  @Field var ms: Double = 0.0
  @Field var preset: String? = null // a clip: "original" (sent as it is) or what encoded it ("media3:hevc:720p:2500k")
  @Field var cloud: Boolean = false // never: nothing here downloads
  @Field var fallback: String? = null
}

/** What the phone's judge makes of one item. No scene labels or utility here (Vision has them on the iPhone). */
class Score : Record {
  @Field var id: String = ""
  @Field var aesthetic: Double? = null // the iPhone's pre-iOS 18 stand-in: sharpness and exposure, -1 to 1
  @Field var utility: Boolean? = null
  @Field var faces: Int? = null // faces at least 8% of the picture's height
  @Field var favorite: Boolean = false
  @Field var burst: Boolean = false
  @Field var screen: Boolean = false // roll.ts knows a screenshot by its name
  @Field var live: Boolean = false
  @Field var slomo: Boolean = false
  @Field var seconds: Double = 0.0
  @Field var labels: List<String> = emptyList()
  @Field var colors: List<String> = emptyList()
}

class Preview : Record {
  @Field var id: String = ""
  @Field var jpeg: String = "" // base64
}

private const val YEAR_2000 = 946_684_800_000L // a date before this is a camera's zero, not when it was taken
private const val SOUND_BPS = 128_000.0 // what an encode's sound is reckoned at
// A clip that would need less than this to fit its bytes is cut short instead. ponytail: guessed, with the bits per
// pixel below; the reports' bytes_out per second say where they belong.
private const val FLOOR_KBPS = 500
private const val HEVC_BPP = 0.1
private const val H264_BPP = 0.15
// ponytail: fixed hue bands and thresholds, the iPhone's (set by eye on a few photos).
private const val COLOR_SHARE = 0.06

class RushesPhotosModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val resolver: ContentResolver
    get() = context.contentResolver

  // Shared by every score and previews call, so a few hundred items never run more than three at once.
  private val judging = Semaphore(3)
  // make.ts gets three items ready at once, but a phone has few hardware encoders (some one at 1080p): the encodes take
  // turns, and the stall watch starts with each one's turn. ponytail: one; two if the reports show encodes waiting long.
  private val encoding = Semaphore(1)
  // Bundled with the app, so it works on a phone without Play services. Small faces count: `faces` filters by height.
  private val detector by lazy {
    FaceDetection.getClient(
      FaceDetectorOptions.Builder()
        .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
        .setMinFaceSize(0.03f)
        .build()
    )
  }

  override fun definition() = ModuleDefinition {
    Name("RushesPhotos")

    // "1.1.0 (22)": the version and build this phone runs, for the phone's report.
    Constant("app") {
      val info = context.packageManager.getPackageInfo(context.packageName, 0)
      "${info.versionName ?: "?"} (${PackageInfoCompat.getLongVersionCode(info)})"
    }

    Function("isTestFlight") { false }

    // The system tab bar's buttons, left to right, each [x, y, width, height] in dp: the tutorial lights one up.
    AsyncFunction("tabFrames") { tabFrames() }.runOnQueue(Queues.MAIN)

    Function("describe") { id: String -> describe(id) }

    // Whether an item is still there: one shot here can be deleted in the gallery, as one in Photos can.
    Function("exists") { id: String -> exists(id) }

    // `network` and `stallMs` are for iCloud: nothing here downloads.
    AsyncFunction("fetchPhoto") Coroutine { id: String, _: Boolean, _: Double ->
      withContext(Dispatchers.IO) { fetchPhoto(id) }
    }

    AsyncFunction("exportVideo") Coroutine { id: String, presets: List<String>, maxBytes: Double, _: Boolean, stallMs: Double ->
      exportVideo(id, presets, maxBytes, stallMs)
    }

    AsyncFunction("score") Coroutine { ids: List<String> -> each(ids) { judge(it) } }

    AsyncFunction("previews") Coroutine { ids: List<String>, px: Double -> each(ids) { preview(it, px.toInt()) } }

    // Faces in a picture file (an entry's photo, already upright), at least `minHeight` of its height.
    AsyncFunction("faces") Coroutine { uri: String, minHeight: Double? ->
      withContext(Dispatchers.IO) {
        val image = decode(uriOf(uri), 1024) ?: throw fail("file")
        countFaces(image, minHeight ?: 0.04)
      }
    }

    // The iPhone's background upload spike (PhotoKit's extension) has no Android side.
    Function("syncStatus") { null }
    Function("syncSet") { _: Boolean, _: Boolean -> "none" }
    Function("syncSlots") { _: String -> }
  }

  // ---------- what an item is ----------

  /** A readable item: its uri, type, name and size as the file or the gallery says them. */
  private class Source(val uri: Uri, val mime: String, val name: String?, val bytes: Long?) {
    val video get() = mime.startsWith("video/")
  }

  private class Clip(val seconds: Double, val w: Int, val h: Int, val at: Double?, val bps: Double)

  private class Photo(val w: Int, val h: Int, val at: Double?, val orientation: Int)

  /** An id as a uri: content:// and file:// as they are, a bare path as a file. */
  private fun uriOf(id: String): Uri = if (id.startsWith("/")) Uri.fromFile(File(id)) else Uri.parse(id)

  private fun fileOf(uri: Uri): File? = if (uri.scheme == "file") uri.path?.let(::File) else null

  /** A content uri's name and size; null when there is no such row any more or it is not the app's to read. */
  private fun rowOf(uri: Uri): Pair<String?, Long?>? =
    try {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst()) Pair(c.getString(0), if (c.isNull(1)) null else c.getLong(1)) else null
      }
    } catch (e: Exception) {
      null
    }

  private fun exists(id: String): Boolean {
    val uri = uriOf(id)
    return fileOf(uri)?.isFile ?: (rowOf(uri) != null)
  }

  private fun source(id: String): Source? {
    val uri = uriOf(id)
    val file = fileOf(uri)
    val (name, bytes) = if (file != null) {
      if (!file.isFile) return null
      Pair(file.name, file.length())
    } else {
      rowOf(uri) ?: return null
    }
    // A picked file's name says little (the picker names every copied clip .mp4): its first bytes say what it is.
    val mime = (if (file == null) resolver.getType(uri) else null) ?: sniff(uri) ?: return null
    return Source(uri, mime.lowercase(Locale.US), name, bytes)
  }

  private fun sniff(uri: Uri): String? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    try {
      resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    } catch (e: Exception) {
      return null
    }
    bounds.outMimeType?.let { return it }
    return metadata(uri) { r ->
      if (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes") {
        r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE) ?: "video/mp4"
      } else {
        null
      }
    }
  }

  private fun <T> metadata(uri: Uri, read: (MediaMetadataRetriever) -> T): T? {
    val r = MediaMetadataRetriever()
    return try {
      r.setDataSource(context, uri)
      read(r)
    } catch (e: Exception) {
      null
    } finally {
      try {
        r.release()
      } catch (e: Exception) {
        // released already
      }
    }
  }

  /** A clip's length, its size the right way up, when it was taken and its bit rate. */
  private fun clipOf(uri: Uri): Clip? = metadata(uri) { r ->
    val num = { key: Int -> r.extractMetadata(key)?.toLongOrNull() ?: 0L }
    val turned = num(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 != 0L
    val w = num(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).toInt()
    val h = num(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT).toInt()
    Clip(
      num(MediaMetadataRetriever.METADATA_KEY_DURATION) / 1000.0,
      if (turned) h else w,
      if (turned) w else h,
      clipDate(r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DATE)),
      num(MediaMetadataRetriever.METADATA_KEY_BITRATE).toDouble(),
    )
  }

  /** A photo's size the right way up (by its EXIF orientation), and when it was taken. */
  private fun photoOf(uri: Uri): Photo {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    try {
      resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
    } catch (e: Exception) {
      // unreadable: no size
    }
    val exif = try {
      resolver.openInputStream(uri)?.use { ExifInterface(it) }
    } catch (e: Exception) {
      null
    }
    val orientation = exif?.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL) ?: ExifInterface.ORIENTATION_NORMAL
    val turned = orientation in 5..8 // transposed, or turned a quarter either way
    val at = photoDate(exif?.getAttribute("DateTimeOriginal"), exif?.getAttribute("OffsetTimeOriginal"))
      ?: photoDate(exif?.getAttribute("DateTimeDigitized"), exif?.getAttribute("OffsetTimeDigitized"))
    val w = max(0, bounds.outWidth)
    val h = max(0, bounds.outHeight)
    return Photo(if (turned) h else w, if (turned) w else h, at, orientation)
  }

  /** EXIF's "2026:12:17 10:11:12", in its own offset ("+01:00") when it has one, else the phone's time zone. */
  private fun photoDate(value: String?, offset: String?): Double? {
    if (value.isNullOrBlank()) return null
    val format = SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US).apply {
      isLenient = false
      timeZone = if (offset.isNullOrBlank()) TimeZone.getDefault() else TimeZone.getTimeZone("GMT${offset.trim()}")
    }
    return try {
      format.parse(value.trim())?.time?.takeIf { it > YEAR_2000 }?.toDouble()
    } catch (e: ParseException) {
      null
    }
  }

  /** A clip's own date, "20261217T101112.000Z" (UTC). */
  private fun clipDate(value: String?): Double? {
    if (value.isNullOrBlank()) return null
    for (pattern in listOf("yyyyMMdd'T'HHmmss.SSS'Z'", "yyyyMMdd'T'HHmmss'Z'", "yyyyMMdd'T'HHmmss")) {
      val format = SimpleDateFormat(pattern, Locale.US).apply {
        isLenient = false
        timeZone = TimeZone.getTimeZone("UTC")
      }
      val date = try {
        format.parse(value.trim())
      } catch (e: ParseException) {
        null
      } ?: continue
      return date.time.takeIf { it > YEAR_2000 }?.toDouble()
    }
    return null
  }

  private fun extOf(mime: String): String = when (mime) {
    "image/jpeg", "image/jpg" -> "jpg"
    "image/png" -> "png"
    "image/heic" -> "heic"
    "image/heif" -> "heif"
    "image/webp" -> "webp"
    "image/gif" -> "gif"
    "video/mp4" -> "mp4"
    "video/quicktime" -> "mov"
    "video/3gpp" -> "3gp"
    "video/webm" -> "webm"
    "video/x-matroska" -> "mkv"
    else -> mime.substringAfter('/').take(8)
  }

  private fun describe(id: String): Described? {
    val s = source(id) ?: return null
    val d = Described()
    d.ext = extOf(s.mime)
    d.bytes = s.bytes?.toDouble()
    d.name = s.name
    if (s.video) {
      clipOf(s.uri)?.let {
        d.seconds = it.seconds
        d.w = it.w
        d.h = it.h
        d.at = it.at
      }
    } else {
      val p = photoOf(s.uri)
      d.w = p.w
      d.h = p.h
      d.at = p.at
    }
    return d
  }

  // ---------- into the cache ----------

  /** A new file in the cache's rushes-send folder, which make.ts empties before a make and deletes from after each upload. */
  private fun cacheFile(ext: String): File {
    val dir = File(context.cacheDir, "rushes-send").apply { mkdirs() }
    return File(dir, "${UUID.randomUUID()}.$ext")
  }

  private fun copy(from: Uri, to: File) {
    try {
      (resolver.openInputStream(from) ?: throw fail("read")).use { input ->
        FileOutputStream(to).use { output -> input.copyTo(output, 1 shl 16) }
      }
    } catch (e: CodedException) {
      to.delete()
      throw e
    } catch (e: Exception) {
      to.delete()
      throw fail("copy") // a full phone, say
    }
  }

  private fun fetched(file: File, ext: String, preset: String?, started: Long, fallback: String? = null): Fetched {
    val clip = if (preset != null) clipOf(Uri.fromFile(file)) else null
    return Fetched().apply {
      uri = Uri.fromFile(file).toString()
      this.ext = ext
      bytes = file.length().toDouble()
      w = clip?.w ?: 0
      h = clip?.h ?: 0
      seconds = clip?.seconds ?: 0.0
      ms = (SystemClock.elapsedRealtime() - started).toDouble()
      this.preset = preset
      this.fallback = fallback
    }
  }

  /** The photo as it is, in its own format. */
  private fun fetchPhoto(id: String): Fetched {
    val started = SystemClock.elapsedRealtime()
    val s = source(id) ?: throw fail("gone")
    if (s.video) throw fail("kind")
    val photo = photoOf(s.uri)
    val ext = extOf(s.mime)
    val out = cacheFile(ext)
    copy(s.uri, out)
    return fetched(out, ext, null, started).apply {
      w = photo.w
      h = photo.h
    }
  }

  /** The clip into the cache as it is: a file of the app's own (a pick) is linked, so the pick stays when make.ts deletes this one. */
  private fun original(s: Source, started: Long, fallback: String?): Fetched {
    val ext = extOf(s.mime)
    val out = cacheFile(ext)
    val file = fileOf(s.uri)
    val linked = file != null && try {
      Os.link(file.path, out.path)
      true
    } catch (e: Exception) {
      false
    }
    if (!linked) copy(s.uri, out)
    return fetched(out, ext, "original", started, fallback)
  }

  /**
   * What the first of make.ts's presets asks for (src/lib/sending.ts presetsFor; only the first counts here, there is one
   * encoder): "RushesHEVC1280x720@2500" is HEVC inside 1280x720 at 2,500 kbit/s; an AVFoundation preset's own size
   * ("AVAssetExportPresetHEVC1920x1080", "AVAssetExportPreset1280x720"), Medium and Low as 480p and 360p.
   */
  private class Want(val long: Int, val short: Int, val kbps: Int?, val hevc: Boolean) {
    companion object {
      fun of(name: String): Want {
        val parts = Regex("(\\d+)x(\\d+)(?:@(\\d+))?").find(name)?.groupValues
        val a = parts?.get(1)?.toIntOrNull() ?: 0
        val b = parts?.get(2)?.toIntOrNull() ?: 0
        val (long, short) = when {
          a > 0 && b > 0 -> Pair(max(a, b), min(a, b))
          name.endsWith("LowQuality") -> Pair(640, 360)
          else -> Pair(854, 480)
        }
        return Want(long, short, parts?.get(3)?.toIntOrNull()?.takeIf { it > 0 }, name.contains("HEVC"))
      }
    }
  }

  /**
   * How a clip is sent: HEVC when asked and the phone has an encoder for it at that size (else H.264), its short side down to the
   * asked one (never up), at the asked rate or, with none asked, HEVC_BPP / H264_BPP bits a pixel at 30 fps.
   */
  private class Plan(val hevc: Boolean, val short: Int, val scale: Boolean, val kbps: Int)

  private fun planFor(want: Want, clip: Clip): Plan {
    val shortIn = min(clip.w, clip.h)
    val short = if (shortIn > 0) min(want.short, shortIn) else want.short
    val long = if (shortIn > 0) max(clip.w, clip.h) * short / shortIn else want.long
    val hevc = want.hevc && hasEncoder(MimeTypes.VIDEO_H265, long and -2, short and -2)
    val kbps = want.kbps ?: (long * short * 30 * (if (hevc) HEVC_BPP else H264_BPP) / 1000).toInt()
    return Plan(hevc, short, shortIn > short, kbps)
  }

  /**
   * The clip ready to upload, never over `maxBytes`. One that is already what would be asked for (an MP4 or MOV that
   * fits, at the asked size or under, at no more than half as much again as the asked rate) goes as it is: no encode,
   * no loss. The rest are encoded (Plan), at a rate that fits. An encode that fails gives way to the original when that
   * fits.
   */
  private suspend fun exportVideo(id: String, presets: List<String>, maxBytes: Double, stallMs: Double): Fetched {
    val started = SystemClock.elapsedRealtime()
    val s = withContext(Dispatchers.IO) { source(id) } ?: throw fail("gone")
    if (!s.video) throw fail("kind")
    val clip = withContext(Dispatchers.IO) { clipOf(s.uri) } ?: throw fail("read")
    val plan = planFor(Want.of(presets.firstOrNull() ?: ""), clip)
    val bytes = (s.bytes ?: 0L).toDouble()
    val fits = (s.mime == "video/mp4" || s.mime == "video/quicktime") && bytes > 0 && bytes <= maxBytes
    val bps = if (clip.bps > 0) clip.bps else bytes * 8 / max(clip.seconds, 0.1)
    if (fits && !plan.scale && bps <= plan.kbps * 1500.0) return withContext(Dispatchers.IO) { original(s, started, null) }
    val out = cacheFile("mp4")
    val why = try {
      val preset = encode(s.uri, out, plan, clip.seconds, maxBytes, stallMs)
      if (out.length() in 1..maxBytes.toLong()) return withContext(Dispatchers.IO) { fetched(out, "mp4", preset, started) }
      "encode:big"
    } catch (e: CancellationException) {
      out.delete()
      throw e
    } catch (e: CodedException) {
      e.code
    } catch (e: Exception) {
      "encode:error"
    }
    out.delete()
    if (fits) return withContext(Dispatchers.IO) { original(s, started, why) }
    throw fail(why.replaceFirst("encode", "export"))
  }

  // An encoder for `mime` that takes a w x h picture either way up. A phone's HEVC encoder can be smaller than its H.264
  // one (the emulator's stops at 512 x 512), and Media3's fallback would then shrink the clip to fit it: H.264 instead.
  private fun hasEncoder(mime: String, w: Int, h: Int) =
    MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos.any { info ->
      val type = if (info.isEncoder) info.supportedTypes.firstOrNull { it.equals(mime, ignoreCase = true) } else null
      type != null && try {
        val v = info.getCapabilitiesForType(type).videoCapabilities
        v == null || v.isSizeSupported(w, h) || v.isSizeSupported(h, w)
      } catch (e: Exception) {
        false
      }
    }

  /**
   * Encodes the clip into `out` by its Plan, at no more than fits `maxBytes` with the sound. A clip too long to fit even
   * at FLOOR_KBPS is cut short to what fits, as the iPhone's presets end a file at the limit. Returns what it used, for
   * the phone's report.
   * ponytail: frame rate, HDR and slow motion stay as the clip has them (the iPhone's own encode makes them 30 fps SDR);
   * a 60 fps clip simply gets fewer bits a frame, and an HDR one is tone-mapped only where Media3 falls back to it (no
   * HDR encoder). Add a FrameDropEffect or Composition's setHdrMode if the reels show it.
   */
  @androidx.annotation.OptIn(UnstableApi::class)
  private suspend fun encode(source: Uri, out: File, plan: Plan, seconds: Double, maxBytes: Double, stallMs: Double): String {
    val room = (maxBytes * 8 * 0.9 / max(seconds, 0.1) - SOUND_BPS) / 1000 // the rate that still fits, kbit/s
    val kbps = max(FLOOR_KBPS, min(plan.kbps.toDouble(), room).toInt())
    val endMs = if (room < FLOOR_KBPS) (maxBytes * 8 * 0.9 / (FLOOR_KBPS * 1000 + SOUND_BPS) * 1000).toLong() else null
    val item = MediaItem.Builder().setUri(source).apply {
      if (endMs != null) setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setEndPositionMs(endMs).build())
    }.build()
    val scale: List<Effect> = if (plan.scale) listOf(Presentation.createForShortSide(plan.short)) else emptyList()
    val edited = EditedMediaItem.Builder(item).setEffects(Effects(emptyList(), scale)).build()
    encoding.withPermit {
      withContext(Dispatchers.Main) { transform(edited, out, if (plan.hevc) MimeTypes.VIDEO_H265 else MimeTypes.VIDEO_H264, kbps, stallMs) }
    }
    return "media3:${if (plan.hevc) "hevc" else "h264"}:${plan.short}p:${kbps}k"
  }

  /**
   * One Transformer export, on the main thread's looper (Transformer's callbacks come on the thread that built it; the
   * work itself runs on its own). No progress for `stallMs` cancels it as encode:slow; time the phone spent asleep (a
   * long gap between checks) does not count.
   */
  @androidx.annotation.OptIn(UnstableApi::class)
  private suspend fun transform(edited: EditedMediaItem, out: File, mime: String, kbps: Int, stallMs: Double) =
    suspendCancellableCoroutine<Unit> { done ->
      val handler = Handler(Looper.getMainLooper())
      var watch: Runnable? = null
      fun end(error: Exception?) {
        watch?.let(handler::removeCallbacks)
        if (!done.isActive) return
        if (error == null) done.resume(Unit) else done.resumeWithException(error)
      }
      // The sound at SOUND_BPS, which the budget counts on: with no audio settings Media3 copies the clip's own sound,
      // and a 256 kbit/s one pushes a clip cut to fit over its size.
      val encoders = DefaultEncoderFactory.Builder(context)
        .setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(kbps * 1000).build())
        .setRequestedAudioEncoderSettings(AudioEncoderSettings.Builder().setBitrate(SOUND_BPS.toInt()).build())
        .setEnableFallback(true)
        .build()
      val transformer = Transformer.Builder(context)
        .setVideoMimeType(mime)
        .setEncoderFactory(encoders)
        .addListener(object : Transformer.Listener {
          override fun onCompleted(composition: Composition, exportResult: ExportResult) = end(null)

          override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) =
            end(fail("encode:${exportException.errorCode}"))
        })
        .build()
      transformer.start(edited, out.absolutePath)
      val progress = ProgressHolder()
      var seen = -1
      var last = SystemClock.elapsedRealtime()
      var tick = last
      watch = object : Runnable {
        override fun run() {
          val now = SystemClock.elapsedRealtime()
          if (now - tick > 5000) last = now // the phone slept: start counting again
          tick = now
          // A clip whose progress Transformer can't tell is taken to be moving.
          val state = transformer.getProgress(progress)
          if (state == Transformer.PROGRESS_STATE_UNAVAILABLE || (state == Transformer.PROGRESS_STATE_AVAILABLE && progress.progress > seen)) {
            seen = progress.progress
            last = now
          }
          if (now - last > stallMs) {
            transformer.cancel()
            end(fail("encode:slow"))
          } else {
            handler.postDelayed(this, 1000)
          }
        }
      }
      handler.postDelayed(watch!!, 1000)
      done.invokeOnCancellation {
        handler.post {
          watch?.let(handler::removeCallbacks)
          transformer.cancel()
        }
      }
    }

  // ---------- the judge ----------

  /** `work` on each item, three at a time off the main thread; what it can't do (null, or a failure) is left out. */
  private suspend fun <T> each(ids: List<String>, work: (String) -> T?): List<T> = coroutineScope {
    ids.map { id ->
      async(Dispatchers.IO) {
        judging.withPermit {
          try {
            work(id)
          } catch (e: Exception) {
            null
          }
        }
      }
    }.awaitAll().filterNotNull()
  }

  /** The picture an item is judged by, about `px` on the long side: a clip's middle frame, a photo the right way up. */
  private fun picture(s: Source, px: Int): Bitmap? = if (s.video) frame(s.uri, px) else decode(s.uri, px)

  private fun frame(uri: Uri, px: Int): Bitmap? = metadata(uri) { r ->
    val us = (r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) * 500 // the middle, in µs
    val got = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      r.getScaledFrameAtTime(us, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, px, px)
    } else {
      r.getFrameAtTime(us, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
    }
    got?.let { fit(it, px) }
  }

  private fun decode(uri: Uri, px: Int): Bitmap? {
    val photo = photoOf(uri)
    val long = max(photo.w, photo.h)
    if (long <= 0) return null
    var sample = 1
    while (long / (sample * 2) >= px) sample *= 2
    val options = BitmapFactory.Options().apply { inSampleSize = sample }
    val bitmap = try {
      resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
    } catch (e: Exception) {
      null
    } ?: return null
    val turn = upright(photo.orientation)
    val shown = if (turn == null) bitmap else Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, turn, true)
    return fit(shown, px)
  }

  /** EXIF's orientation as the turn that puts the picture the right way up; null when it already is. */
  private fun upright(orientation: Int): Matrix? = when (orientation) {
    ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> Matrix().apply { setScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_180 -> Matrix().apply { setRotate(180f) }
    ExifInterface.ORIENTATION_FLIP_VERTICAL -> Matrix().apply { setRotate(180f); postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_TRANSPOSE -> Matrix().apply { setRotate(90f); postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_90 -> Matrix().apply { setRotate(90f) }
    ExifInterface.ORIENTATION_TRANSVERSE -> Matrix().apply { setRotate(-90f); postScale(-1f, 1f) }
    ExifInterface.ORIENTATION_ROTATE_270 -> Matrix().apply { setRotate(-90f) }
    else -> null
  }

  private fun fit(b: Bitmap, px: Int): Bitmap {
    val long = max(b.width, b.height)
    if (long <= px) return b
    val k = px.toDouble() / long
    return Bitmap.createScaledBitmap(b, max(1, (b.width * k).toInt()), max(1, (b.height * k).toInt()), true)
  }

  private fun judge(id: String): Score? {
    val s = source(id) ?: return null // gone: left out, as on the iPhone
    val score = Score()
    score.id = id
    if (s.video) score.seconds = clipOf(s.uri)?.seconds ?: 0.0
    val image = picture(s, 320) ?: return score
    score.faces = runCatching { countFaces(image, 0.08) }.getOrNull() // ML Kit failed: no faces said, the rest still judged
    score.colors = colors(image)
    score.aesthetic = estimate(image)
    return score
  }

  private fun preview(id: String, px: Int): Preview? {
    val s = source(id) ?: return null
    val image = picture(s, px) ?: return null
    val jpeg = ByteArrayOutputStream().also { image.compress(Bitmap.CompressFormat.JPEG, 60, it) }
    return Preview().apply {
      this.id = id
      this.jpeg = Base64.encodeToString(jpeg.toByteArray(), Base64.NO_WRAP)
    }
  }

  /** Faces at least `minHeight` of the picture's height. Never on the main thread: it waits for ML Kit. */
  private fun countFaces(image: Bitmap, minHeight: Double): Int =
    Tasks.await(detector.process(InputImage.fromBitmap(image, 0))).count { it.boundingBox.height() >= image.height * minHeight }

  /**
   * The strong colours in a picture, for the day's shots ("something red"): each named colour that fills COLOR_SHARE of
   * a 32x32 copy or more with pixels saturated and bright enough to be called that colour, most first. The iPhone's.
   */
  private fun colors(image: Bitmap): List<String> {
    val n = 32
    val px = IntArray(n * n).also { Bitmap.createScaledBitmap(image, n, n, true).getPixels(it, 0, n, 0, 0, n, n) }
    val counts = mutableMapOf<String, Int>()
    for (c in px) {
      val r = Color.red(c) / 255.0
      val g = Color.green(c) / 255.0
      val b = Color.blue(c) / 255.0
      val hi = maxOf(r, g, b)
      val d = hi - minOf(r, g, b)
      if (hi < 0.3 || d / hi < 0.45) continue // too dark or too grey to name
      val h = (((if (hi == r) (g - b) / d else if (hi == g) 2 + (b - r) / d else 4 + (r - g) / d) * 60) + 360) % 360
      val name = when {
        h < 15 || h >= 345 -> "red"
        h < 40 -> "orange"
        h < 70 -> "yellow"
        h < 165 -> "green"
        h < 260 -> "blue"
        h < 300 -> "purple"
        else -> "pink"
      }
      counts[name] = (counts[name] ?: 0) + 1
    }
    val need = (n * n * COLOR_SHARE).toInt()
    return counts.entries.filter { it.value >= need }.sortedByDescending { it.value }.map { it.key }
  }

  /**
   * The iPhone's stand-in for Vision's aesthetics score before iOS 18, from a 64x64 grey copy: sharp and well exposed
   * near 1, blurred, black or blown out near -1. ponytail: two numbers, untuned, as there.
   */
  private fun estimate(image: Bitmap): Double {
    val n = 64
    val px = IntArray(n * n).also { Bitmap.createScaledBitmap(image, n, n, true).getPixels(it, 0, n, 0, 0, n, n) }
    val grey = IntArray(n * n) { (Color.red(px[it]) * 299 + Color.green(px[it]) * 587 + Color.blue(px[it]) * 114) / 1000 }
    var sum = 0L
    var edges = 0L
    for (y in 0 until n) {
      for (x in 0 until n) {
        val p = grey[y * n + x]
        sum += p
        if (x + 1 < n) edges += abs(p - grey[y * n + x + 1])
        if (y + 1 < n) edges += abs(p - grey[(y + 1) * n + x])
      }
    }
    val mean = sum.toDouble() / (n * n * 255)
    val sharp = min(1.0, edges.toDouble() / (2 * n * (n - 1) * 255) / 0.06)
    val exposed = max(0.0, 1 - abs(mean - 0.45) / 0.45)
    return (sharp * 0.7 + exposed * 0.3) * 2 - 1
  }

  // ---------- the tab bar ----------

  /**
   * The bottom navigation bar's items (react-native-screens draws Material's NavigationBarView), in dp from the window's
   * top left: with the app edge to edge, where JavaScript measures from. Found by class (an `is` check, which R8
   * renames along with the class in a release build; the names are gone there), so the app checks it got one per tab
   * and works the places out itself if not (src/lib/tour.ts tabRects).
   */
  @SuppressLint("RestrictedApi") // NavigationBarItemView is Material's own; only its type is read
  private fun tabFrames(): List<List<Double>> {
    val root = appContext.currentActivity?.window?.decorView ?: return emptyList()
    val density = root.resources.displayMetrics.density.toDouble()
    val frames = mutableListOf<List<Double>>()
    val at = IntArray(2)
    fun walk(view: View, inBar: Boolean) {
      if (view.visibility != View.VISIBLE) return
      if (inBar && view is NavigationBarItemView) {
        view.getLocationInWindow(at)
        frames.add(listOf(at[0], at[1], view.width, view.height).map { it / density })
        return
      }
      if (view is ViewGroup) {
        val bar = inBar || view is NavigationBarView
        for (i in 0 until view.childCount) walk(view.getChildAt(i), bar)
      }
    }
    walk(root, false)
    return frames.filter { it[2] > 0 }.sortedBy { it[0] }
  }

  private fun fail(code: String) = CodedException(code, "RUSHES could not read this photo or video ($code).", null)
}
