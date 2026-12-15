import {
  loadUserSettings,
  saveUserSettingsPatch,
  SETTINGS_KEY,
} from "../shared/settings-storage.ts";
import {
  DEFAULT_VIDEO_CONTROLLER_SETTINGS,
  type ContentToServiceMessage,
  type ServiceToContentVideoMessage,
  type VideoControllerSettings,
  type VideoControlState,
} from "../shared/types.ts";
import {
  clampPlaybackRate,
  clampVolumeBoost,
  formatPlaybackRate,
  stepPlaybackRate,
  VOLUME_BOOST_PRESETS,
} from "../shared/video-speed.ts";

interface AudioBoostRig {
  readonly ctx: AudioContext;
  readonly gain: GainNode;
  boostPercent: number;
}

const OVERLAY_HOST_ID = "__surfkit_video_ctrl__";
const boostRigs = new WeakMap<HTMLVideoElement, AudioBoostRig>();

let vcSettings: VideoControllerSettings = { ...DEFAULT_VIDEO_CONTROLLER_SETTINGS };
let preferredRate: number | null = null;
let lastNonOneRate = 1.5;
let hoveredVideo: HTMLVideoElement | null = null;
let overlayHovered = false;
let hudFlashUntil = 0;
let hudFlashText = "";

let hostEl: HTMLDivElement | null = null;
let shadowRoot: ShadowRoot | null = null;
let hideTimer: ReturnType<typeof setTimeout> | undefined;
let hudTimer: ReturnType<typeof setTimeout> | undefined;

const attachedVideos = new WeakSet<HTMLVideoElement>();

function isHostMuted(): boolean {
  return vcSettings.mutedHosts.includes(window.location.hostname);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return target.isContentEditable;
}

function getAllVideos(): HTMLVideoElement[] {
  return Array.from(document.querySelectorAll<HTMLVideoElement>("video"));
}

function getVisibleArea(video: HTMLVideoElement): number {
  const rect = video.getBoundingClientRect();
  if (rect.width < 40 || rect.height < 40) return 0;
  const xOverlap = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
  const yOverlap = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
  return xOverlap * yOverlap;
}

function getPrimaryVideo(): HTMLVideoElement | null {
  if (hoveredVideo && hoveredVideo.isConnected) return hoveredVideo;
  const videos = getAllVideos();
  if (videos.length === 0) return null;

  let best: HTMLVideoElement | null = null;
  let bestScore = -1;

  for (const v of videos) {
    const area = getVisibleArea(v);
    let score = area;
    if (!v.paused && !v.ended) score += 10_000_000;
    if (v.readyState >= 1) score += 100_000;
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }
  return best;
}

function getVideoBoost(video: HTMLVideoElement | null): number {
  if (!video) return 100;
  return boostRigs.get(video)?.boostPercent ?? 100;
}

function applyVolumeBoost(video: HTMLVideoElement, percent: number, hud = true): number {
  const next = clampVolumeBoost(percent);
  let rig = boostRigs.get(video);

  // Avoid attaching Web Audio graph if user stays at native 100%
  if (!rig && next === 100) {
    if (hud) flashHud("Vol 100%");
    notifyService();
    renderOverlay();
    return 100;
  }

  try {
    if (!rig) {
      const ctx = new AudioContext();
      const source = ctx.createMediaElementSource(video);
      const gain = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -2;
      limiter.knee.value = 12;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.15;

      source.connect(gain);
      gain.connect(limiter);
      limiter.connect(ctx.destination);

      rig = { ctx, gain, boostPercent: 100 };
      boostRigs.set(video, rig);
    }

    if (rig.ctx.state === "suspended") {
      void rig.ctx.resume();
    }
    rig.gain.gain.setTargetAtTime(next / 100, rig.ctx.currentTime, 0.02);
    rig.boostPercent = next;

    if (hud) flashHud(`Vol ${next}%`);
    notifyService();
    renderOverlay();
    return next;
  } catch {
    if (hud) flashHud("Audio boost blocked");
    return getVideoBoost(video);
  }
}

