# SurfKit

All-in-one, open-source, zero-telemetry **Brave / Chrome Manifest V3** web browsing toolkit — combining **Media Grabber**, **Page Stepper**, and **Video Speed & Picture-in-Picture** in a single lightweight extension.

## Tools Included

### 1. Media Grabber
- **Automatic stream & media detection:**
  - **HLS (`.m3u8`)**: master & media playlists, quality picker, separate `#EXT-X-MEDIA` audio tracks, AES-128 decryption via Web Crypto, byte ranges, subtitle filtering.
  - **DASH (`.mpd`)**: `SegmentTemplate` (`$Number$` / `$Time$` / `SegmentTimeline`), `SegmentList`, `BaseURL`, DRM detection.
  - **Progressive files**: `MP4`, `WebM`, `MKV`, `MOV`, `MP3`, `M4A`, `OGG`, `FLAC`, `WAV` with smart size & segment filtering.
  - **DOM & site extractors**: `<video>`/`<audio>` scanner (including LinkedIn `data-sources`), plus `MAIN`-world extractors for Vimeo, YouTube, Bilibili, and fetch/XHR manifest sniffing.
- **In-browser transmuxing (no companion app):**
  - **MPEG-TS → MP4** via `mux.js` with per-segment flushing + QuickTime/macOS `AVFoundation`-verified fMP4 normalization (`mvhd`/`tkhd`/`mdhd` duration, monotonic `mfhd.sequence_number`, `default-base-is-moof`, `iso5`/`iso6` brands).
  - **Dual-track fMP4 merger** (`src/muxer/fmp4-merge.ts`) merges separate video + audio tracks from HLS/DASH into a single playable `.mp4`.
- **Multi-CDN header preservation:** Captures `Referer`, `Origin`, `User-Agent`, and `Authorization` via `webRequest` and injects them only for SurfKit's offscreen downloads via temporary `declarativeNetRequest` session rules.
- **Popup + Side Panel UI:** Live tab bar, inline rename, estimated stream sizes, segment/MB progress bars, history with **Show in Finder**, smart filename templates (`{title}_{quality}`), and one-click **Copy URL / `ffmpeg` / `yt-dlp`** commands.

### 2. Page Stepper
- **Automatic pagination detection:**
  - Query parameters: `?page=2`, `?p=2`, `?pg=2`, `?paged=2`, `?pageNum=2`, `?page_no=2` (preserves all other query parameters & hashes).
  - Page-1 detection: on `/en/hot` (before `?page=2` appears in the URL), detects same-path `?page=2` links in the DOM so `›` jumps straight to page 2.
  - Path segments (`/page/2`, `/pages/2`, `/p/2`) and `rel="next"` / `rel="prev"` fallback.
- **Floating Shadow DOM `‹ 2 ›` pill:** Draggable anywhere on-page (position persisted), click the page number to type & jump directly to any page.
- **Quick Pager Strip & Shortcuts:** Built into the SurfKit popup/side panel, plus `Alt + ←` / `Alt + →` (and optional plain `←` / `→`), configurable step size, and per-domain hide toggle.

### 3. Video Speed Controller & Picture-in-Picture
- **Hover-reveal Shadow DOM pill** on any HTML5 `<video>` (including inside embedded player iframes): `−`, clickable `1.0×` reset/restore badge, `+`, and `PiP` button (automatically clears `disablePictureInPicture`).
- **Keyboard shortcuts:** `S` slower, `D` faster, `R` reset/restore `1.0×`, `Z`/`X` seek `±5s`, `P` / `Alt+P` toggle Picture-in-Picture (ignored while typing in inputs).
- **Per-site speed memory & Popup/Side Panel Video Strip:** Quick speed presets (`0.5×`–`3×`), `−`/`+`, and one-click `PiP` directly from the SurfKit popup or side panel.

## Build & Load into Brave

```bash
pnpm install
pnpm check   # typecheck + unit tests + production build -> dist/
```

1. Open `brave://extensions` in Brave.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the built `dist/` folder.

## Scripts

| Command | Description |
| --- | --- |
| `pnpm build` | Build extension into `dist/` |
| `pnpm watch` | Rebuild automatically on file changes |
| `pnpm typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `pnpm test` | Run Vitest unit suite |
| `pnpm check` | Run `typecheck`, `test`, and `build` |
