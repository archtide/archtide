# Demo GIF script (15 s)

The GIF at the top of `README.md` (`docs/assets/demo.gif`). One story, no narration: a PR adds a forbidden `ui → db` import, the bot comments, the check fails, the developer fixes it, the check goes green.

**Viewer takeaway:** "It comments on my PR and blocks bad imports, and I didn't configure anything except one rule."

## Storyboard

Captions are overlaid at the bottom of the frame, white text on a dark bar, ≤ 6 words each. Every caption stays on screen for at least 2 s so it can be read on a loop.

| Time | On screen | Caption |
|---|---|---|
| 0.0–2.0 s | Code diff in the PR's "Files changed" tab. `src/ui/InvoiceTable.tsx` with one highlighted added line: `import { db } from '../db/client'`. | "One innocent-looking import…" |
| 2.0–4.0 s | Switch to the "Conversation" tab. The Archtide bot comment appears. Hold on the verdict line `❌ 1 rule violation`. | "Bot comments on the PR" |
| 4.0–7.0 s | Slow scroll (or zoom) to "Rule violations": `ui -> db`: `ui` → `db` (1 import), with the file pair `src/ui/InvoiceTable.tsx` → `src/db/client.ts`. | "Rule broken: ui → db" |
| 7.0–9.5 s | Expand "Architecture diagram". The module graph renders; the new `ui → db` edge is green and thicker than the rest. | "See the dependency it adds" |
| 9.5–11.5 s | Scroll to the checks box at the bottom: "Archtide — failing", merge button disabled. | "Merge blocked until fixed" |
| 11.5–13.5 s | Cut: the import is replaced with a call to `domain`. The same comment updates in place to `✅ No architecture changes`. | "Fix it, comment updates" |
| 13.5–15.0 s | Checks box green. Hold on the product name and `uses: archtide/archtide@v0`. | "Zero config. One YAML file." |

Notes:
- The comment content must match what the Action actually renders (see the "Example PR comment" section in `README.md`). Do not show numbers, users or repos that are not in the recording.
- The last frame is the one people see when the GIF is paused or loading: make it readable on its own.
- No cursor wobble: move the cursor only to click "Architecture diagram"; hide it otherwise.

## How to record

Pick one source:

1. **Real PR on a sandbox repo (preferred once `v0.1.0` works).** Most honest: a public sandbox repo with `src/ui`, `src/domain`, `src/db`, a `archtide.yml` with `forbid: ui -> db`, and the Quick start workflow. Push the bad import, wait for the comment, record. Then push the fix and record the update. Cut the waiting time in editing.
   - Use a clean browser profile, light theme, zoom 110–125 %, window 1280 px wide, extensions hidden.
2. **Landing page demo (available now).** `apps/landing/index.html` has a GitHub PR mock in `#demo-frame` that loops in 14 s. Serve it locally (`npx serve apps/landing`), crop the recording to `#demo-frame`, and stretch the final hold to reach 15 s. Its comment layout is a stylised mock, so replace it with a real recording before launch.

Tools:
- **macOS:** Kap (records straight to GIF/MP4) or the built-in screen recorder (`Shift+Cmd+5`) plus ffmpeg.
- **Windows:** ShareX (region capture to MP4 or GIF) or ScreenToGif (frame editor, good for adding captions and trimming).
- **Linux:** Peek, or OBS plus ffmpeg.
- **Scripted (repeatable):** Playwright `page.video` or `locator('#demo-frame').screenshot()` per frame, then ffmpeg.

Record to MP4 first, edit (trim, captions), then convert to GIF once.

## Export settings

- **Size:** ≤ 2 MB (GitHub shows larger GIFs, but they load slowly and hurt the first impression).
- **Width:** 800 px; height follows the crop (aim for about 800×500).
- **Frame rate:** 12–15 fps. Text-heavy UI does not need more.
- **Colours:** generate a palette from the clip; 64–128 colours is usually enough for GitHub's UI.
- **Loop:** infinite.
- **Captions:** ≥ 22 px at 800 px width, system sans-serif.

ffmpeg recipe (palette-based, good quality and small):

```sh
ffmpeg -i demo.mp4 -vf "fps=12,scale=800:-1:flags=lanczos,palettegen=max_colors=128:stats_mode=diff" -y palette.png
ffmpeg -i demo.mp4 -i palette.png -lavfi "fps=12,scale=800:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" -loop 0 -y docs/assets/demo.gif
```

If it is still over 2 MB: drop to 10 fps, lower `max_colors` to 64, or shorten the holds. Optional: `gifsicle -O3 --lossy=40 docs/assets/demo.gif -o docs/assets/demo.gif`.

Also export an MP4 (same cut, H.264, 1280 px) for LinkedIn, X and the landing page, where video plays better than GIF.

## Checklist before committing

- [ ] 15 s ± 0.5 s, loops cleanly.
- [ ] ≤ 2 MB, 800 px wide.
- [ ] Every caption ≤ 6 words and readable at 100 % zoom.
- [ ] Comment text matches the current renderer output.
- [ ] Saved as `docs/assets/demo.gif` (the path the README uses).
