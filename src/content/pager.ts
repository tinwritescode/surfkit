import {
  buildPageUrl,
  canStepNext,
  canStepPrev,
  detectPaginationFromLinks,
  detectPaginationFromUrl,
  stepPageUrl,
} from "../shared/pagination.ts";
import {
  loadUserSettings,
  saveUserSettingsPatch,
  SETTINGS_KEY,
} from "../shared/settings-storage.ts";
import {
  DEFAULT_PAGER_SETTINGS,
  type ContentPagerStatus,
  type ContentToServiceMessage,
  type LinkHint,
  type PagerSettings,
  type PaginationState,
  type ServiceToContentPagerMessage,
} from "../shared/types.ts";

const HOST_ID = "__surfkit_pager_root__";

let pagerSettings: PagerSettings = { ...DEFAULT_PAGER_SETTINGS };
let currentState: PaginationState | null = null;
let lastCheckedUrl = "";
let isEditingPage = false;

let shadowRoot: ShadowRoot | null = null;
let hostEl: HTMLDivElement | null = null;

function collectDomLinks(): LinkHint[] {
  const hints: LinkHint[] = [];
  for (const link of document.querySelectorAll<HTMLLinkElement>(
    'link[rel="next"], link[rel="prev"]',
  )) {
    if (link.href) hints.push({ href: link.href, rel: link.rel });
  }
  const anchors = document.querySelectorAll<HTMLAnchorElement>("a[href]");
  const limit = Math.min(anchors.length, 600);
  for (let i = 0; i < limit; i++) {
    const a = anchors[i]!;
    const href = a.getAttribute("href");
    if (!href || href.startsWith("#") || href.startsWith("javascript:")) continue;
    hints.push({ href: a.href, rel: a.rel || undefined });
  }
  return hints;
}

function detectCurrentPagination(): PaginationState | null {
  if (!pagerSettings.enabled) return null;
  const url = window.location.href;
  return detectPaginationFromUrl(url) ?? detectPaginationFromLinks(url, collectDomLinks());
}

function notifyService(state: PaginationState | null): void {
  try {
    void chrome.runtime
      .sendMessage({
        type: "pager:updateState",
        state,
      } satisfies ContentToServiceMessage)
      .catch(() => {});
  } catch {
    // extension context invalidated
  }
}

function navigateTo(url: string | null): boolean {
  if (!url || url === window.location.href) return false;
  window.location.assign(url);
  return true;
}

function step(delta: number): boolean {
  if (!currentState) return false;
  const target = stepPageUrl(window.location.href, currentState, delta);
  return navigateTo(target);
}

function jumpToPage(page: number): boolean {
  if (!currentState) return false;
  const target = buildPageUrl(window.location.href, currentState, page);
  return navigateTo(target);
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return true;
  return target.isContentEditable;
}

