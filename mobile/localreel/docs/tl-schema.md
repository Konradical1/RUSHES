# tl.json: the timeline contract

The object the engine's `render()` consumes (`engine/lib/render.mjs`), as observed in the five golden makes of 2026-12-09
(`engine/work/golden/<name>/`, gitignored) and read from the code. The Swift renderer draws exactly this. Everything here is decided by
JavaScript the app bundles unchanged; Swift only turns it into pixels and samples.

Line numbers are `engine/lib/render.mjs` unless another file is named (worktree state of 2026-12-09).

## 0. Conventions

- **Frame**: 1080 x 1920 (`W`, `H`, line 18), origin top left, x right, y down, whole pixels. 30 fps (`FPS`, line 18), constant.
- **Time**: seconds from the reel's first frame, float (not rounded to frames). `total` is the reel's length.
- **Frames from times**: a shot gets `frameCount(t0, dur) = round((t0 + dur) * 30) - round(t0 * 30)` frames (line 26), counted from the
  reel's start so rounding never accumulates. The finished file has `round(total * 30)` frames (observed: 735, 775, 464, 546, 586).
- **A sprite** (caption, layer, speaker) is on frames `n0 = round(t0 * 30)` to `n1 = max(n0 + 1, round(t1 * 30))`, `n1` exclusive, plus its
  exit frames after `n1` (line 869, 875-886).
- **Rounding**: JavaScript `Math.round` (half up). Swift must use `(x).rounded(.toNearestOrAwayFromZero)` for positives: same for t >= 0.
- **0..1 boxes**: face boxes on items and shots (`boxes`) are fractions of the upright picture; `faces` (after the cut) are reel pixels.
- **Gains** are linear amplitude factors (1 = unchanged), not dB, unless a name says dB/LUFS.

## 1. Top level

| field | type | unit | set by | render use |
|---|---|---|---|---|
| `total` | number | s | timeline (line 615) | length of every stream; fade/trim anchors |
| `shots` | Shot[] | | timeline, then cut/transitions/render | the picture, in order, butt-joined (concat, line 1139) |
| `texts` | Text[] | | timeline | one caption sprite each (lines 1314-1320) |
| `vos` | Voice[] | | timeline | narrator lines in the mix (line 935-939) |
| `fx` | Fx[] | | timeline, censor, dress, chatPings, transitions, levelFx | one sound each (line 972-980) |
| `faces` | Speaker[] | | timeline (cast genres only) | speaker picture sprites (line 1163-1169). `[]` in all goldens |
| `music` | Window[] | | timeline (line 570-576) | the bed's gain over time (line 957-959) |
| `talk` | Window[] | | timeline (line 580-588) | the bed steps down under talk in a clip (line 961-962) |
| `riser` | Riser \| null | | timeline (`riserFor`, line 384) | one rising sound into a big moment. `null` in all goldens |
| `musicLed` | bool | | timeline | no narrator: pacing only (`lib/pace.mjs`), not drawn |
| `beats` | Beat[] | | timeline | the plan's beats as cut (a chat split into its own beat); `shots[].b` and `texts[].line` index these. Not drawn |
| `talkMax` | number | 0..1 | timeline | pacing only |
| `pieces` | string | path | cut | folder of cut pieces. Not needed by Swift |
| `transitions` | Transition[] | | transitions (`lib/transitions.mjs` place) | report only; what is drawn is `shots[].edges` |
| `layers` | Layer[] | | genre `dress()` (none for recap/roast) and the render | dress layers (section 6). Absent before the render for recap/roast; the render puts chat bubbles in its own list, not here |
| `placed` | object | | render (line 1324) | output: where every text ended up, `{ shots (with faces as seen), texts: [{says,x,y,w,h,t0,t1}] }` |

## 2. Shot (`shots[]`)

Shots are contiguous: `shots[i].t0 + shots[i].dur == shots[i+1].t0` (to float precision) and the last ends at `total`.

