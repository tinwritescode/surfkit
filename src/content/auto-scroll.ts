import {
  clampScrollSpeed,
  computeScrollDelta,
  stepScrollSpeed,
} from "../shared/auto-scroll.ts";
import { loadUserSettings, SETTINGS_KEY } from "../shared/settings-storage.ts";
import {
  DEFAULT_AUTO_SCROLL_SETTINGS,
  type AutoScrollSettings,
  type AutoScrollState,
  type ContentToServiceMessage,
  type ServiceToContentScrollMessage,
} from "../shared/types.ts";

const HOST_ID = "__surfkit_autoscroll_root__";

let scrollSettings: AutoScrollSettings = { ...DEFAULT_AUTO_SCROLL_SETTINGS };
let active = false;
let paused = false;
let speed = DEFAULT_AUTO_SCROLL_SETTINGS.defaultSpeed;
let rafId: number | null = null;
let lastTs = 0;
let carry = 0;
let atBottomSince = 0;

let hostEl: HTMLDivElement | null = null;
let shadowRoot: ShadowRoot | null = null;

function buildState(): AutoScrollState {
  return { active, paused, speed };
}

function notifyService(): void {
  try {
    void chrome.runtime
      .sendMessage({
        type: "scroll:updateState",
        state: buildState(),
      } satisfies ContentToServiceMessage)
      .catch(() => {});
  } catch {
    // extension context invalidated
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return target.isContentEditable;
}

function isAtPageBottom(): boolean {
  const docHeight = Math.max(
    document.documentElement.scrollHeight,
    document.body?.scrollHeight ?? 0,
  );
  return window.scrollY + window.innerHeight >= docHeight - 2;
}

function tick(ts: number): void {
  if (!active || paused) {
    rafId = null;
    return;
  }

  if (lastTs === 0) {
    lastTs = ts;
  }
  const dtSec = (ts - lastTs) / 1000;
  lastTs = ts;

  const { wholePx, nextCarry } = computeScrollDelta({
    pxPerSec: speed,
    dtSec,
    carry,
  });
  carry = nextCarry;

  if (wholePx > 0) {
    window.scrollBy({ top: wholePx, left: 0, behavior: "instant" });
  }

  if (scrollSettings.stopAtBottom && isAtPageBottom()) {
    if (atBottomSince === 0) {
      atBottomSince = ts;
    } else if (ts - atBottomSince > 1500) {
      stopScroll();
      return;
    }
  } else {
    atBottomSince = 0;
  }

  rafId = requestAnimationFrame(tick);
}

function startScroll(customSpeed?: number): void {
  if (!scrollSettings.enabled) return;
  if (customSpeed !== undefined) {
    speed = clampScrollSpeed(customSpeed);
  }
  active = true;
  paused = false;
  lastTs = 0;
  carry = 0;
  atBottomSince = 0;
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(tick);
  renderOverlay();
  notifyService();
}

function pauseScroll(): void {
  if (!active || paused) return;
  paused = true;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  renderOverlay();
  notifyService();
}

function resumeScroll(): void {
  if (!active || !paused) return;
  paused = false;
  lastTs = 0;
  carry = 0;
  atBottomSince = 0;
  rafId = requestAnimationFrame(tick);
  renderOverlay();
  notifyService();
}

function stopScroll(): void {
  if (!active && !paused) return;
  active = false;
  paused = false;
  lastTs = 0;
  carry = 0;
  atBottomSince = 0;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  removeOverlay();
  notifyService();
}

function setSpeed(nextSpeed: number): void {
  speed = clampScrollSpeed(nextSpeed);
  if (active) renderOverlay();
  notifyService();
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
  hostEl.id = HOST_ID;
  hostEl.style.all = "initial";
  hostEl.style.position = "fixed";
  hostEl.style.left = "20px";
  hostEl.style.bottom = "20px";
  hostEl.style.zIndex = "2147483647";

  shadowRoot = hostEl.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    :host {
      all: initial;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
    }
    .bar {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 6px;
      border-radius: 999px;
      background: rgba(11, 14, 20, 0.88);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(56, 189, 248, 0.35);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.44);
      color: #f1f5f9;
      user-select: none;
    }
    .btn {
      appearance: none;
      border: none;
      height: 26px;
      min-width: 26px;
      padding: 0 7px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.07);
      color: #f8fafc;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background 0.12s ease;
    }
    .btn:hover {
      background: #0ea5e9;
      color: #04131c;
    }
    .btn.close:hover {
      background: #ef4444;
      color: #ffffff;
    }
    .speed {
      font-size: 12px;
      font-weight: 700;
      color: #7dd3fc;
      padding: 0 4px;
      min-width: 58px;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
  `;
  shadowRoot.append(style);

  const mount = document.createElement("div");
  mount.className = "root";
  shadowRoot.append(mount);

  document.documentElement.append(hostEl);
  return shadowRoot;
}

function renderOverlay(): void {
  if (!active) {
    removeOverlay();
    return;
  }

  const root = ensureOverlay();
  const mount = root.querySelector(".root");
  if (!mount) return;

  const bar = document.createElement("div");
  bar.className = "bar";
  bar.title = "SurfKit Smooth Auto-Scroll · Alt+Shift+S to toggle";

  const slowerBtn = document.createElement("button");
  slowerBtn.type = "button";
  slowerBtn.className = "btn";
  slowerBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>`;
  slowerBtn.title = "Slower (-25 px/s)";
  slowerBtn.addEventListener("click", () => setSpeed(stepScrollSpeed(speed, -25)));

  const speedEl = document.createElement("span");
  speedEl.className = "speed";
  speedEl.textContent = paused ? "Paused" : `${speed} px/s`;

  const fasterBtn = document.createElement("button");
  fasterBtn.type = "button";
  fasterBtn.className = "btn";
  fasterBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>`;
  fasterBtn.title = "Faster (+25 px/s)";
  fasterBtn.addEventListener("click", () => setSpeed(stepScrollSpeed(speed, 25)));

  const pauseBtn = document.createElement("button");
  pauseBtn.type = "button";
  pauseBtn.className = "btn";
  pauseBtn.innerHTML = paused
    ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>`
    : `<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
  pauseBtn.title = paused ? "Resume" : "Pause";
  pauseBtn.addEventListener("click", () => {
    if (paused) resumeScroll();
    else pauseScroll();
  });

  const stopBtn = document.createElement("button");
  stopBtn.type = "button";
  stopBtn.className = "btn close";
  stopBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`;
  stopBtn.title = "Stop Auto-Scroll";
  stopBtn.addEventListener("click", () => stopScroll());

  bar.append(slowerBtn, speedEl, fasterBtn, pauseBtn, stopBtn);
  mount.replaceChildren(bar);
}

