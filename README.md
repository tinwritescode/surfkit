# SurfKit

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-10B981?style=flat-square)](manifest.json)
[![React 19 + Headless UI](https://img.shields.io/badge/React_19-Headless_UI-6366F1?style=flat-square)](package.json)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-38BDF8?style=flat-square)](vite.config.ts)
[![Zero Telemetry](https://img.shields.io/badge/Telemetry-Zero-10B981?style=flat-square)](#privacy--security)

**SurfKit** is an open-source, all-in-one **Brave / Chrome Manifest V3** web browsing toolkit built with **React 19, TypeScript, Headless UI, Tailwind CSS v4, Zod**, and offline-bundled **Plus Jakarta Sans + Space Mono** typography in a scalable **Arc Dock** left-rail layout. No paywalls, no companion app, no tracking, and zero external runtime services.

Created by **Tin Nguyen** · Product page: [tinwritescode.xyz/surfkit](https://tinwritescode.xyz/surfkit)

![SurfKit Arc Dock showcasing Media Grabber, Video Studio, and Page Stepper](docs/surfkit-hero.png)

## Screenshots

| Media Grabber | Video Studio (Speed + 300% Boost + PiP) | Page Stepper | Smooth Auto-Scroll |
| :---: | :---: | :---: | :---: |
| ![Media Grabber](docs/surfkit-media.png) | ![Video Studio](docs/surfkit-video.png) | ![Page Stepper](docs/surfkit-pager.png) | ![Smooth Auto-Scroll](docs/surfkit-scroll.png) |

---

## Included Tools

| Tool | What it does |
| --- | --- |
| **Media Grabber** | Auto-detects **HLS (`.m3u8`)**, **DASH (`.mpd`)**, and progressive **MP4 / WebM / MKV / MP3 / M4A** streams. Includes in-browser MPEG-TS → MP4 transmuxing, dual-track fMP4 video+audio muxing, AES-128 decryption, multi-CDN header preservation, and one-click `ffmpeg` / `yt-dlp` command copy. |
| **Page Stepper** | Detects paginated URLs (`?page=2`, `?p=2`, `/page/2`, page-1 DOM links, and `rel="next"/"prev"`), rendering a draggable Shadow DOM `‹ 2 ›` pill with direct page-number jump and keyboard navigation. |
| **Video Speed, PiP & 300% Booster** | Hover-reveal Shadow DOM controller on any HTML5 `<video>` (including embedded iframes) with `0.25×`–`16×` speed control, per-site speed memory, Picture-in-Picture (overrides `disablePictureInPicture`), and a **100%–300% Web Audio Volume Booster** with a soft-clipping limiter. |
| **Smooth Auto-Scroll** | Silky `requestAnimationFrame` delta-time auto-scroller (`10–600 px/s`) with sub-pixel precision, automatic pause on manual wheel/touch, and infinite-scroll-friendly bottom auto-stop. |

---

## Feature Highlights

### 1. Media Grabber
- **HLS (`.m3u8`):** Master & media playlists, quality selector with estimated file size (`~MB`), separate `#EXT-X-MEDIA` audio track merging, Web Crypto **AES-128** decryption, `EXT-X-MAP` / `BYTERANGE`, and subtitle playlist filtering.
- **DASH (`.mpd`):** Zero-DOM XML parser supporting `SegmentTemplate` (`$Number$`, `$Time$`, `SegmentTimeline`), `SegmentList`, `BaseURL`, and DRM detection.
- **Playable everywhere on macOS & desktop:** Per-segment MPEG-TS flushing via `mux.js` plus ISO-BMFF fMP4 normalization (`mvhd`/`tkhd`/`mdhd` durations, monotonic `mfhd.sequence_number`, `default-base-is-moof`, `iso5`/`iso6`/`mp41` brands) verified against macOS `AVFoundation` / QuickTime.
- **Multi-CDN anti-403 headers:** Captures `Referer`, `Origin`, `User-Agent`, and `Authorization` from `webRequest` and attaches them solely to SurfKit's offscreen downloads (`tabIds: [-1]`) via temporary `declarativeNetRequest` session rules, cleaning up immediately when done.
- **DOM & site extractors:** Scans `<video>` / `<audio>` (including LinkedIn `data-sources`), plus `MAIN`-world extractors for Vimeo, YouTube, Bilibili, and fetch/XHR manifest sniffing.
- **Popup + Side Panel UI:** Live active tab bar, inline filename rename, smart filename templates (`{title}_{quality}`), live segment/MB progress bars, cancel button, history with **Show in Finder**, and MV3 `chrome.storage.session` persistence across service worker restarts.

### 2. Page Stepper
- Works out of the box on `?page=N`, `?p=N`, `?pg=N`, `?paged=N`, `?pageNum=N`, `?page_no=N`, `/page/N`, `/p/N`, and `rel="next"/"prev"` while preserving all other query params and `#hash`.
- Automatically detects **Page 1** on listing pages (e.g. `/en/hot`) when a same-path `?page=2` link exists on the page.
- Draggable Shadow DOM `‹ 2 ›` pill (saves position) + click page number to jump directly + Quick Pager Strip inside the SurfKit popup/side panel + per-domain hide toggle.

### 3. Video Speed Controller, Picture-in-Picture & 300% Audio Booster
- Compact hover pill (`−`, `1.0×`, `+`, `Vol`, `PiP`) isolated in Shadow DOM, working across top-level pages and nested player iframes.
- **Web Audio 300% Booster:** Lazily attaches `GainNode` → `DynamicsCompressorNode` (soft limiter) only when boosted above `100%`, leaving native `100%` playback completely untouched.
- **Popup / Side Panel Video Strip:** Quick speed presets (`0.5×`, `1×`, `1.25×`, `1.5×`, `2×`, `3×`), `100%–300%` volume boost slider + presets, and one-click `PiP`.

### 4. Smooth Auto-Scroll
- Sub-pixel accumulator keeps slow reading speeds (`10–40 px/s`) smooth on both 60Hz and 120Hz displays.
- Floating bottom-left pill appears only while active (`−`, `px/s`, `+`, `Pause/Resume`, `×`), paired with a Scroll Strip (`Slow`, `Read`, `Medium`, `Fast`, `Turbo` + slider) in the Popup / Side Panel.

---

## Keyboard Shortcuts

All on-page shortcuts automatically ignore `<input>`, `<textarea>`, `<select>`, and `contentEditable` fields.

| Shortcut | Action |
| --- | --- |
| `Command + Shift + Up` (`Alt + Up`) | Open SurfKit Popup |
| `Command + Shift + Down` (`Alt + Down`) | Open SurfKit Side Panel |
| `Alt + ←` / `Alt + →` | Page Stepper: Previous / Next page |
| `S` / `D` | Video Speed: Slower (`-0.25×`) / Faster (`+0.25×`) |
| `R` | Video Speed: Reset to `1.0×` / Restore last speed |
| `Z` / `X` | Video Seek: Rewind `-5s` / Forward `+5s` |
| `V` | Audio Booster: Cycle `100% → 150% → 200% → 300%` |
| `P` or `Alt + P` | Toggle Picture-in-Picture |
| `Alt + Shift + S` | Toggle Smooth Auto-Scroll |
| `Alt + ↑` / `Alt + ↓` | Adjust Auto-Scroll speed (while active) |
| `Esc` | Stop Auto-Scroll |

---

## Quick Start (Brave / Chrome)

```bash
pnpm install
pnpm check   # typecheck + unit tests + production build -> dist/
```

1. Open `brave://extensions` (or `chrome://extensions`).
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the `dist/` directory.
4. Pin **SurfKit** to your toolbar and browse normally.

---

## Project Architecture

```text
src/
├── shared/
│   ├── types.ts              # Discriminated unions for media, pager, video, scroll & messages
│   ├── settings-storage.ts   # Unified chrome.storage.local persistence & migration
│   ├── pagination.ts         # Query, path, page-1 DOM link & rel="next"/"prev" parser
│   ├── video-speed.ts        # Speed clamping/formatting & 100-300% volume boost math
│   ├── auto-scroll.ts        # Sub-pixel delta-time scroll math & presets
│   ├── filename.ts           # Smart filename sanitizer & template formatter
│   ├── headers.ts            # Replayable CDN header filtering & domain extraction
│   └── commands.ts           # Shell-quoted ffmpeg & yt-dlp command builders
├── parsers/
│   ├── hls.ts                # RFC 8216 M3U8 master & media playlist parser
│   ├── dash.ts               # Zero-DOM DASH MPD XML parser
│   └── media-classifier.ts   # Network response media classifier & segment filter
├── muxer/
│   ├── ts-to-mp4.ts          # Per-segment mux.js MPEG-TS -> MP4 transmuxer
│   └── fmp4-merge.ts         # Pure ISO-BMFF dual-track merger & QuickTime normalizer
├── service/
│   ├── background.ts         # MV3 service worker: detection, routing, badges & commands
│   ├── tab-store.ts          # Per-tab media store with session persistence
│   ├── header-cache.ts       # Bounded TTL webRequest header cache
│   └── dnr-headers.ts        # Scoped declarativeNetRequest session rule manager
├── offscreen/
│   ├── offscreen.ts          # Concurrent HLS/DASH/direct download & muxing worker
│   ├── fetcher.ts            # Retryable concurrent pool with AbortController & byte ranges
│   └── aes128.ts             # Web Crypto AES-128-CBC HLS segment decryptor
├── content/
│   ├── detector-main.ts      # MAIN-world site extractors & manifest sniffer
│   ├── detector-isolated.ts  # ISOLATED-world DOM <video>/LinkedIn & metadata scanner
│   ├── pager.ts              # Shadow DOM floating < > Page Stepper
│   ├── video-controller.ts   # Shadow DOM Video Speed, PiP & 300% Web Audio Booster
│   └── auto-scroll.ts        # requestAnimationFrame Smooth Auto-Scroll engine
└── ui/
    ├── popup.html            # Toolbar popup entry (Vite)
    ├── sidepanel.html        # Side Panel entry (Vite)
    ├── styles.css            # Tailwind CSS v4 + offline Plus Jakarta Sans & Space Mono
    ├── schemas.ts            # Zod boundary validation for service-worker state
    ├── hooks/useSurfKit.ts   # Chrome runtime state & action bridge hook
    ├── App.tsx               # Arc Dock left icon rail (@headlessui/react TabGroup)
    └── components/           # Headless Media, Video Studio, Pager, Scroll, Downloads & Settings views
```

---

## Development Scripts

| Command | Description |
| --- | --- |
| `pnpm build` | Bundle extension & generate icons into `dist/` |
| `pnpm watch` | Rebuild automatically on file changes |
| `pnpm typecheck` | Run strict TypeScript typechecking (`tsc --noEmit`) |
| `pnpm test` | Run Vitest unit test suite |
| `pnpm check` | Run `typecheck`, `test`, and `build` |

---

## Privacy & Security

- **100% local execution:** SurfKit makes zero analytics, telemetry, licensing, or third-party API calls.
- **Scoped header rules:** Temporary `declarativeNetRequest` rules only match SurfKit's own offscreen fetches (`tabIds: [-1]`) and are removed as soon as each download finishes or fails.
- **Automatic cleanup:** Blob URLs are revoked immediately after `chrome.downloads` finishes, and the offscreen document closes automatically after 30 seconds of idle time.