function isHostMuted(): boolean {
  return pagerSettings.mutedHosts.includes(window.location.hostname);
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
  hostEl.style.zIndex = "2147483647";
  hostEl.style.right = `${pagerSettings.position.right}px`;
  hostEl.style.bottom = `${pagerSettings.position.bottom}px`;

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
      padding: 5px 6px;
      border-radius: 999px;
      background: rgba(11, 14, 20, 0.88);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(148, 163, 184, 0.24);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.44), 0 1px 0 rgba(255, 255, 255, 0.06) inset;
      color: #f1f5f9;
      user-select: none;
      transition: border-color 0.15s ease, box-shadow 0.15s ease;
    }
    .bar:hover {
      border-color: rgba(16, 185, 129, 0.55);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.54);
    }
    .grip {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 14px;
      height: 28px;
      color: #64748b;
      cursor: grab;
      font-size: 13px;
      letter-spacing: -1px;
    }
    .grip:active {
      cursor: grabbing;
      color: #cbd5e1;
    }
    .nav-btn {
      appearance: none;
      border: none;
      width: 30px;
      height: 30px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      color: #f8fafc;
      font-size: 16px;
      font-weight: 700;
      line-height: 1;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background 0.12s ease, transform 0.08s ease, color 0.12s ease;
    }
    .nav-btn:hover:not(:disabled) {
      background: #10b981;
      color: #04130d;
    }
    .nav-btn:active:not(:disabled) {
      transform: scale(0.93);
    }
    .nav-btn:disabled {
      opacity: 0.3;
      cursor: not-allowed;
    }
    .page-btn {
      appearance: none;
      border: none;
      background: transparent;
      color: #e2e8f0;
      font-size: 13px;
      font-weight: 700;
      min-width: 34px;
      height: 30px;
      padding: 0 8px;
      border-radius: 999px;
      cursor: pointer;
      font-variant-numeric: tabular-nums;
      transition: background 0.12s ease;
    }
    .page-btn:hover {
      background: rgba(255, 255, 255, 0.08);
    }
    .page-input {
      width: 54px;
      height: 28px;
      border-radius: 999px;
      border: 1px solid #10b981;
      background: rgba(11, 14, 20, 0.96);
      color: #f8fafc;
      font-size: 13px;
      font-weight: 700;
      text-align: center;
      outline: none;
      font-variant-numeric: tabular-nums;
      -moz-appearance: textfield;
    }
    .page-input::-webkit-inner-spin-button,
    .page-input::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
  `;
  shadowRoot.append(style);

  const container = document.createElement("div");
  container.className = "root";
  shadowRoot.append(container);

  document.documentElement.append(hostEl);
  return shadowRoot;
}

function attachDrag(grip: HTMLElement): void {
  grip.addEventListener("pointerdown", (startEvent) => {
    if (!hostEl) return;
    startEvent.preventDefault();
    grip.setPointerCapture(startEvent.pointerId);

    const startX = startEvent.clientX;
    const startY = startEvent.clientY;
    const startRight = Number.parseFloat(hostEl.style.right) || pagerSettings.position.right;
    const startBottom = Number.parseFloat(hostEl.style.bottom) || pagerSettings.position.bottom;

    const onMove = (e: PointerEvent): void => {
      if (!hostEl) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const nextRight = Math.max(8, Math.min(window.innerWidth - 130, Math.round(startRight - dx)));
      const nextBottom = Math.max(8, Math.min(window.innerHeight - 48, Math.round(startBottom - dy)));
      hostEl.style.right = `${nextRight}px`;
      hostEl.style.bottom = `${nextBottom}px`;
    };

    const onUp = (e: PointerEvent): void => {
      grip.removeEventListener("pointermove", onMove);
      grip.removeEventListener("pointerup", onUp);
      grip.removeEventListener("pointercancel", onUp);
      grip.releasePointerCapture(e.pointerId);
      if (!hostEl) return;
      const right = Math.round(Number.parseFloat(hostEl.style.right) || pagerSettings.position.right);
      const bottom = Math.round(Number.parseFloat(hostEl.style.bottom) || pagerSettings.position.bottom);
      void saveUserSettingsPatch({ pager: { position: { right, bottom } } }).then((next) => {
        pagerSettings = next.pager;
      });
    };

    grip.addEventListener("pointermove", onMove);
    grip.addEventListener("pointerup", onUp);
    grip.addEventListener("pointercancel", onUp);
  });
}

function renderOverlay(): void {
  if (
    !pagerSettings.enabled ||
    !pagerSettings.showFloatingBar ||
    !currentState ||
    isHostMuted()
  ) {
    removeOverlay();
    return;
  }

  const root = ensureOverlay();
  if (hostEl) {
    hostEl.style.right = `${pagerSettings.position.right}px`;
    hostEl.style.bottom = `${pagerSettings.position.bottom}px`;
  }

  const mount = root.querySelector(".root");
  if (!mount) return;

  const bar = document.createElement("div");
  bar.className = "bar";
  bar.title = `SurfKit Page Stepper (${currentState.label}) · Drag grip to move`;

  const grip = document.createElement("span");
  grip.className = "grip";
  grip.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/></svg>`;
  grip.title = "Drag to reposition";
  attachDrag(grip);

  const prevBtn = document.createElement("button");
  prevBtn.className = "nav-btn";
  prevBtn.type = "button";
  prevBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`;
  prevBtn.setAttribute("aria-label", "Previous page");
  prevBtn.title = `Previous page (-${pagerSettings.stepSize}) · Alt+←`;
  prevBtn.disabled = !canStepPrev(currentState);
  prevBtn.addEventListener("click", () => {
    step(-pagerSettings.stepSize);
  });

  const nextBtn = document.createElement("button");
  nextBtn.className = "nav-btn";
  nextBtn.type = "button";
  nextBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`;
  nextBtn.setAttribute("aria-label", "Next page");
  nextBtn.title = `Next page (+${pagerSettings.stepSize}) · Alt+→`;
  nextBtn.disabled = !canStepNext(currentState);
  nextBtn.addEventListener("click", () => {
    step(pagerSettings.stepSize);
  });

  let centerEl: HTMLElement;
  if (currentState.kind === "rel") {
    const label = document.createElement("span");
    label.className = "page-btn";
    label.textContent = "Page";
    label.style.cursor = "default";
    centerEl = label;
  } else if (isEditingPage) {
    const activePage = currentState.page;
    const input = document.createElement("input");
    input.type = "number";
    input.min = String(currentState.minPage);
    input.className = "page-input";
    input.value = String(activePage);

    const commit = (): void => {
      const parsed = Number.parseInt(input.value, 10);
      isEditingPage = false;
      if (Number.isFinite(parsed) && parsed >= 1 && parsed !== activePage) {
        jumpToPage(parsed);
      } else {
        renderOverlay();
      }
    };

    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        isEditingPage = false;
        renderOverlay();
      }
    });
    input.addEventListener("blur", () => {
      isEditingPage = false;
      renderOverlay();
    });
    centerEl = input;
    queueMicrotask(() => {
      input.focus();
      input.select();
    });
  } else {
    const pageBtn = document.createElement("button");
    pageBtn.className = "page-btn";
    pageBtn.type = "button";
    pageBtn.textContent = String(currentState.page);
    pageBtn.title = "Click to jump to a specific page number";
    pageBtn.addEventListener("click", () => {
      isEditingPage = true;
      renderOverlay();
    });
    centerEl = pageBtn;
  }

  bar.append(grip, prevBtn, centerEl, nextBtn);
  mount.replaceChildren(bar);
}