// Pause gracefully on manual user wheel/touch scroll so it never fights the user
window.addEventListener(
  "wheel",
  () => {
    if (active && !paused && scrollSettings.pauseOnManualScroll) {
      pauseScroll();
    }
  },
  { passive: true },
);

window.addEventListener(
  "touchstart",
  () => {
    if (active && !paused && scrollSettings.pauseOnManualScroll) {
      pauseScroll();
    }
  },
  { passive: true },
);

window.addEventListener("keydown", (e) => {
  if (!scrollSettings.enabled || isEditableTarget(e.target)) return;

  // Alt+Shift+S toggles smooth auto-scroll
  if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === "s") {
    e.preventDefault();
    if (active && !paused) stopScroll();
    else if (active && paused) resumeScroll();
    else startScroll();
    return;
  }

  // While active, Escape stops and Alt+Up / Alt+Down adjust speed
  if (!active) return;
  if (e.key === "Escape") {
    stopScroll();
  } else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === "ArrowDown") {
    e.preventDefault();
    setSpeed(stepScrollSpeed(speed, 25));
  } else if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === "ArrowUp") {
    e.preventDefault();
    setSpeed(stepScrollSpeed(speed, -25));
  }
});

chrome.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
  if (typeof raw !== "object" || raw === null || !("type" in raw)) return false;
  const msg = raw as ServiceToContentScrollMessage;

  switch (msg.type) {
    case "scroll:getState": {
      sendResponse(buildState());
      return false;
    }
    case "scroll:toggle": {
      if (active && !paused) {
        stopScroll();
      } else if (active && paused) {
        resumeScroll();
      } else {
        startScroll(msg.speed);
      }
      sendResponse({ ok: true, state: buildState() });
      return false;
    }
    case "scroll:setSpeed": {
      setSpeed(msg.speed);
      sendResponse({ ok: true, state: buildState() });
      return false;
    }
    case "scroll:stop": {
      stopScroll();
      sendResponse({ ok: true, state: buildState() });
      return false;
    }
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[SETTINGS_KEY]) return;
  void loadUserSettings().then((next) => {
    scrollSettings = next.autoScroll;
    if (!scrollSettings.enabled && active) stopScroll();
    if (!active) speed = scrollSettings.defaultSpeed;
  });
});

void loadUserSettings().then((loaded) => {
  scrollSettings = loaded.autoScroll;
  speed = scrollSettings.defaultSpeed;
});
