# UI sounds

**Nobody has listened to these files yet.** They were chosen by an automated pipeline from page text, ratings,
download counts and waveform measurements, and trimmed and levelled by measurement alone. Listen to all six on a
phone before shipping, and swap any that sound wrong.

All six are recordings of real objects, released by their authors under CC0 (public domain dedication), as stated
on each source page when it was opened on 2026-12-01. CC0 asks for no credit; this file is the record of where they
came from.

| File | What it is | Author | Source page | Licence | Source format | Edits |
|---|---|---|---|---|---|---|
| `shutter.wav` | The shutter of a 1960s Zeiss Contarex film SLR | Tonik1105 | https://freesound.org/people/Tonik1105/sounds/520684/ | CC0 1.0 | Freesound HQ preview MP3 (48 kHz stereo) of a 48 kHz 32-bit stereo WAV | 0.812 s to 1.112 s (300 ms), mixed to mono, 2 ms fade in, 80 ms fade out, gain -1.7 dB |
| `projector.wav` | A 35 mm Kinoton FP30 cinema projector starting up, no fan or lamp | Joseph Sardin (BigSoundBank) | https://bigsoundbank.com/35mm-cinema-projector-7-s0071.html | CC0 | Original WAV, 48 kHz 24-bit mono | 0.9 s to 3.9 s (the spin-up, 3 s), 50 ms fade in, 150 ms fade out, gain -5.5 dB |
| `clap.wav` | A clapperboard, recorded on a film shoot | Julien_Matthey | https://freesound.org/people/Julien_Matthey/sounds/484323/ | CC0 1.0 | Freesound HQ preview MP3 (48 kHz mono) of a 48 kHz 24-bit mono WAV | 0.131 s to 0.411 s (280 ms), 2 ms fade in, 100 ms fade out, gain -3.1 dB |
| `pop.wav` | A mouth pop | fleurescence | https://freesound.org/people/fleurescence/sounds/573153/ | CC0 1.0 | Freesound HQ preview MP3 (48 kHz mono) of a 48 kHz 16-bit mono WAV | 0 s to 0.2 s (200 ms), 2 ms fade in, 50 ms fade out, gain -3.0 dB |
| `stamp.wav` | A rubber stamp coming down | I.fekry | https://freesound.org/people/I.fekry/sounds/470710/ | CC0 1.0 | Freesound HQ preview MP3 (44.1 kHz stereo) of a 44.1 kHz 16-bit stereo WAV | 0.4955 s to 0.9455 s (450 ms), mixed to mono, resampled to 48 kHz, 2 ms fade in, 120 ms fade out, gain -9.7 dB |
| `knock.wav` | Three knocks on a light door, each firmer than the last | Joseph Sardin (BigSoundBank) | https://bigsoundbank.com/door-s0015.html | CC0 | Original WAV, 44.1 kHz 16-bit mono | 3.381 s to 4.101 s (the triple knock, 720 ms), resampled to 48 kHz, 2 ms fade in, 100 ms fade out, gain +0.9 dB |

## Notes

- Four of the six (shutter, clap, pop, stamp) come from Freesound's HQ preview MP3s, because the lossless originals
  need a Freesound login. The recordings are the same; the previews are lossy. Fetch the originals and run the same
  edits before a release. The two BigSoundBank files (projector, knock) are from lossless originals.
- Output format: mono, 48 kHz, 16-bit PCM WAV. PCM has no encoder priming delay, so a sound starts on its first sample.
  Each one-shot starts about 3 ms before its transient.
- Levels were matched with a plain gain (no compressor or limiter) on maximum momentary loudness (EBU R 128, measured
  with 0.5 s of padding), with a true-peak ceiling of -2.2 dBTP. The target was -24 LUFS for the one-shots and -27 for
  the projector. Measured results:

  | File | Max momentary loudness | True peak |
  |---|---|---|
  | `pop.wav` | -24.0 LUFS | -3.3 dBTP |
  | `stamp.wav` | -24.0 LUFS | -6.5 dBTP |
  | `knock.wav` | -26.1 LUFS | -2.2 dBTP |
  | `shutter.wav` | -27.8 LUFS | -2.2 dBTP |
  | `clap.wav` | -29.2 LUFS | -2.2 dBTP |
  | `projector.wav` | -27.0 LUFS | -9.6 dBTP |

  The knock, shutter and clap are short, sharp clicks that hit the peak ceiling before they reach the target, so they
  measure quieter than the pop and the stamp. Whether they also sound quieter is one of the things to check by ear.
- The stamp's source is clipped (it sits at 0 dBFS and reads +3.2 dBTP after resampling). The gain brings it down;
  it cannot undo the clipping.
- The edits are one ffmpeg chain per file: `atrim`, `aformat=channel_layouts=mono`, `aresample=48000`, `afade` in
  and out, `volume`, written with `-c:a pcm_s16le`.
