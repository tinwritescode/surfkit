# VidGrab

Your own open-source, zero-telemetry, zero-paywall **Brave / Chrome Manifest V3** video & stream downloader extension — inspired by Video Download Helper's core architecture, built cleanly in TypeScript.

## Features

- **Automatic stream & media detection:**
  - **HLS (`.m3u8`)** master & media playlists (quality selector, separate `#EXT-X-MEDIA` audio tracks, AES-128 decryption via Web Crypto, byte ranges, subtitle playlist filtering)
  - **DASH (`.mpd`)** manifests (`SegmentTemplate` with `$Number$`/`$Time$`/`SegmentTimeline`, `SegmentList`, `BaseURL`, DRM detection)
  - **Progressive files** (`MP4`, `WebM`, `MKV`, `MOV`, `MP3`, `M4A`, `OGG`, `FLAC`, `WAV`) with smart size & segment filtering
  - **DOM & site extractors** (`<video>`/`<audio>` scanner + `MAIN`-world extractors for Vimeo, YouTube, Bilibili, and fetch/XHR manifest sniffing)
- **Built-in in-browser transmuxing (no companion app required):**
  - **MPEG-TS → MP4** via `mux.js` (with automatic `.ts` fallback if codecs aren't H.264/AAC)
  - **Dual-track fMP4 merger** (`src/muxer/fmp4-merge.ts`) merges separate video + audio tracks from HLS/DASH into a single playable `.mp4`
- **CDN header preservation:** Captures `Referer`, `Origin`, `User-Agent`, and `Authorization` via `webRequest` and injects them only for VidGrab's offscreen downloads via temporary `declarativeNetRequest` session rules.
- **Popup + Side Panel UI:** Live segment/byte progress bars, cancellation, download history, smart filename templates (`{title}_{quality}`), and one-click **Copy URL / `ffmpeg` / `yt-dlp`** commands.

## Build & Load into Brave

```bash
pnpm install
pnpm check   # typecheck + unit tests + production build -> dist/
```

1. Open `brave://extensions` in Brave.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select `~/Coding/side/vidgrab/dist`.
4. Open any page with video, press Play, and click the **VidGrab** icon (or press `Command+Shift+Down` for the Side Panel).

## Scripts

| Command | Description |
| --- | --- |
| `pnpm build` | Build extension into `dist/` |
| `pnpm watch` | Rebuild automatically on file changes |
| `pnpm typecheck` | Run strict TypeScript check (`tsc --noEmit`) |
| `pnpm test` | Run Vitest unit suite |
| `pnpm check` | Run `typecheck`, `test`, and `build` |