function refreshDetection(force = false): void {
  const url = window.location.href;
  if (!force && url === lastCheckedUrl && currentState !== null) return;
  lastCheckedUrl = url;
  const next = detectCurrentPagination();
  const changed = JSON.stringify(next) !== JSON.stringify(currentState);
  currentState = next;
  if (changed || force) {
    notifyService(currentState);
    renderOverlay();
  }
}

window.addEventListener("keydown", (e) => {
  if (!pagerSettings.enabled || !currentState || isHostMuted()) return;
  if (isEditableTarget(e.target)) return;

  const isAltCombo =
    pagerSettings.altArrowShortcuts && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
  const isPlainArrow =
    pagerSettings.plainArrowShortcuts && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;

  if (!isAltCombo && !isPlainArrow) return;

  if (e.key === "ArrowLeft" && canStepPrev(currentState)) {
    e.preventDefault();
    step(-pagerSettings.stepSize);
  } else if (e.key === "ArrowRight" && canStepNext(currentState)) {
    e.preventDefault();
    step(pagerSettings.stepSize);
  }
});

chrome.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
  if (typeof raw !== "object" || raw === null || !("type" in raw)) return false;
  const msg = raw as ServiceToContentPagerMessage;

  switch (msg.type) {
    case "pager:getState": {
      refreshDetection(true);
      const res: ContentPagerStatus = {
        url: window.location.href,
        host: window.location.hostname,
        state: currentState,
      };
      sendResponse(res);
      return false;
    }
    case "pager:step": {
      refreshDetection();
      const ok = step(msg.delta);
      sendResponse({ ok });
      return false;
    }
    case "pager:jump": {
      refreshDetection();
      const ok = jumpToPage(msg.page);
      sendResponse({ ok });
      return false;
    }
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[SETTINGS_KEY]) return;
  void loadUserSettings().then((next) => {
    pagerSettings = next.pager;
    refreshDetection(true);
  });
});

window.addEventListener("popstate", () => refreshDetection(true));
window.addEventListener("hashchange", () => refreshDetection(true));

const checkInterval = setInterval(() => {
  if (window.location.href !== lastCheckedUrl) {
    refreshDetection(true);
  }
}, 800);

window.addEventListener("pagehide", () => {
  clearInterval(checkInterval);
});

void loadUserSettings().then((loaded) => {
  pagerSettings = loaded.pager;
  refreshDetection(true);
  setTimeout(() => refreshDetection(true), 1200);
});