function cycleVolumeBoost(video: HTMLVideoElement): void {
  const current = getVideoBoost(video);
  const next = VOLUME_BOOST_PRESETS.find((p) => p > current) ?? VOLUME_BOOST_PRESETS[0];
  applyVolumeBoost(video, next, true);
}

function buildState(): VideoControlState {
  const videos = getAllVideos();
  const primary = getPrimaryVideo();
  return {
    hasVideo: primary !== null,
    playbackRate: primary ? clampPlaybackRate(primary.playbackRate) : 1,
    volumeBoost: getVideoBoost(primary),
    paused: primary ? primary.paused : true,
    pipActive: Boolean(document.pictureInPictureElement),
    pipSupported: Boolean(document.pictureInPictureEnabled),
    videoCount: videos.length,
  };
}

function notifyService(): void {
  try {
    void chrome.runtime
      .sendMessage({
        type: "video:updateState",
        state: buildState(),
      } satisfies ContentToServiceMessage)
      .catch(() => {});
  } catch {
    // extension context invalidated
  }
}

function flashHud(text: string): void {
  hudFlashText = text;
  hudFlashUntil = Date.now() + 1200;
  renderOverlay();
  if (hudTimer !== undefined) clearTimeout(hudTimer);
  hudTimer = setTimeout(() => {
    hudTimer = undefined;
    hudFlashText = "";
    hudFlashUntil = 0;
    renderOverlay();
  }, 1250);
}

function persistHostRate(rate: number): void {
  if (!vcSettings.rememberPerHost) return;
  const host = window.location.hostname;
  if (!host) return;
  void saveUserSettingsPatch({
    videoController: {
      hostRates: { [host]: rate },
    },
  }).then((next) => {
    vcSettings = next.videoController;
  });
}

function applyRateToVideo(video: HTMLVideoElement, rate: number, options?: { persist?: boolean; hud?: boolean }): number {
  const next = clampPlaybackRate(rate);
  preferredRate = next;
  if (next !== 1) lastNonOneRate = next;
  video.playbackRate = next;
  if (options?.persist) persistHostRate(next);
  if (options?.hud) flashHud(formatPlaybackRate(next));
  notifyService();
  renderOverlay();
  return next;
}

function toggleResetRate(video: HTMLVideoElement): void {
  const current = clampPlaybackRate(video.playbackRate);
  const target = current === 1 ? lastNonOneRate : 1;
  applyRateToVideo(video, target, { persist: true, hud: true });
}

function seekVideo(video: HTMLVideoElement, deltaSec: number): void {
  if (!Number.isFinite(video.currentTime)) return;
  const maxDur = Number.isFinite(video.duration) ? video.duration : Number.MAX_SAFE_INTEGER;
  video.currentTime = Math.max(0, Math.min(maxDur, video.currentTime + deltaSec));
  flashHud(`${deltaSec > 0 ? "+" : ""}${deltaSec}s`);
}

async function togglePip(video: HTMLVideoElement | null): Promise<boolean> {
  if (!document.pictureInPictureEnabled) {
    flashHud("PiP unsupported");
    return false;
  }
  try {
    if (document.pictureInPictureElement) {
      await document.exitPictureInPicture();
      flashHud("PiP Off");
      notifyService();
      renderOverlay();
      return true;
    }
    if (!video) return false;
    // Allow PiP even on sites that set disablePictureInPicture
    if (video.disablePictureInPicture) {
      video.disablePictureInPicture = false;
    }
    await video.requestPictureInPicture();
    flashHud("PiP On");
    notifyService();
    renderOverlay();
    return true;
  } catch {
    flashHud("PiP blocked");
    return false;
  }
}

function removeOverlay(): void {
  if (hostEl) {
    hostEl.remove();
    hostEl = null;
    shadowRoot = null;
  }
}