| field | type | unit | optional | meaning / render use |
|---|---|---|---|---|
| `kind` | `video` \| `photo` \| `card` | | no | which chain builds the shot (lines 1111-1134) |
| `item` | string \| null | | no | item id (`c01`...). A plain card has `null`; a chat card keeps its screenshot's id |
| `t0` | number | s | no | start on the reel |
| `dur` | number | s | no | length on the reel |
| `b` | int | | no | index into `beats` |
| `hook`, `payoff` | bool | | no | first / last beat. Transitions never land on the payoff cut |
| `src` | string | path | video/photo | the original file. Read directly when `direct` is set |
| `clip` | number | s | video/photo | length of the source clip (photos: 0, observed) |
| `start` | number | s | video | where in the source clip the shot starts (photo: 0). Never repeats seconds of a clip shown elsewhere in the reel |
| `asked` | number | s | video/photo | the second the plan pointed at (input to placement, not drawn) |
| `hdr` | bool | | video/photo | HDR/HLG source: tone-mapped to SDR BT.709 (cut, line 696). Observed in roast-landen1 shot 4 and roast-bry2 shot 0 |
| `matrix` | string | | optional | source colour matrix (`bt709`, `bt601`...). Non-709 is converted to 709 (line 1101) |
| `still` | string | path | video/photo | first extracted frame (fallback if a clip cannot be cut) |
| `boxes` | Box[] | 0..1 | video/photo | face boxes of the item, `{x,y,w,h,t?}`, grown 30 % upward for hair (`faceBoxes`, line 302); `t` = clip second |
| `blur` | Rect[] | 0..1 | photo | privacy rects (names in a screenshot): gaussian blur sigma 40 on the piece itself (line 723-726). `[{0,0,1,1}]` means whole picture |
| `vol` | number | gain | optional | the clip's own sound level; absent = `look.clipVol`. 0 = muted (a song laid over a clip) |
| `said` | Window[] | s (reel) | optional | when someone talks in this shot (no narrator over it) |
| `loudAt` | number | s from t0 | optional | voiced payoff: the clip's sound rises from `clipVol` to `vol` over 0.25 s from here (line 899) |
| `rolls` | bool | | optional | carries on from the previous shot's frame (placement only) |
| `stops` | bool | | optional | the beat's freeze/punch lands in this shot (placement only) |
| `held` | number | s | optional | freeze hold this shot needs less footage for |
| `short` | bool | | optional | shorter than the usual minimum on purpose (pacing only) |
| `jump` | bool | | optional | one piece of a jump cut (several shots of one clip, same `b`) |
| `quote` | bool | | optional | the beat shows the clip's own words as subtitles; bed ducks to 0.12 under its talk |
| `slowed` | bool | | optional | a slowmo was added to fill the slot |
| `effects` | Effect[] | | optional | section 4. `at` is seconds from the shot's `t0` |
| `card` | Card | | card | `{kind, text, lines?}`. `kind: 'chat'` = drawn message thread (`lines`: strings); other kinds are a genre's `drawCard` |
| `edges` | Edge[] | | optional | transition sides drawn on this shot's first/last frames (section 5) |
| *cut adds* `w`, `h` | int | px | video/photo | size of the picture after the cut's scale: at most 1080 x 1920, aspect kept, even (`cutSize`, line 659); a photo piece is at most 1920 on its long side |
| *cut adds* `len` | number | s | video/photo | seconds of picture available (`take = min(dur + 0.25, clip - start)`, line 665) |
| *cut adds* `hasAudio` | bool | | video/photo | the source has a sound stream |
| *cut adds* `faces` | Box[] | px | video/photo | `boxes` mapped to reel pixels through the same layout as the picture (`screenBoxes`, line 738) |
| *cut adds* `direct` | `{take, rate}` | s, fps | optional | the shot is read straight from `src` at `start` for `take` s (no piece). `rate` = source avg fps |
| *cut adds* `piece` | string | path | optional | the cut piece (mp4 or jpg) when not direct: HDR clips, censored items, photos, clips too short for their slot |
| *cut adds* `bytes` | int | | | upload size (0 when direct). Not drawn |
| *render adds* `grade` | Grade \| null | | | section 7 |
| *render adds* `comp` | string | path | photo, drawn card | photo: still laid out at 2160 x 3840; card: drawn PNG (absent for a chat card with a ground) |
| *render adds* `under` | Shot \| false | | card | the shot whose footage is the card's ground |

### 2.1 Layout of a picture in the frame (`layout`, line 855-864; `fills` line 731; `widen` line 734)

`r = w / h`, target `9/16`:
- **fills** when `0.8 * 9/16 < r < 1.2 * 9/16`: scale to cover 1080 x 1920 (`force_original_aspect_ratio=increase`) and centre-crop.
- otherwise **framed**: a background and a foreground, foreground centred on the background.
  - background: scale to cover `108 x 192` (`bw = round(W/20)*2`), centre-crop, gaussian blur sigma 5, scale up to 1080 x 1920, brightness -0.1 (ffmpeg `eq`, additive on 0..1 luma).
  - foreground, landscape (`r >= 1.2`): width `round(W * k / 2) * 2` with `k = 1.3` (`k = 1` when `r >= 2.5`), height by aspect (even), then centre-cropped to width 1080.
  - foreground, other (portrait not near 9:16, square): fit inside 1080 x 1920 (`decrease`), even sides.
- Faces (`faces`) go through the same mapping (`screenBoxes`, line 738-744), so texts can keep off them.

"direct" vs "piece" (line 626-684) is only where the frames come from: the same filters (scale to <= 1080 x 1920, even, 30 fps by timestamps,
yuv420p limited range, `cutFilters` line 650) are applied either way. In Swift both are just "read `src` from `start` for `dur`".

### 2.2 Video shot chain (line 1124-1128)

