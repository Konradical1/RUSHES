# how RUSHES looks

Set 2026-12-09 from Konrad's three mockups (onboarding "Pick a Style", Home, Leaderboard). Every screen follows this.
The values live in `src/theme.ts`; the shared pieces in `src/components/ui.tsx` and `src/components/chrome.tsx`.
If a screen needs a value that is not there, add it to the theme first: never a one-off number, colour or font in a screen.

## the rules

1. **Two colours.** Ink and orange, and their greys (`bg`, `surface`, `fill`, `line`, `textMuted`). Orange is for the
   main button, what is selected, and the dot. No other hue in the app's chrome: no per-style colours, no yellow, no
   velvet, no gradients behind content. `red` is for errors and deleting only. Photos and reels bring their own colour.
2. **Three faces, each with one job.**
   - Nunito Black (`fonts.display`): the brand only. The wordmark, the dot's big words, countdown and score digits.
   - Plus Jakarta Sans (`type.hero`, `heading`, `title`, `button`, `label`): every title, card name, button and caps label.
   - SF Pro (`type.body`, `subhead`, `caption`): everything you read.
   Sizes come from `type` only. Titles are written in Title Case ("Pick a Style"), sentences in sentence case.
3. **The header.** Every tab starts with `<Header>`: RUSHES in orange, the dot and wink beside it, your picture on
   the right, one caps line under it. Every onboarding page starts with `<TopBar>`: back, the step's name over the
   progress bar, the logo.
4. **The dot means something or it is not there.** It is the logo, and "now". No dot in front of labels or inside pills.
5. **One count per screen.** A page says where you are once (the top bar, or pager dots, or "2 of 6"), never twice.
   A button is not followed by a line that says what the button says.
6. **Cards are for things you tap as one unit** (a shot, a photo, a style). Lists are plain rows with a hairline
   (`colors.line`) between them. No card inside a card.
7. **One of each.** Corner: `radius.card` 24 for cards and sheets, `radius.tile` 12 for thumbnails and fields,
   `radius.pill` for buttons and chips. Shadow: `shadow`, only under a card that floats, only in light mode.
   Control heights: `control.main` 56, `control.pill` 48, `control.chip` 36. Spacing: `space` only.
   The space round a group is bigger than the space inside it.
8. **Buttons.** One orange `Button` per screen. The second action is `variant="grey"` (a grey pill); the third is
   `variant="quiet"` (orange words). A selected chip is orange with ink words; an unselected one is `fill` with ink words.
9. **Glass floats, content does not.** Liquid Glass is for what sits over content: the system tab bar, controls over
   video (`Glass`, `GlassButton`), a pinned row or pill over a scrolling list. Never a content card.
10. **No stock decoration.** No ribbon medals, crowns, sparkles, emoji as icons. Rank is a number. Icons are SF
    Symbols, one weight per screen.
    Badges by a name (`components/badges.tsx`: dev, beta, first invite, crew of 3) are the one drawn mark: flat, ink
    and orange only, the size of the name's letters, never more than three in a row.
11. **Motion.** `motion.snap`, `motion.object`, `motion.ease` only; nothing a tap starts runs longer than 300 ms.
12. **Light and dark both.** Use `useTheme()` colours; check both before calling a screen done. Over video and
    photos use `videoChrome` / `<OnVideo>`.