function ensureOverlay(): ShadowRoot {
  if (shadowRoot && hostEl && document.documentElement.contains(hostEl)) {
    return shadowRoot;
  }
  removeOverlay();

  hostEl = document.createElement("div");
  hostEl.id = OVERLAY_HOST_ID;
  hostEl.style.all = "initial";
  hostEl.style.position = "fixed";
  hostEl.style.zIndex = "2147483646";
  hostEl.style.pointerEvents = "none";

  shadowRoot = hostEl.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    }
    .pill {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 3px 5px;
      border-radius: 999px;
      background: rgba(11, 14, 20, 0.84);
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
      border: 1px solid rgba(148, 163, 184, 0.24);
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.42);
      color: #f8fafc;
      user-select: none;
      opacity: 0.92;
      transition: opacity 0.15s ease, border-color 0.15s ease;
    }
    .pill:hover {
      opacity: 1;
      border-color: rgba(16, 185, 129, 0.55);
    }
    .btn {
      appearance: none;
      border: none;
      background: transparent;
      color: #e2e8f0;
      height: 24px;
      min-width: 24px;
      padding: 0 5px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-variant-numeric: tabular-nums;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .btn:hover {
      background: rgba(255, 255, 255, 0.12);
      color: #ffffff;
    }
    .btn.active {
      background: #10b981;
      color: #04130d;
    }
    .rate {
      min-width: 38px;
      color: #6ee7b7;
    }
    .hud {
      margin-left: 6px;
      padding: 3px 9px;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.92);
      color: #04130d;
      font-size: 11.5px;
      font-weight: 800;
      letter-spacing: 0.01em;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
    }
    .wrap {
      display: inline-flex;
      align-items: center;
    }
  `;
  shadowRoot.append(style);

  const mount = document.createElement("div");
  mount.className = "wrap";
  shadowRoot.append(mount);

  mount.addEventListener("pointerenter", () => {
    overlayHovered = true;
    if (hideTimer !== undefined) {
      clearTimeout(hideTimer);
      hideTimer = undefined;
    }
  });
  mount.addEventListener("pointerleave", () => {
    overlayHovered = false;
    scheduleHide();
  });

  document.documentElement.append(hostEl);
  return shadowRoot;
}

function scheduleHide(): void {
  if (hideTimer !== undefined) clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    hideTimer = undefined;
    if (!overlayHovered && Date.now() >= hudFlashUntil) {
      hoveredVideo = null;
      renderOverlay();
    }
  }, 900);
}

function renderOverlay(): void {
  if (!vcSettings.enabled || !vcSettings.showOverlay || isHostMuted()) {
    removeOverlay();
    return;
  }

  const isFlashing = Date.now() < hudFlashUntil && hudFlashText.length > 0;
  const targetVideo = hoveredVideo?.isConnected
    ? hoveredVideo
    : isFlashing
      ? getPrimaryVideo()
      : null;

  if (!targetVideo) {
    removeOverlay();
    return;
  }

  const rect = targetVideo.getBoundingClientRect();
  if (rect.width < 120 || rect.height < 80 || rect.bottom < 0 || rect.top > window.innerHeight) {
    removeOverlay();
    return;
  }

  const root = ensureOverlay();
  if (hostEl) {
    const left = Math.max(8, Math.min(window.innerWidth - 180, Math.round(rect.left + 10)));
    const top = Math.max(8, Math.min(window.innerHeight - 40, Math.round(rect.top + 10)));
    hostEl.style.left = `${left}px`;
    hostEl.style.top = `${top}px`;
  }

  const mount = root.querySelector(".wrap");
  if (!mount) return;

  const pill = document.createElement("div");
  pill.className = "pill";

  const slowerBtn = document.createElement("button");
  slowerBtn.type = "button";
  slowerBtn.className = "btn";
  slowerBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 12h14"/></svg>`;
  slowerBtn.title = `Slower (-${vcSettings.speedStep}×) · S`;
  slowerBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    applyRateToVideo(targetVideo, stepPlaybackRate(targetVideo.playbackRate, -vcSettings.speedStep), {
      persist: true,
      hud: true,
    });
  });

  const rateBtn = document.createElement("button");
  rateBtn.type = "button";
  rateBtn.className = "btn rate";
  rateBtn.textContent = formatPlaybackRate(targetVideo.playbackRate);
  rateBtn.title = "Reset 1.0× / Restore last speed · R";
  rateBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleResetRate(targetVideo);
  });

  const fasterBtn = document.createElement("button");
  fasterBtn.type = "button";
  fasterBtn.className = "btn";
  fasterBtn.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>`;
  fasterBtn.title = `Faster (+${vcSettings.speedStep}×) · D`;
  fasterBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    applyRateToVideo(targetVideo, stepPlaybackRate(targetVideo.playbackRate, vcSettings.speedStep), {
      persist: true,
      hud: true,
    });
  });

  pill.append(slowerBtn, rateBtn, fasterBtn);

  const boostBtn = document.createElement("button");
  boostBtn.type = "button";
  const currentBoost = getVideoBoost(targetVideo);
  boostBtn.className = currentBoost > 100 ? "btn active" : "btn";
  boostBtn.textContent = currentBoost > 100 ? `${currentBoost}%` : "Vol";
  boostBtn.title = `Audio Volume Booster (100%–300%) · V (now ${currentBoost}%)`;
  boostBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    cycleVolumeBoost(targetVideo);
  });
  pill.append(boostBtn);

  if (document.pictureInPictureEnabled) {
    const pipBtn = document.createElement("button");
    pipBtn.type = "button";
    const pipActive = document.pictureInPictureElement === targetVideo;
    pipBtn.className = pipActive ? "btn active" : "btn";
    pipBtn.textContent = "PiP";
    pipBtn.title = "Toggle Picture-in-Picture · P";
    pipBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      void togglePip(targetVideo);
    });
    pill.append(pipBtn);
  }

  const nodes: Node[] = [pill];
  if (isFlashing) {
    const hud = document.createElement("span");
    hud.className = "hud";
    hud.textContent = hudFlashText;
    nodes.push(hud);
  }
  mount.replaceChildren(...nodes);
}

function attachVideoListeners(video: HTMLVideoElement): void {
  if (attachedVideos.has(video)) return;
  attachedVideos.add(video);

  // Restore saved per-host playback speed on new videos
  if (vcSettings.enabled && vcSettings.rememberPerHost) {
    const saved = vcSettings.hostRates[window.location.hostname];
    if (saved && saved !== 1 && clampPlaybackRate(video.playbackRate) === 1) {
      preferredRate = clampPlaybackRate(saved);
      video.playbackRate = preferredRate;
    }
  }

  video.addEventListener("pointerenter", () => {
    if (!vcSettings.enabled || !vcSettings.showOverlay || isHostMuted()) return;
    if (hideTimer !== undefined) {
      clearTimeout(hideTimer);
      hideTimer = undefined;
    }
    hoveredVideo = video;
    renderOverlay();
  });

  video.addEventListener("pointerleave", () => {
    scheduleHide();
  });

  video.addEventListener("loadedmetadata", () => {
    if (vcSettings.enabled && preferredRate !== null && Math.abs(video.playbackRate - preferredRate) > 0.01) {
      video.playbackRate = preferredRate;
    }
    notifyService();
  });

  video.addEventListener("play", () => notifyService());
  video.addEventListener("pause", () => notifyService());
  video.addEventListener("ratechange", () => {
    notifyService();
    renderOverlay();
  });
  video.addEventListener("enterpictureinpicture", () => {
    notifyService();
    renderOverlay();
  });
  video.addEventListener("leavepictureinpicture", () => {
    notifyService();
    renderOverlay();
  });
}

function scanVideos(): void {
  const videos = getAllVideos();
  for (const v of videos) attachVideoListeners(v);
  if (videos.length > 0) notifyService();
}

window.addEventListener("keydown", (e) => {
  if (!vcSettings.enabled || !vcSettings.keyboardShortcuts || isHostMuted()) return;
  if (isEditableTarget(e.target)) return;

  const video = getPrimaryVideo();
  if (!video) return;

  const key = e.key.toLowerCase();

  // Alt+P always toggles PiP
  if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && key === "p") {
    e.preventDefault();
    void togglePip(video);
    return;
  }

  // Bare single-key shortcuts (no modifiers)
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;

  if (key === "s") {
    e.preventDefault();
    applyRateToVideo(video, stepPlaybackRate(video.playbackRate, -vcSettings.speedStep), {
      persist: true,
      hud: true,
    });
  } else if (key === "d") {
    e.preventDefault();
    applyRateToVideo(video, stepPlaybackRate(video.playbackRate, vcSettings.speedStep), {
      persist: true,
      hud: true,
    });
  } else if (key === "r") {
    e.preventDefault();
    toggleResetRate(video);
  } else if (key === "z") {
    e.preventDefault();
    seekVideo(video, -vcSettings.seekSeconds);
  } else if (key === "x") {
    e.preventDefault();
    seekVideo(video, vcSettings.seekSeconds);
  } else if (key === "p") {
    e.preventDefault();
    void togglePip(video);
  } else if (key === "v") {
    e.preventDefault();
    cycleVolumeBoost(video);
  }
});

window.addEventListener("scroll", () => {
  if (hostEl) renderOverlay();
}, { passive: true });

window.addEventListener("resize", () => {
  if (hostEl) renderOverlay();
}, { passive: true });

chrome.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
  if (typeof raw !== "object" || raw === null || !("type" in raw)) return false;
  const msg = raw as ServiceToContentVideoMessage;

  switch (msg.type) {
    case "video:getState": {
      scanVideos();
      sendResponse(buildState());
      return false;
    }
    case "video:setRate": {
      const video = getPrimaryVideo();
      if (!video) {
        sendResponse({ ok: false });
        return false;
      }
      applyRateToVideo(video, msg.rate, { persist: true, hud: true });
      sendResponse({ ok: true, state: buildState() });
      return false;
    }
    case "video:stepRate": {
      const video = getPrimaryVideo();
      if (!video) {
        sendResponse({ ok: false });
        return false;
      }
      applyRateToVideo(video, stepPlaybackRate(video.playbackRate, msg.delta), {
        persist: true,
        hud: true,
      });
      sendResponse({ ok: true, state: buildState() });
      return false;
    }
    case "video:setBoost": {
      const video = getPrimaryVideo();
      if (!video) {
        sendResponse({ ok: false });
        return false;
      }
      applyVolumeBoost(video, msg.percent, true);
      sendResponse({ ok: true, state: buildState() });
      return false;
    }
    case "video:togglePip": {
      const video = getPrimaryVideo();
      if (!video && !document.pictureInPictureElement) {
        sendResponse({ ok: false });
        return false;
      }
      void togglePip(video).then((ok) => sendResponse({ ok, state: buildState() }));
      return true;
    }
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[SETTINGS_KEY]) return;
  void loadUserSettings().then((next) => {
    vcSettings = next.videoController;
    renderOverlay();
  });
});

let scanTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleScan(): void {
  if (scanTimer !== undefined) return;
  scanTimer = setTimeout(() => {
    scanTimer = undefined;
    scanVideos();
  }, 500);
}

void loadUserSettings().then((loaded) => {
  vcSettings = loaded.videoController;
  const savedRate = vcSettings.hostRates[window.location.hostname];
  if (savedRate && savedRate !== 1) {
    lastNonOneRate = clampPlaybackRate(savedRate);
  }
  scanVideos();
  if (document.documentElement) {
    const observer = new MutationObserver(() => scheduleScan());
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
});