source window `start .. start + len` -> to 30 fps -> layout -> time warp (freeze/slowmo, section 4) -> hold the last frame if short
(`tpad clone`) -> exactly `frameCount` frames -> effects (`finish`, line 802) -> transition edges -> BT.709 limited range.
Never looped. A clip a few frames short holds its last frame.

### 2.3 Photo shot chain: the slow zoom (line 1113-1117)

- `comp`: the piece laid out (2.1) at **2160 x 3840** once (line 1276), so the zoom stays sharp.
- `frames = frameCount(t0, dur)`, `zm = min(0.16, look.zoom * max(1, dur / 2.5))` (rounded to 4 decimals). Both goldens' looks: `zoom 0.05`.
- even shot index `i`: `z(on) = 1 + zm * on / frames` (push in); odd `i`: `z(on) = (1 + zm) - zm * on / frames` (pull out). `on` = output frame 0..frames-1. **Linear**, no easing. The index is the shot's index in `tl.shots` (cards and clips count).
- crop window `iw/z x ih/z` centred (`x = iw/2 - iw/z/2`, same for y) of the 2160 x 3840 comp, scaled to 1080 x 1920.
- then warp, effects, edges as for video.

### 2.4 Card shot chain (line 1118-1123, 1283-1290)

- ground (`under`, unless `look.cardUnder === null`): the nearest earlier shot with footage (else the next one). A clip is played slowed by `max(2, dur / max(0.1, under.len))` (half speed or slower) and holds its last frame; a photo piece is a still. Then **BLUR** (line 762): scale to cover 108 x 192 (BT.709), centre crop, gaussian sigma 3, scale to 1080 x 1920, `eq contrast=0.45 brightness=-0.275 saturation=0.45` (= `v * 0.45` towards black, colour down as much).
- drawn card: `comp` PNG (genre `drawCard`, else `plainCard`: League Gothic 170 px upper-case white on black, `lib/dress.mjs` line 304) over the ground. A **chat** card with a ground draws no PNG: its bubbles are layers (section 6.3). Without a ground a chat card is `chatCard`: a flat panel of `CHAT.bg` (gradient `#202127` to `#0e0f13`).
- grain on every card: `noise=alls=4:allf=t` (`look.cardGrain ?? 4`, line 828): temporal uniform noise of strength 4 (of 255) on all planes, every frame.

## 3. Text (`texts[]`): captions, hooks, end cards

| field | type | meaning |
|---|---|---|
| `role` | `hook` \| `caption` \| `end` | style = `look[role] ?? look.caption` (`captionOf`, line 1187) |
| `text` | string | the words; `[stage directions]` removed before drawing, `[bleep]` drawn as a black rounded bar (text.mjs 46, 219) |
| `t0`, `t1` | s | on screen from `t0` (frame `n0`) to `t1` (exclusive frame `n1`) |
| `line` | int | the beat it belongs to (`beats[line]`); absent on hooks/end |
| `spoken` | bool | subtitles of the clip's own words (quote beats) |
| `color` | string | a cast speaker's colour (overrides the style's) |

How they are timed (decided in JS, for reference): a line is cut into groups of 1-3 words that fit one line at the style's `maxWidth`
(`groupWords`, text.mjs 64: never across punctuation, never a lone word unless its clause has one, a single word before a comma joins the next);
each group's time is shared by letters + 1, +4 after a full stop, +2 after a comma, never under a floor (0.3 s spoken, 0.6 s silent)
(`shareTime`, text.mjs 132). Spoken subtitles (`look.subtitles: 'chunks'`, roast) run over the voice's own `t0 .. t0 + dur`; a silent caption
from beat start + `textLead` to beat end - 0.08; a hook is the whole line from the beat start to its end - 0.08 (lines 481-484).
**The grouping measures text width with the caption font: the bundled JS needs a `measureText(font, text) -> width` from Core Text.**

### 3.1 Style object (`look.caption`, `look.hook`, `look.end`; `lib/looks.mjs` 30-38)

| key | default (textCanvas, text.mjs 152) | recap caption | roast caption | hook (both) |
|---|---|---|---|---|
| `font` | Georgia | TikTok Sans | TikTok Sans | TikTok Sans |
| `size` px | 64 | 72 | 78 | 92 |
| `weight` | 400 | 700 | 700 | 700 |
| `stroke` px | 0 | 4 | 4 | 5 |
| `shadow` px (blur) | 0 | 8 | 8 | 10 |
| `y` (0..1 of H) | | 0.635 | 0.635 | 0.28 (end card 0.32) |
| `maxWidth` px | 920 | 760 | 760 | 780 |
| `color` | #ffffff | | | |
| `strokeColor` | #000000 | | | |
| `shadowColor` | rgba(0,0,0,0.6) | | | |
| `lineHeight` | 1.2 | | | |
| `maxLines` | 3 | | | |
| `upper`, `italic`, `spacing`, `plate`, `pad`, `align`, `drop`, `anchor` | off | | | |

Font file: `engine/assets/fonts/TikTokSans-Bold.ttf` (SIL OFL), registered as family "TikTok Sans", weight 700.

### 3.2 Drawing one caption (`textCanvas`, text.mjs 150-216)

1. Wrap words at `maxWidth`; if 2-3 lines, re-break to the cheapest split (widest line / maxWidth, +2 per line ending on a weak word, -1 per line ending on punctuation when every line has >= 10 chars).
2. Too many lines or too wide: redraw at `round(size * 0.82)`, at most twice; still too wide: scale the size to fit (min 16).
3. `margin = ceil(stroke + shadow*2 + 6 + pad*2 + dropExtent)`; `lh = round(size * lineHeight)`; canvas `w = ceil(widest) + 2*margin`, `h = lh * lines + 2*margin`, each rounded up to even.
4. Per line, centred (`x = w/2 + spacing/2`), baseline "middle" at `y = margin + lh*i + lh/2`, `lineJoin round`:
   shadow on (`shadowBlur = shadow`, `offsetY = round(shadow/4)`, colour shadowColor) -> stroke the text with `lineWidth = stroke*2` in strokeColor ->
   shadow off -> fill in `color`. So **only the stroke casts the shadow**; the fill sits on top, unshadowed.
5. `[bleep]` words: a black rounded rect (radius `size*0.1`) over the word's ink box padded by `stroke + 2`.

### 3.3 Where a caption goes (line 1314-1326; text.mjs 504-556)

- Card box `w x h` = the canvas. `x = round((1080 - w) / 2)`; `y = H*st.y - h/2` (centre), or `H*st.y` (anchor top), `H*st.y - h` (anchor bottom); clamped to the frame.
- Then off faces (`placeOff`): captions of one line in one shot move as one run; a run that covers a face (more than a tenth of the face from the brows down, or of the box) moves to the nearest clear y (only faces inside the run's own x extent count), y from `min(290, y)` to `max(1480, y + h)`, 24 px off every face, down before up (moving up costs double), never onto another text up at the same time.
- The sprite's frames are larger than the card (room for the pop's overshoot): the overlay goes at `(x - padX, y - padY)`. `overlays.json` gives both (`box` and `at`).

### 3.4 The pop (text.mjs 283, 361-371, 316-345)

`POP = { frames: 6, from: 0.55, over: 2.2, rise: 0.3, fade: 0.18 }`; a text with `t0 <= 0.01` has **no** pop (one frame, solid: the thumbnail).

- `back(p, s) = 1 + (s+1)(p-1)^3 + s(p-1)^2` (text.mjs 231), `s = over = 2.2` (peaks about 1.08 of the target scale).
- pose at progress `p` (0..1): scale `0.55 + 0.45 * back(p)` about the card's centre; centre y lower by `rise * (1 - back(p))` with `rise = round(size * 0.3)` px; opacity `min(1, p / 0.18)`.
- padding: `padX = even(w * (peak - 1)/2 + 2)`, `padY = even(h * (peak - 1)/2 + rise + 2)`, `peak` = max scale over 50 samples. Sprite canvas `(w + 2padX) x (h + 2padY)`.
- 6 moving frames then 1 frame at rest (7 PNGs, observed). Moving frame `k` is **motion blurred**: the average of N poses at `p = (k + (j + 0.5)/N * 0.5) / 6`, `j = 0..N-1` (shutter 0.5, so frame k samples `p` in `[k/6, (k + 0.5)/6]`), `N = 2^ceil(log2(clamp(travel/2.4, 4, 64)))` where travel = pixel distance moved plus scale change * max(w, h)/2 across the exposure; averaged in float with alpha weighting (premultiplied mean), alpha = mean coverage.
- Playback: frame `n0` shows moving frame 0, then frames 1-5, then the rest frame held to `n1 - 1`.
- Leaving: a hard cut at `n1` when the next caption starts within 0.02 s of this one's `t1` or it runs to the reel's end; otherwise an alpha fade of `look.textFade` s ending at `n1` (recap 0.03 s, roast 0.02 s: under one frame, so in practice a cut). `overlays.json` has the computed `fadeOut`.

## 4. Shot effects (`shots[].effects[]`, `finish` line 802-830, `warpOf` line 753-758)

Each `{ kind, at, hard?, zoom?, x?, y?, hold?, amount?, in? }`, `at` in seconds from the shot's `t0`. In the goldens only `punch` with `hard: true`
(the "nothing sits still" punch-in, every `look.still ?? 3.2` s on a shot longer than that, never on the last shot or a card, line 613-614).
All of the following can come from the JS for other plans and must be supported:

- **punch**: zoom `z += zoom * e(t)`, `zoom = e.zoom ?? (hard ? 0.12 : look.punch?.zoom ?? 0.25)`. Soft: `e = 1 - (1 - clip((t - at)/0.16, 0, 1))^3` (ease-out cubic over 0.16 s, `RAMP`). Hard: a step at `at` (`t >= at`). Punches add up and **stay** to the shot's end.
  Aim (`aimOf`, line 780): a punch's own `x, y` (0..1), else the centre of the biggest face (`faces`, reel px) seen from the first non-hard punch's `at` to 0.3 s after (the first punch if all are hard; a clip face counts when its clip second is within 0.3 s of that window), else the biggest face of the shot, else the middle. Pace punch-ins aim at faces too. The crop window's centre moves from the frame centre towards the aim with `pull = min(1, sum of e)`: `cx = (0.5 + (ax - 0.5) * pull) * iw`, window `iw/z x ih/z`, clamped inside the frame. Output 1080 x 1920.
- **shake**: adds `0.06 * env` to the zoom and jitters the window by `iw * 0.022 * env * sin(71 t)` in x and `ih * 0.012 * env * cos(53 t)` in y, `env = clip(1 - (t - at)/0.45, 0, 1)` for `t >= at`. t is the shot's input time in seconds.
- **flash**: `e = min(1, sum (clip(1 - (t - at)/0.3, 0, 1))^2)` for `t >= at`; brightness `+0.85 e` (additive, 0..1 scale), saturation `1 - e`.
- **freeze**: time warp. `a = clamp(at, 0.05, dur - 0.15)` (3 decimals), `hold = min(e.hold ?? look.freeze?.hold ?? 0.8, dur)`. Source time `T` plays at reel time `T` before `a`, at `T + hold` after: the frame at `a` holds for `hold` s. Unless `look.freeze.grey === false` it is fully desaturated while held (`a .. a + hold`). The clip's sound is silent while held (line 898). `hold` may be `"Infinity"` in JSON (to the shot's end).
- **slowmo**: time warp `T -> T` before `a`, `a + 2 (T - a)` after (half speed); sound at half rate (an octave down).
- **grey** (only from a grade's `effects`): saturation `1 - amount * (1 - (1 - clip((t - at)/(in/30), 0, 1))^4)` from `at` (`in` frames, default 9; `amount` default 1).

Order in the chain: warp, then zoom (punch + shake), flash, freeze grey, grey effects, grade (section 7), card grain, then transition edges.

## 5. Transitions (`shots[].edges[]`, `tl.transitions[]`; `lib/transitions.mjs`)

`tl.transitions[]` = `{ t (the cut, on a whole frame), kind, from, to, dir?, leak? }` for the report. What is drawn: each side on its own shot,
`edges[] = { kind, side: 'out'|'in', n (frames), dir?, leak?, from? }`. Nothing moves in time: `out` changes the last `n` frames of the
shot before the cut, `in` the first `n` frames of the shot after it (`edges`, transitions.mjs 160-166).

Progress per frame `k` of the side (`look`, transitions.mjs 122): out `v = (k + 1)/n` (1 on the frame before the cut), in `v = 1 - k/n` (1 on the first frame after). `P` is the same as an expression.

Mirror pad (transitions.mjs 113): the frame placed in the middle of a 2160 x 3840 canvas whose border is the frame mirrored.

| kind | out s / in s (frames at 30) | look |
|---|---|---|
| `whip` | 0.12 / 0.13 (4 / 4) | on the mirror pad, a 1080 x 1920 window offset by `sign * D * v^2` along `dir` (`D` = 540 horizontal, 960 vertical; `sign` +1 out, -1 in; `left` moves the window +x); box blur along the motion of `round((110 horizontal \| 160 vertical) * v^2)` px when >= 2 |
| `zoomin` | 0.15 / 0.15 (5 / 5) | on the mirror pad, centred zoom `z = 2 + 2 * c * v^2` (z = 2 is the frame as is): out `c = 0.5`, in `c = -0.3`; gaussian blur sigma `10 v^2` when >= 1 |
| `zoomout` | 0.15 / 0.15 | same, out `c = -0.3`, in `c = 0.4` |
| `whipzoom` | 0.12 / 0.13 | same, out `c = 0.8`, in `c = -0.3`, blur sigma `18 v^2` |
| `rgb` | 0.15 / 0.15 | channel shift: red `+s` px x, blue `-s` px x, red `+round(s/4)` px y, `s = round(54 v^2)` when >= 2 |
| `glow` | 0.2 / 0.2 | bloom: in RGB, highlights over 0.62 lifted to full (`clip((val - 158) / 0.38, 0, 255)`), gaussian sigma 30, faded in over the out side's frames / out over the in side's, screen-blended at 0.8 |
| `flash` | 0.1 / 0.25 (3 / 8) | bloom at threshold 0.45, opacity 1, plus brightness `+0.9 P^2`, saturation `1 - P^2` |
| `leak` | its own (<= 0.5 s before, <= 0.7 s after the cut) | a licensed light-leak video (`assets/leaks-local`, landscape, turned 90 degrees clockwise, scaled to 1080 x 1920) screen-blended; out side plays from `peak - n_out/30`, in side from `peak`; 3-frame fade at the outer ends; its own sound at gain 0.5 as an fx at the out side's start |

Picking (pure JS, kept): only cuts between beats, not between two shots of one item, never into the payoff, never where the hook text starts;
`share` (0.5) of those by a seeded shuffle; no kind twice in a row; at most one of glow/flash; two bright kinds never adjacent; at most 2 leaks;
4 plain frames kept per shot. Seed: the items' hashes joined with `|` (sha1 -> mulberry32).

## 6. Overlays the render draws (not all in tl.json: see `overlays.json`)

Draw order on top of the joined shots (line 1140-1181): tints (6.4) -> look.fade (last 0.6 s to black; off in recap/roast) -> dress layers
with `over` false -> speakers (`tl.faces`) -> captions (`tl.texts`) -> dress layers with `over` true.

Every sprite is a PNG sequence with `intro` moving frames, one rest frame held, `exit` frames (line 875-886): shown on `n0 ..`, the rest
frame held until `n1`, the exit frames after it. A sprite with `cycle` loops its frames.

### 6.1 Speakers (`tl.faces[]`, cast genres; none in the goldens)
`{ who, file (PNG), side (0 left, 1 right), t0, t1 }`. Picture 440 px tall (`look.face.height`), slides in from its own edge with
`SLIDE = { frames 7, over 1.4, from 0.8, pop 2.4, exit 3 }` (text.mjs 284, 377-390), rest 40 px (left) or 150 px (right) from the edge,
placed at `x = side ? W - sw : 0`, `y = max(0, H - (look.face.feet ?? 300) - sh)`.

### 6.2 Dress layers (genre `dress()`; recap and roast have none)
`{ t0, t1, x, y (top left, whole px), image | frames, enter, exit, from, dist, scale, loop, over, blur, sound, soundAt, group, name, said }`.
`image`/`frames` are canvases: **not serialisable**, listed as `layer.image: CanvasElement` in `nonserial`; their frames are in the render
folder (`overlays.json` `sprite.pattern`). Entrances (text.mjs 404-434), frames in / out / contact frame:
`fade` 5/4/0 (opacity), `pop` 6/4/2 (y +12 px, scale 0.8 -> 1.03 -> 1, solid by frame 2), `slam` 7/5/2 (scale 1.4 -> 1 in 4 frames HIT, then a 1.5 % settle),
`slide` by distance (`inFrames(px) = clamp(round(5 + 2.2 ln(1 + px/100)), 4, 12)`, out 70 %), `rise` 7/5/3 (16 px up + fade), `drift` 12/8/4,
`wipe` 8/6/3 (reveal mask), `band` 8/6/3 (scaleY from 0, HIT), `zoom` 9/5/3 (scale 0.92 -> 1), `track` 14/6/6 (letter spacing +24 -> 0), `type` (30 chars/s).
Curves: `OUT = cubic-bezier(0.25, 1, 0.5, 1)`, `HIT = (0.16, 1, 0.3, 1)`, `IN = (0.4, 0, 1, 1)` for every exit, `MOVE = (0.4, 0, 0.2, 1)` (text.mjs 251-254).
Exit when none is set: a 4-frame fade, except at a picture cut or the reel's end (gone with the cut) or for a full-frame layer (`exitOf`, text.mjs 452).
All moving frames motion-blurred as in 3.4.

### 6.3 Chat bubbles (a `card.kind: 'chat'` shot; `lib/dress.mjs` 176-238; observed in recap-dec1 and roast-dec1)
Built in the render from `card.lines` (`chatThread`): a "a friend" label (TikTok Sans 700, `round(size*0.6)` px, `rgba(255,255,255,0.55)`,
`fade` entrance) and one bubble per line (`#3a3b41` rounded rect radius `min(size*0.8, h/2)`, white TikTok Sans 700 64 px, padding
`0.62 size` x `0.42 size`, line height `1.22 size`, wrapped at 640 px, `rise` entrance), stacked 18 px apart (the first bubble `label.h - 6` below the label's top), left-aligned; the block's x = `round((1080 - widest)/2)` (label at x - 4),
its top y = `max(290, round(min((290 + 1250 - height)/2, 1080 - height)))`. Taller than 790 px: the type shrinks by 0.9 down to 40 px, then the earliest lines go.
Bubble `k` lands at `t0` for k = 0, then each `0.25 + chars(previous)/15` s after the one before. Each bubble fires a message sound
(`fx` `message-received` / `message-sent`, at its contact frame) placed in JS (`chatPings`, `lib/sounds.mjs` 114).

### 6.4 Tints (`tintFilters`, line 837-853; from a genre's `dress()`)
`{ tint: flash|dim|grey|vignette, t0, t1, amount, in, out (frames), color }`, on the whole picture under every layer:
`flash`: 3 frames (from `round(t0*30)`) of a filled `color` at opacity `0.45k`, `0.2k`, `0.08k`, `k = min(0.45, amount)/0.45`;
`dim`: `v * (1 - e)` with saturation `1 - e`; `grey`: saturation `1 - e`; `vignette`: lens angle `e * PI/2`; where
`e = amount * (1 - (1 - clip((t - t0)/(in/30), 0, 1))^4) * (1 - clip((t - (t1 - out/30))/(out/30), 0, 1)^1.7)`, off outside `t0..t1`.
At most 3 flashes a reel, 1 s apart, amount <= 0.45 (`capFlashes`, dress.mjs 293).

## 7. Grade (`shots[].grade`, set in the render: line 765, 1264-1267)

`look.gradeOf(shot, tl)` when the genre has one (a JS function: reality, timecards, truecrime), else `look.grade` on every non-card shot,
else none. **Recap and roast have no grade** (`grade: null` on every shot in the goldens). Fields (line 819-827):
`saturation`, `contrast`, `brightness`, `gamma` (ffmpeg `eq`: contrast about 0.5, brightness additive, gamma power),
`vignette` (`true` = angle PI/4, or an angle expression such as `'PI/5'`), `bars` (px of black at top and bottom),
`filter` (a raw ffmpeg filter string, e.g. nature's `colorbalance=rh=0.04:bh=-0.04:rs=0.02:bs=-0.02,noise=alls=6:allf=t`), `blur` (the card-ground
BLUR, 2.4), `effects` (extra shot effects appended, e.g. a freeze under an end screen). A Swift port needs Core Image equivalents for
`eq`, `colorbalance` (shadows/midtones/highlights shift in RGB), `vignette`, `noise`.

## 8. Sound

### 8.1 `vos[]` (narrator)
`{ file (trimmed wav, absolute path), rate (Hz of the file), age (1 = as recorded; < 1 lowers and slows), t0 (s), dur (s, after age), b, text, who }`.
`file` is the line already trimmed of leading/trailing silence (`silenceremove` at -42 dB, `lib/voice.mjs` 167-177); the untrimmed Fish mp3 is in
`engine/cache/tts/`. Mix: resample from `rate * age` (pitch and speed), high-pass 70 Hz, gain `look.voVol * lift`, where
`lift = 10^(clamp(-22 - mean_dB, -12, 16)/20)` and `mean_dB` = ffmpeg `volumedetect` mean volume of the file (line 904-912). `mix.json` has each `lift`.

### 8.2 `fx[]`
`{ name, file, t (s), vol (gain, final after levelFx), duckAt? (s after t), dur? (s), when?, pin? }`. Gain = `vol * look.fxVol (1)`.
`vol` already includes the measured levelling (line 919-927): `vol_trim * 10^(min(target - maxMomentaryLUFS, -1 - truePeak)/20)` with
`target = 3 + (-22 + 20 log10(voVol))` voiced, `3 + (-16 + 20 log10(bedVol))` music-led; a `bleep` keeps its own level. With `dur`: cut to
`dur` with a 15 ms fade out. With `duckAt`: gain `1 - 0.6 * clip((t' - duckAt)/0.25, 0, 1)` (`t'` from the effect's start). Every effect fades
out over the reel's last 1.2 s. An effect a dress layer fires (`layers[].sound`) is ducked by the narrator's sidechain with the bed.

### 8.3 Clip sound (`clipSound`, line 896-900), for each video shot with `hasAudio` and gain > 0
the shot's own seconds (from `start`, `dur` long) -> warp (freeze: silent while held; slowmo: half rate) -> fade in 0.06 s, fade out 0.08 s
(the last shot: 1.2 s) -> gain `vol ?? look.clipVol` (or the `loudAt` ramp) -> at `t0`.

### 8.4 Bed (`soundOf`, line 946-966)
Stem stack (all goldens; `assets/music-local/<stack>/<role>.wav`, licensed, gitignored): each stem looped, cut to `total`, silent before its entry
(`arrange.entries[role]`, 20 ms fade in at the entry), summed, times `bed.gain` (brings the stack to -16 LUFS integrated, measured once by `stemBed`).
A plain track instead: from `bed.start`, loudness-normalised to -16 LUFS (`loudnorm I=-16:TP=-2:LRA=11`). Then: fade in `look.bedFade ?? 0.4` s
(recap 0.005), fade out over the last 1.2 s, gain `look.bedVol` (recap 0.95, roast 0.13), then:
- `music[]` windows `{t0, t1, gain, fade?}`: inside a window the bed's gain is `gain`, or with `fade` it glides from 1 to `gain` over `fade` s from `t0`
  (`gain + (1-gain)*clip(1 - (t-t0)/fade, 0, 1)`). Nested so a **later window wins** where two overlap. Outside all windows 1.
  Observed: recap: `{0 .. hook end, 0.3}` (ducked under a silent hook clip's sound) and `{payoff .. total, 0, fade 1}`; roast: `{payoff .. total, 0, fade 1}` when the payoff clip has music.
- `talk[]` windows `{t0, t1, gain}`: multiplied together, each `1 - (1 - gain) * env`, `env` ramping 0 -> 1 over 0.15 s before `t0` and 1 -> 0 over 0.15 s after `t1`.
- with any narrator line: the bed (and layer-fired fx) through a sidechain compressor keyed on the narrator: threshold 0.06 (linear), ratio 2, attack 20 ms, release 800 ms.

### 8.5 Riser (`tl.riser`, none in goldens)
`{ t1 (peak), dur, skip, file, vol }`: from `skip` s into the file, at `t1 - dur`, fade in 0.25 s (0.02 if not skipped), gain `vol * fxVol`.

### 8.6 Master (line 985, 1019-1033)
All summed (no normalisation) -> limiter 0.84 (-1.5 dBFS) -> fade out over the last 0.4 s -> cut to `total`. Then measured and given one gain to
**-14 LUFS integrated** (clamped +-12 dB), limiter 0.84, AAC 160 kb/s; re-measured; if off by > 0.2 LU or true peak > -1 dBTP, encoded again with the
gain corrected and the ceiling lowered by the excess + 0.2 dB (at most 3 encodes). Observed on the goldens: I -14.0 to -14.2 LUFS, TP -1.3 to -1.5 dBTP.

## 9. Output file
H.264 (VideoToolbox, 8 Mb/s on the Mac), yuv420p, BT.709 primaries/transfer/matrix, limited range, 30 fps CFR, 1080 x 1920, AAC 160 kb/s 48 kHz
stereo, `+faststart`. No fade in (frame 0 is the thumbnail).

## 10. What the stages add (`stages.json`, in order)

| stage | adds / changes |
|---|---|
| `timeline` | everything in section 1 except `pieces`, `transitions`, `layers`, `placed`; shots without cut fields |
| `mix` | a genre's `style.mix(tl)` (none for recap/roast: identical) |
| `cut` | `pieces`; shots: `w h len hasAudio bytes faces` and `direct` or `piece` |
| `censor` | `fx` (+ bleeps); a censored shot's piece is mosaicked on disk (not visible in the JSON) |
| `dress` | `layers` (genre dressing; none for recap/roast) and their sounds in `fx` |
| `chatPings` | `fx` (message sounds) |
| `transitions` | `transitions`; shots: `edges`; leak sounds in `fx` |
| `levelFx` | `fx[].vol`, `riser.vol` levelled. **This is tl.json.** |
| `render` | shots: `grade`, `comp`, `under`; `layers` (moved off faces); `placed` |

## 11. Not in tl.json (comes from elsewhere)

- `look` (style object: caption styles, `clipVol`, `bedVol`, `voVol`, `zoom`, `textFade`, `fade`, `freeze`, `punch`, `still`, `cardUnder`, `cardGrain`, `fxVol`, `chat`, `face`, `grade`): `inputs.json` `look`. Functions in it (`gradeOf`) and in the style (`dress`, `drawCard`, `mix`, `fits`) are genre JavaScript; `inputs.json` lists them (`look_functions`, `style_functions`: both empty for recap and roast).
- The bed: `inputs.json` `bed` (stems, bpm, gain) and `arrange` (entries).
- Fonts: `engine/assets/fonts/*.ttf` (TikTok Sans Bold for every caption here; League Gothic for `plainCard`).
- Files: stems (`assets/music-local`), effects (`assets/sfx-local`), leaks (`assets/leaks-local`), trimmed voice lines (`work/<name>-<genre>/vo/`), source media (`src`).
- Drawing code: captions (`lib/text.mjs` textCanvas, captionSprite), chat bubbles (`lib/dress.mjs` chatThread), cards, speaker and layer sprites. The PNG frames the engine drew are kept and listed in `overlays.json` for pixel comparison.
- The measured numbers the mix used: voice `lift`s, master loudness: `mix.json`.

## 12. The golden files (`engine/work/golden/<name>/`)

`source.plan.json` (the saved plan rendered), `plan.json` (as saved by this make), `inputs.json`, `stages.json`, `tl.json`
(`{stage, nonserial, tl}`), `overlays.json` (`{order, overlays: [{kind: caption|layer|speaker, ..., at {x,y}, sprite {pattern, frames, intro, exit, padX, padY}}], tints}`),
`mix.json` (`{total, sources: [clip|voice|bed|riser|fx], limiter, master, measured {I, TP}, ffmpeg {inputs, graph}}`), `nonserial.json`,
`report.json`, `timeline.json` (Studio format), `reel.mp4` (the reference), `make.log`, `ff.log` (every ffmpeg run with its arguments).
`docs/tl-example.json` is roast-dec1's `tl.json` with every text turned into x's of the same length and every path a placeholder.
