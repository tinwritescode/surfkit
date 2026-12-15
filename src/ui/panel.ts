import {
  DEFAULT_SETTINGS,
  type DownloadTask,
  type MediaItem,
  type TabPanelState,
  type UiToServiceMessage,
  type UserSettings,
  type UserSettingsPatch,
} from "../shared/types.ts";
import { buildDownloadFilename, formatBytes, formatDuration } from "../shared/filename.ts";
import { buildFfmpegCommand, buildYtDlpCommand } from "../shared/commands.ts";
import { canStepNext, canStepPrev } from "../shared/pagination.ts";
import {
  formatPlaybackRate,
  MAX_VOLUME_BOOST,
  MIN_VOLUME_BOOST,
  SPEED_PRESETS,
  VOLUME_BOOST_PRESETS,
} from "../shared/video-speed.ts";
import {
  MAX_SCROLL_SPEED,
  MIN_SCROLL_SPEED,
  SCROLL_PRESETS,
} from "../shared/auto-scroll.ts";

type ActiveTab = "media" | "downloads" | "settings";

let activeTab: ActiveTab = "media";
let currentTabId = -1;
let state: TabPanelState = {
  tabId: -1,
  tabTitle: "",
  tabUrl: "",
  pagerState: null,
  videoState: null,
  scrollState: { active: false, paused: false, speed: DEFAULT_SETTINGS.autoScroll.defaultSpeed },
  media: [],
  downloads: [],
  history: [],
  settings: { ...DEFAULT_SETTINGS },
};

const selectedVariants = new Map<string, string>();
const customTitles = new Map<string, string>();
const editingTitleIds = new Set<string>();
let toastMessage = "";
let toastTimer: ReturnType<typeof setTimeout> | undefined;

function showToast(msg: string): void {
  toastMessage = msg;
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  render();
  toastTimer = setTimeout(() => {
    toastMessage = "";
    render();
  }, 1800);
}

async function copyText(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${label}`);
  } catch {
    showToast("Clipboard permission denied");
  }
}

async function sendUiMessage<T>(msg: UiToServiceMessage): Promise<T> {
  return chrome.runtime.sendMessage(msg) as Promise<T>;
}

async function resolveActiveTabId(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id ?? -1;
}

async function refreshState(): Promise<void> {
  currentTabId = await resolveActiveTabId();
  if (currentTabId < 0) {
    render();
    return;
  }
  try {
    state = await sendUiMessage<TabPanelState>({ type: "ui:getState", tabId: currentTabId });
  } catch {
    // service worker warming up
  }
  render();
}

function getSelectedVariantId(item: MediaItem): string | undefined {
  if (item.kind === "progressive") return undefined;
  return selectedVariants.get(item.id) ?? item.variants[0]?.id;
}

function getMediaTitle(item: MediaItem): string {
  return customTitles.get(item.id) ?? item.title;
}

function estimateVariantSizeBytes(item: MediaItem): number | undefined {
  if (item.kind === "progressive") return item.sizeBytes;
  if (!item.durationSec || item.durationSec <= 0) return item.sizeBytes;
  const vId = getSelectedVariantId(item);
  const variant = item.variants.find((v) => v.id === vId) ?? item.variants[0];
  if (!variant?.bandwidth || variant.bandwidth <= 0) return item.sizeBytes;
  return Math.round((variant.bandwidth / 8) * item.durationSec);
}

function getEffectiveDownloadUrl(item: MediaItem): { url: string; audioUrl?: string; ext: string; quality?: string } {
  if (item.kind === "progressive") {
    return {
      url: item.url,
      ext: item.extension,
      quality: item.height ? `${item.height}p` : item.audioOnly ? "audio" : undefined,
    };
  }
  const vId = getSelectedVariantId(item);
  const variant = item.variants.find((v) => v.id === vId) ?? item.variants[0];
  return {
    url: variant?.url ?? item.url,
    audioUrl: item.kind === "hls" ? variant?.audioUrl : undefined,
    ext: variant?.audioOnly ? "m4a" : "mp4",
    quality: variant?.height ? `${variant.height}p` : variant?.audioOnly ? "audio" : undefined,
  };
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs?: {
    className?: string;
    text?: string;
    title?: string;
    disabled?: boolean;
    onClick?: () => void;
  },
  children?: readonly (Node | string | null | undefined)[],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (attrs?.className) node.className = attrs.className;
  if (attrs?.text !== undefined) node.textContent = attrs.text;
  if (attrs?.title) node.title = attrs.title;
  if (attrs?.disabled && "disabled" in node) {
    (node as HTMLButtonElement).disabled = true;
  }
  if (attrs?.onClick) node.addEventListener("click", attrs.onClick);
  if (children) {
    for (const child of children) {
      if (child === null || child === undefined) continue;
      node.append(typeof child === "string" ? document.createTextNode(child) : child);
    }
  }
  return node;
}

function renderMediaCard(item: MediaItem): HTMLElement {
  const thumbNode = item.thumbnailUrl
    ? (() => {
        const img = document.createElement("img");
        img.className = "thumb";
        img.src = item.thumbnailUrl;
        img.alt = "";
        img.addEventListener("error", () => {
          img.replaceWith(el("div", { className: "thumb", text: item.kind.toUpperCase() }));
        });
        return img;
      })()
    : el("div", {
        className: "thumb",
        text: item.kind === "progressive" ? item.extension.toUpperCase() : item.kind.toUpperCase(),
      });

  const badges: HTMLElement[] = [];
  if (item.kind === "hls") {
    badges.push(el("span", { className: "badge hls", text: "HLS" }));
    if (item.isLive) badges.push(el("span", { className: "badge warn", text: "LIVE" }));
    if (item.encrypted) badges.push(el("span", { className: "badge warn", text: "AES-128" }));
  } else if (item.kind === "dash") {
    badges.push(el("span", { className: "badge dash", text: "DASH" }));
    if (item.isLive) badges.push(el("span", { className: "badge warn", text: "LIVE" }));
    if (item.drmProtected) badges.push(el("span", { className: "badge danger", text: "DRM" }));
  } else {
    badges.push(el("span", { className: "badge file", text: item.extension.toUpperCase() }));
    if (item.height) badges.push(el("span", { className: "badge", text: `${item.height}p` }));
    if (item.audioOnly) badges.push(el("span", { className: "badge", text: "Audio" }));
  }

  const dur = formatDuration(item.durationSec);
  if (dur) badges.push(el("span", { className: "badge", text: dur }));
  const estBytes = estimateVariantSizeBytes(item);
  const sz = formatBytes(estBytes);
  if (sz) {
    badges.push(
      el("span", {
        className: "badge",
        text: item.kind === "progressive" ? sz : `~${sz}`,
      }),
    );
  }

  const controls = el("div", { className: "card-controls" });
  if (item.kind !== "progressive" && item.variants.length > 0) {
    const select = document.createElement("select");
    select.className = "variant-select";
    const currentId = getSelectedVariantId(item);
    for (const v of item.variants) {
      const opt = document.createElement("option");
      opt.value = v.id;
      opt.textContent = v.label;
      if (v.id === currentId) opt.selected = true;
      select.append(opt);
    }
    select.addEventListener("change", () => {
      selectedVariants.set(item.id, select.value);
      render();
    });
    controls.append(select);
  } else {
    let host = "";
    try {
      host = new URL(item.url).hostname;
    } catch {
      host = item.url;
    }
    controls.append(el("span", { className: "url-preview", text: host, title: item.url }));
  }

  const displayTitle = getMediaTitle(item);
  const isDrm = item.kind === "dash" && item.drmProtected;
  const dlBtn = el("button", {
    className: "btn btn-primary",
    text: isDrm ? "DRM" : "Download",
    disabled: isDrm,
    onClick: () => {
      void sendUiMessage<{ ok: boolean; error?: string }>({
        type: "ui:startDownload",
        tabId: item.tabId,
        mediaId: item.id,
        variantId: getSelectedVariantId(item),
        customTitle: customTitles.get(item.id),
      }).then((res) => {
        if (!res.ok) {
          showToast(res.error ?? "Download failed to start");
        } else {
          showToast("Download started");
          activeTab = "downloads";
          void refreshState();
        }
      });
    },
  });
  controls.append(dlBtn);

  const eff = getEffectiveDownloadUrl(item);
  const sampleFilename = buildDownloadFilename({
    template: state.settings.filenameTemplate,
    title: displayTitle,
    quality: eff.quality,
    extension: eff.ext,
  });

  const footer = el("div", { className: "card-footer" }, [
    el("div", { className: "util-row" }, [
      el("button", {
        className: "btn btn-ghost",
        text: editingTitleIds.has(item.id) ? "Done" : "Rename",
        onClick: () => {
          if (editingTitleIds.has(item.id)) {
            editingTitleIds.delete(item.id);
          } else {
            editingTitleIds.add(item.id);
          }
          render();
        },
      }),
      el("button", {
        className: "btn btn-ghost",
        text: "Copy URL",
        onClick: () => void copyText(eff.url, "URL"),
      }),
      el("button", {
        className: "btn btn-ghost",
        text: "ffmpeg",
        title: "Copy ffmpeg command with captured headers",
        onClick: () =>
          void copyText(
            buildFfmpegCommand({
              url: eff.url,
              audioUrl: eff.audioUrl,
              headers: item.headers,
              outputFilename: sampleFilename,
            }),
            "ffmpeg command",
          ),
      }),
      el("button", {
        className: "btn btn-ghost",
        text: "yt-dlp",
        title: "Copy yt-dlp command with captured headers",
        onClick: () =>
          void copyText(
            buildYtDlpCommand({
              url: item.pageUrl || eff.url,
              headers: item.headers,
              outputFilename: sampleFilename,
            }),
            "yt-dlp command",
          ),
      }),
    ]),
    el("span", { className: "badge", text: item.source }),
  ]);

  const titleNode = editingTitleIds.has(item.id)
    ? (() => {
        const input = document.createElement("input");
        input.type = "text";
        input.className = "rename-input";
        input.value = displayTitle;
        input.addEventListener("input", () => {
          customTitles.set(item.id, input.value);
        });
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === "Escape") {
            editingTitleIds.delete(item.id);
            render();
          }
        });
        return input;
      })()
    : el("div", { className: "card-title", text: displayTitle, title: displayTitle });

  return el("div", { className: "card" }, [
    el("div", { className: "card-top" }, [
      thumbNode,
      el("div", { className: "card-meta" }, [titleNode, el("div", { className: "badges" }, badges)]),
    ]),
    controls,
    footer,
  ]);
}

function renderMediaTab(): HTMLElement {
  const container = el("div", { className: "content" });

  if (state.media.length === 0) {
    container.append(
      el("div", { className: "empty" }, [
        el("div", { className: "empty-title", text: "No videos detected on this tab yet" }),
        el("div", {
          text: "Press Play on a video so SurfKit captures the HLS/DASH manifest or MP4 stream, or click Rescan.",
        }),
        el("button", {
          className: "btn",
          text: "Rescan Page",
          onClick: () => {
            if (currentTabId >= 0) {
              void sendUiMessage({ type: "ui:rescanTab", tabId: currentTabId }).then(() =>
                showToast("Rescanned page"),
              );
            }
          },
        }),
      ]),
    );
    return container;
  }

  for (const item of state.media) {
    container.append(renderMediaCard(item));
  }
  return container;
}

function renderDownloadCard(task: DownloadTask): HTMLElement {
  const pct = Math.round(task.progress * 100);
  const isActive = task.status === "queued" || task.status === "fetching" || task.status === "muxing" || task.status === "saving";

  const statusText =
    task.status === "fetching" && task.totalSegments
      ? `Fetching ${task.completedSegments ?? 0}/${task.totalSegments} segments`
      : task.status === "muxing"
        ? "Remuxing to MP4..."
        : task.status === "saving"
          ? "Saving file..."
          : task.status.toUpperCase();

  const fill = el("div", { className: "progress-fill" });
  fill.style.width = `${pct}%`;

  return el("div", { className: "card" }, [
    el("div", { className: "card-top" }, [
      el("div", { className: "card-meta" }, [
        el("div", { className: "card-title", text: task.filename, title: task.filename }),
        el("div", { className: "progress-meta" }, [
          el("span", { text: statusText }),
          el("span", { text: `${formatBytes(task.downloadedBytes) || "0 B"} · ${pct}%` }),
        ]),
      ]),
      isActive
        ? el("button", {
            className: "btn btn-danger",
            text: "Cancel",
            onClick: () => {
              void sendUiMessage({ type: "ui:cancelDownload", downloadId: task.id });
            },
          })
        : null,
    ]),
    el("div", { className: "progress-track" }, [fill]),
    task.error ? el("div", { className: "error-text", text: task.error }) : null,
  ]);
}

function renderDownloadsTab(): HTMLElement {
  const container = el("div", { className: "content" });

  const active = state.downloads.filter(
    (d) => d.status === "queued" || d.status === "fetching" || d.status === "muxing" || d.status === "saving",
  );

  if (active.length > 0) {
    container.append(el("div", { className: "section-heading" }, [el("span", { text: "Active" })]));
    for (const d of active) {
      container.append(renderDownloadCard(d));
    }
  }

  const historyHeading = el("div", { className: "section-heading" }, [
    el("span", { text: `History (${state.history.length})` }),
    state.history.length > 0
      ? el("button", {
          className: "btn btn-ghost",
          text: "Clear history",
          onClick: () => void sendUiMessage({ type: "ui:clearHistory" }).then(() => refreshState()),
        })
      : null,
  ]);
  container.append(historyHeading);

  if (state.history.length === 0 && active.length === 0) {
    container.append(
      el("div", { className: "empty" }, [
        el("div", { className: "empty-title", text: "No downloads yet" }),
        el("div", { text: "Completed and active downloads will show up here." }),
      ]),
    );
    return container;
  }

  for (const h of state.history) {
    const badgeClass = h.status === "completed" ? "badge file" : h.status === "cancelled" ? "badge warn" : "badge danger";
    const timeStr = new Date(h.completedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    container.append(
      el("div", { className: "card" }, [
        el("div", { className: "card-top" }, [
          el("div", { className: "card-meta" }, [
            el("div", { className: "card-title", text: h.filename, title: h.filename }),
            el("div", { className: "badges" }, [
              el("span", { className: badgeClass, text: h.status }),
              h.variantLabel ? el("span", { className: "badge", text: h.variantLabel }) : null,
              h.sizeBytes > 0 ? el("span", { className: "badge", text: formatBytes(h.sizeBytes) }) : null,
              el("span", { className: "badge", text: timeStr }),
            ]),
          ]),
          h.status === "completed" && h.chromeDownloadId !== undefined
            ? el("button", {
                className: "btn",
                text: "Show",
                title: "Reveal downloaded file in Finder",
                onClick: () => {
                  void sendUiMessage({
                    type: "ui:showDownload",
                    chromeDownloadId: h.chromeDownloadId!,
                  });
                },
              })
            : null,
        ]),
        h.error ? el("div", { className: "error-text", text: h.error }) : null,
      ]),
    );
  }

  return container;
}

function updateSetting(patch: UserSettingsPatch): void {
  void sendUiMessage<{ ok: boolean; settings: UserSettings }>({
    type: "ui:updateSettings",
    patch,
  }).then((res) => {
    if (res.ok) {
      state = { ...state, settings: res.settings };
      showToast("Saved");
    }
  });
}

function renderSettingsTab(): HTMLElement {
  const container = el("div", { className: "content" });

  // ---------- Video Controller (Speed + PiP) settings ----------
  container.append(
    el("div", { className: "section-heading" }, [el("span", { text: "Video Speed & PiP" })]),
  );

  const vcEnableCheck = document.createElement("input");
  vcEnableCheck.type = "checkbox";
  vcEnableCheck.checked = state.settings.videoController.enabled;
  vcEnableCheck.addEventListener("change", () => {
    updateSetting({ videoController: { enabled: vcEnableCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Enable Video Speed & PiP" }),
        el("div", { className: "setting-help", text: "Speed controls and Picture-in-Picture on HTML5 videos." }),
      ]),
      vcEnableCheck,
    ]),
  );

  const vcOverlayCheck = document.createElement("input");
  vcOverlayCheck.type = "checkbox";
  vcOverlayCheck.checked = state.settings.videoController.showOverlay;
  vcOverlayCheck.addEventListener("change", () => {
    updateSetting({ videoController: { showOverlay: vcOverlayCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Hover overlay on videos" }),
        el("div", { className: "setting-help", text: "Shows compact − 1.0× + PiP pill on hover." }),
      ]),
      vcOverlayCheck,
    ]),
  );

  const vcKeysCheck = document.createElement("input");
  vcKeysCheck.type = "checkbox";
  vcKeysCheck.checked = state.settings.videoController.keyboardShortcuts;
  vcKeysCheck.addEventListener("change", () => {
    updateSetting({ videoController: { keyboardShortcuts: vcKeysCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Video keyboard shortcuts" }),
        el("div", { className: "setting-help", text: "S slower · D faster · R reset · Z/X seek · V boost · P PiP" }),
      ]),
      vcKeysCheck,
    ]),
  );

  const vcRememberCheck = document.createElement("input");
  vcRememberCheck.type = "checkbox";
  vcRememberCheck.checked = state.settings.videoController.rememberPerHost;
  vcRememberCheck.addEventListener("change", () => {
    updateSetting({ videoController: { rememberPerHost: vcRememberCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Remember speed per site" }),
        el("div", { className: "setting-help", text: "Applies your last chosen speed automatically on each domain." }),
      ]),
      vcRememberCheck,
    ]),
  );

  const vcStepInput = document.createElement("input");
  vcStepInput.type = "number";
  vcStepInput.min = "0.05";
  vcStepInput.max = "2";
  vcStepInput.step = "0.05";
  vcStepInput.className = "text-input";
  vcStepInput.value = String(state.settings.videoController.speedStep);
  vcStepInput.addEventListener("change", () => {
    const val = Math.max(0.05, Math.min(2, Number.parseFloat(vcStepInput.value) || 0.25));
    updateSetting({ videoController: { speedStep: Math.round(val * 100) / 100 } });
  });
  container.append(
    el("div", { className: "setting-row" }, [
      el("label", { className: "setting-label", text: "Speed step increment" }),
      el("div", { className: "setting-help", text: "Default 0.25× per S / D press." }),
      vcStepInput,
    ]),
  );

  let vcHost = "";
  try {
    vcHost = state.tabUrl ? new URL(state.tabUrl).hostname : "";
  } catch {
    vcHost = "";
  }
  if (vcHost) {
    const vcMuteCheck = document.createElement("input");
    vcMuteCheck.type = "checkbox";
    vcMuteCheck.checked = state.settings.videoController.mutedHosts.includes(vcHost);
    vcMuteCheck.addEventListener("change", () => {
      const muted = vcMuteCheck.checked;
      const nextHosts = muted
        ? Array.from(new Set([...state.settings.videoController.mutedHosts, vcHost]))
        : state.settings.videoController.mutedHosts.filter((h) => h !== vcHost);
      updateSetting({ videoController: { mutedHosts: nextHosts } });
    });
    container.append(
      el("div", { className: "setting-row setting-row-inline" }, [
        el("div", {}, [
          el("div", { className: "setting-label", text: `Mute video overlay on ${vcHost}` }),
          el("div", { className: "setting-help", text: "Disables hover pill & S/D/R/P shortcuts on this domain." }),
        ]),
        vcMuteCheck,
      ]),
    );
  }

  // ---------- Smooth Auto-Scroll settings ----------
  container.append(
    el("div", { className: "section-heading" }, [el("span", { text: "Smooth Auto-Scroll" })]),
  );

  const scrollEnableCheck = document.createElement("input");
  scrollEnableCheck.type = "checkbox";
  scrollEnableCheck.checked = state.settings.autoScroll.enabled;
  scrollEnableCheck.addEventListener("change", () => {
    updateSetting({ autoScroll: { enabled: scrollEnableCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Enable Smooth Auto-Scroll" }),
        el("div", { className: "setting-help", text: "Toggle with Alt+Shift+S or from the toolbar strip." }),
      ]),
      scrollEnableCheck,
    ]),
  );

  const scrollPauseManualCheck = document.createElement("input");
  scrollPauseManualCheck.type = "checkbox";
  scrollPauseManualCheck.checked = state.settings.autoScroll.pauseOnManualScroll;
  scrollPauseManualCheck.addEventListener("change", () => {
    updateSetting({ autoScroll: { pauseOnManualScroll: scrollPauseManualCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Pause on manual wheel/touch" }),
        el("div", { className: "setting-help", text: "Immediately pauses when you scroll manually." }),
      ]),
      scrollPauseManualCheck,
    ]),
  );

  const scrollStopBottomCheck = document.createElement("input");
  scrollStopBottomCheck.type = "checkbox";
  scrollStopBottomCheck.checked = state.settings.autoScroll.stopAtBottom;
  scrollStopBottomCheck.addEventListener("change", () => {
    updateSetting({ autoScroll: { stopAtBottom: scrollStopBottomCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Auto-stop at bottom" }),
        el("div", { className: "setting-help", text: "Stops after 1.5s at page bottom (works with infinite scroll)." }),
      ]),
      scrollStopBottomCheck,
    ]),
  );

  const scrollDefaultInput = document.createElement("input");
  scrollDefaultInput.type = "number";
  scrollDefaultInput.min = String(MIN_SCROLL_SPEED);
  scrollDefaultInput.max = String(MAX_SCROLL_SPEED);
  scrollDefaultInput.className = "text-input";
  scrollDefaultInput.value = String(state.settings.autoScroll.defaultSpeed);
  scrollDefaultInput.addEventListener("change", () => {
    const val = Math.max(
      MIN_SCROLL_SPEED,
      Math.min(MAX_SCROLL_SPEED, Number.parseInt(scrollDefaultInput.value, 10) || 80),
    );
    updateSetting({ autoScroll: { defaultSpeed: val } });
  });
  container.append(
    el("div", { className: "setting-row" }, [
      el("label", { className: "setting-label", text: "Default scroll speed (px/sec)" }),
      el("div", { className: "setting-help", text: "40 = Slow reading · 80 = Normal · 280 = Fast." }),
      scrollDefaultInput,
    ]),
  );

  // ---------- Page Stepper settings ----------
  container.append(el("div", { className: "section-heading" }, [el("span", { text: "Page Stepper" })]));

  const pagerEnableCheck = document.createElement("input");
  pagerEnableCheck.type = "checkbox";
  pagerEnableCheck.checked = state.settings.pager.enabled;
  pagerEnableCheck.addEventListener("change", () => {
    updateSetting({ pager: { enabled: pagerEnableCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Enable Page Stepper" }),
        el("div", { className: "setting-help", text: "Detect ?page=N, /page/N, and page-1 links." }),
      ]),
      pagerEnableCheck,
    ]),
  );

  const floatCheck = document.createElement("input");
  floatCheck.type = "checkbox";
  floatCheck.checked = state.settings.pager.showFloatingBar;
  floatCheck.addEventListener("change", () => {
    updateSetting({ pager: { showFloatingBar: floatCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Floating ‹ › pill on page" }),
        el("div", { className: "setting-help", text: "Draggable bottom-right pager control." }),
      ]),
      floatCheck,
    ]),
  );

  const altArrowCheck = document.createElement("input");
  altArrowCheck.type = "checkbox";
  altArrowCheck.checked = state.settings.pager.altArrowShortcuts;
  altArrowCheck.addEventListener("change", () => {
    updateSetting({ pager: { altArrowShortcuts: altArrowCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Alt + ← / → shortcuts" }),
        el("div", { className: "setting-help", text: "Move between pages from the keyboard." }),
      ]),
      altArrowCheck,
    ]),
  );

  const plainArrowCheck = document.createElement("input");
  plainArrowCheck.type = "checkbox";
  plainArrowCheck.checked = state.settings.pager.plainArrowShortcuts;
  plainArrowCheck.addEventListener("change", () => {
    updateSetting({ pager: { plainArrowShortcuts: plainArrowCheck.checked } });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Plain ← / → shortcuts" }),
        el("div", { className: "setting-help", text: "Step pages with bare arrow keys (outside inputs)." }),
      ]),
      plainArrowCheck,
    ]),
  );

  const stepInput = document.createElement("input");
  stepInput.type = "number";
  stepInput.min = "1";
  stepInput.max = "50";
  stepInput.className = "text-input";
  stepInput.value = String(state.settings.pager.stepSize);
  stepInput.addEventListener("change", () => {
    const stepSize = Math.max(1, Math.min(50, Number.parseInt(stepInput.value, 10) || 1));
    updateSetting({ pager: { stepSize } });
  });
  container.append(
    el("div", { className: "setting-row" }, [
      el("label", { className: "setting-label", text: "Page step size" }),
      el("div", { className: "setting-help", text: "How many pages ‹ / › moves per click (default 1)." }),
      stepInput,
    ]),
  );

  let currentHost = "";
  try {
    currentHost = state.tabUrl ? new URL(state.tabUrl).hostname : "";
  } catch {
    currentHost = "";
  }
  if (currentHost) {
    const muteCheck = document.createElement("input");
    muteCheck.type = "checkbox";
    muteCheck.checked = state.settings.pager.mutedHosts.includes(currentHost);
    muteCheck.addEventListener("change", () => {
      const muted = muteCheck.checked;
      const nextHosts = muted
        ? Array.from(new Set([...state.settings.pager.mutedHosts, currentHost]))
        : state.settings.pager.mutedHosts.filter((h) => h !== currentHost);
      updateSetting({ pager: { mutedHosts: nextHosts } });
    });
    container.append(
      el("div", { className: "setting-row setting-row-inline" }, [
        el("div", {}, [
          el("div", { className: "setting-label", text: `Hide floating pill on ${currentHost}` }),
          el("div", { className: "setting-help", text: "Mute Page Stepper overlay for this domain." }),
        ]),
        muteCheck,
      ]),
    );
  }

  // ---------- Media Grabber settings ----------
  container.append(el("div", { className: "section-heading" }, [el("span", { text: "Media Grabber" })]));

  // Filename template
  const tplInput = document.createElement("input");
  tplInput.type = "text";
  tplInput.className = "text-input";
  tplInput.value = state.settings.filenameTemplate;
  tplInput.addEventListener("change", () => {
    updateSetting({ filenameTemplate: tplInput.value.trim() || DEFAULT_SETTINGS.filenameTemplate });
  });
  container.append(
    el("div", { className: "setting-row" }, [
      el("label", { className: "setting-label", text: "Filename template" }),
      el("div", { className: "setting-help", text: "Tokens: {title}, {quality}, {host}, {date}" }),
      tplInput,
    ]),
  );

  // Concurrency
  const concInput = document.createElement("input");
  concInput.type = "number";
  concInput.min = "1";
  concInput.max = "16";
  concInput.className = "text-input";
  concInput.value = String(state.settings.concurrency);
  concInput.addEventListener("change", () => {
    const val = Math.max(1, Math.min(16, Number.parseInt(concInput.value, 10) || 6));
    updateSetting({ concurrency: val });
  });
  container.append(
    el("div", { className: "setting-row" }, [
      el("label", { className: "setting-label", text: "Parallel segment downloads (1–16)" }),
      el("div", { className: "setting-help", text: "Higher values speed up HLS/DASH fetches." }),
      concInput,
    ]),
  );

  // Min progressive file size
  const minKbInput = document.createElement("input");
  minKbInput.type = "number";
  minKbInput.min = "0";
  minKbInput.max = "50000";
  minKbInput.className = "text-input";
  minKbInput.value = String(Math.round(state.settings.minProgressiveBytes / 1024));
  minKbInput.addEventListener("change", () => {
    const kb = Math.max(0, Number.parseInt(minKbInput.value, 10) || 0);
    updateSetting({ minProgressiveBytes: kb * 1024 });
  });
  container.append(
    el("div", { className: "setting-row" }, [
      el("label", { className: "setting-label", text: "Minimum direct file size (KB)" }),
      el("div", { className: "setting-help", text: "Skips tiny UI animations, ads, and probe chunks." }),
      minKbInput,
    ]),
  );

  // Remux HLS TS -> MP4
  const remuxCheck = document.createElement("input");
  remuxCheck.type = "checkbox";
  remuxCheck.checked = state.settings.preferMp4Remux;
  remuxCheck.addEventListener("change", () => {
    updateSetting({ preferMp4Remux: remuxCheck.checked });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Remux HLS (.ts) to MP4" }),
        el("div", { className: "setting-help", text: "Converts MPEG-TS streams to native .mp4 cleanly." }),
      ]),
      remuxCheck,
    ]),
  );

  // Side panel mode
  const sideCheck = document.createElement("input");
  sideCheck.type = "checkbox";
  sideCheck.checked = state.settings.openInSidePanel;
  sideCheck.addEventListener("change", () => {
    updateSetting({ openInSidePanel: sideCheck.checked });
  });
  container.append(
    el("div", { className: "setting-row setting-row-inline" }, [
      el("div", {}, [
        el("div", { className: "setting-label", text: "Open toolbar click in Side Panel" }),
        el("div", { className: "setting-help", text: "Keeps SurfKit docked beside the video." }),
      ]),
      sideCheck,
    ]),
  );

  return container;
}

function render(): void {
  const root = document.getElementById("app");
  if (!root) return;

  const activeDownloadCount = state.downloads.filter(
    (d) => d.status === "queued" || d.status === "fetching" || d.status === "muxing" || d.status === "saving",
  ).length;

  const logo = document.createElement("img");
  logo.src = "../icons/icon-48.png";
  logo.alt = "SurfKit";

  const header = el("header", { className: "header" }, [
    el("div", { className: "brand" }, [logo, el("span", { text: "SurfKit" })]),
    el("div", { className: "header-actions" }, [
      el("button", {
        className: "btn btn-ghost",
        text: "Rescan",
        onClick: () => {
          if (currentTabId >= 0) {
            void sendUiMessage({ type: "ui:rescanTab", tabId: currentTabId }).then(() =>
              showToast("Rescanned page"),
            );
          }
        },
      }),
      el("button", {
        className: "btn btn-ghost",
        text: "Clear",
        onClick: () => {
          if (currentTabId >= 0) {
            void sendUiMessage({ type: "ui:clearTabMedia", tabId: currentTabId }).then(() =>
              refreshState(),
            );
          }
        },
      }),
    ]),
  ]);

  const tabBar = el("nav", { className: "tabs" }, [
    el(
      "button",
      {
        className: `tab-btn${activeTab === "media" ? " active" : ""}`,
        onClick: () => {
          activeTab = "media";
          render();
        },
      },
      [
        "Media",
        state.media.length > 0
          ? el("span", { className: "pill-count", text: String(state.media.length) })
          : null,
      ],
    ),
    el(
      "button",
      {
        className: `tab-btn${activeTab === "downloads" ? " active" : ""}`,
        onClick: () => {
          activeTab = "downloads";
          render();
        },
      },
      [
        "Downloads",
        activeDownloadCount > 0
          ? el("span", { className: "pill-count", text: String(activeDownloadCount) })
          : null,
      ],
    ),
    el("button", {
      className: `tab-btn${activeTab === "settings" ? " active" : ""}`,
      text: "Settings",
      onClick: () => {
        activeTab = "settings";
        render();
      },
    }),
  ]);

  const body =
    activeTab === "media"
      ? renderMediaTab()
      : activeTab === "downloads"
        ? renderDownloadsTab()
        : renderSettingsTab();

  const activeTabInfo = (() => {
    if (!state.tabTitle && !state.tabUrl) return null;
    let host = "";
    try {
      host = state.tabUrl ? new URL(state.tabUrl).hostname : "";
    } catch {
      host = state.tabUrl;
    }
    const fav = state.tabFavIconUrl
      ? (() => {
          const img = document.createElement("img");
          img.className = "tab-favicon";
          img.src = state.tabFavIconUrl;
          img.alt = "";
          img.addEventListener("error", () => img.remove());
          return img;
        })()
      : null;

    return el("div", { className: "tab-bar-info" }, [
      fav,
      el("div", { className: "tab-title-wrap" }, [
        el("div", {
          className: "tab-title-text",
          text: state.tabTitle || host || "Active Tab",
          title: state.tabTitle,
        }),
        host ? el("div", { className: "tab-host-text", text: host, title: state.tabUrl }) : null,
      ]),
      state.tabTitle
        ? el("button", {
            className: "btn btn-ghost",
            text: "Copy",
            title: "Copy current tab title",
            onClick: () => void copyText(state.tabTitle, "tab title"),
          })
        : null,
    ]);
  })();

  const pagerStrip = (() => {
    const ps = state.pagerState;
    if (!ps || !state.settings.pager.enabled) return null;

    const prevBtn = el("button", {
      className: "btn pager-step-btn",
      text: "‹",
      title: `Previous page (-${state.settings.pager.stepSize})`,
      disabled: !canStepPrev(ps),
      onClick: () => {
        if (currentTabId >= 0) {
          void sendUiMessage({
            type: "ui:stepPage",
            tabId: currentTabId,
            delta: -state.settings.pager.stepSize,
          }).then(() => setTimeout(() => void refreshState(), 250));
        }
      },
    });

    const nextBtn = el("button", {
      className: "btn pager-step-btn",
      text: "›",
      title: `Next page (+${state.settings.pager.stepSize})`,
      disabled: !canStepNext(ps),
      onClick: () => {
        if (currentTabId >= 0) {
          void sendUiMessage({
            type: "ui:stepPage",
            tabId: currentTabId,
            delta: state.settings.pager.stepSize,
          }).then(() => setTimeout(() => void refreshState(), 250));
        }
      },
    });

    const controls = el("div", { className: "pager-strip-controls" }, [prevBtn]);

    if (ps.kind !== "rel") {
      const pageInput = document.createElement("input");
      pageInput.type = "number";
      pageInput.min = String(ps.minPage);
      pageInput.className = "pager-page-input";
      pageInput.value = String(ps.page);

      const jump = (): void => {
        const target = Number.parseInt(pageInput.value, 10);
        if (currentTabId >= 0 && Number.isFinite(target) && target >= 1) {
          void sendUiMessage({
            type: "ui:jumpPage",
            tabId: currentTabId,
            page: target,
          }).then(() => setTimeout(() => void refreshState(), 250));
        }
      };

      pageInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") jump();
      });

      const goBtn = el("button", {
        className: "btn btn-ghost",
        text: "Go",
        onClick: jump,
      });
      controls.append(pageInput, goBtn);
    }

    controls.append(nextBtn);

    return el("div", { className: "pager-strip" }, [
      el("div", { className: "pager-strip-left" }, [
        el("span", { className: "badge hls", text: "PAGER" }),
        el("span", { className: "badge", text: ps.label }),
      ]),
      controls,
    ]);
  })();

  const videoStrip = (() => {
    const vs = state.videoState;
    if (!vs?.hasVideo || !state.settings.videoController.enabled) return null;

    const slowerBtn = el("button", {
      className: "btn pager-step-btn",
      text: "−",
      title: `Slower (-${state.settings.videoController.speedStep}×)`,
      onClick: () => {
        if (currentTabId >= 0) {
          void sendUiMessage({
            type: "ui:videoStepRate",
            tabId: currentTabId,
            delta: -state.settings.videoController.speedStep,
          }).then(() => void refreshState());
        }
      },
    });

    const fasterBtn = el("button", {
      className: "btn pager-step-btn",
      text: "+",
      title: `Faster (+${state.settings.videoController.speedStep}×)`,
      onClick: () => {
        if (currentTabId >= 0) {
          void sendUiMessage({
            type: "ui:videoStepRate",
            tabId: currentTabId,
            delta: state.settings.videoController.speedStep,
          }).then(() => void refreshState());
        }
      },
    });

    const pipBtn = vs.pipSupported
      ? el("button", {
          className: vs.pipActive ? "btn btn-primary" : "btn",
          text: vs.pipActive ? "Exit PiP" : "PiP",
          title: "Toggle Picture-in-Picture",
          onClick: () => {
            if (currentTabId >= 0) {
              void sendUiMessage({
                type: "ui:videoTogglePip",
                tabId: currentTabId,
              }).then(() => void refreshState());
            }
          },
        })
      : null;

    const presetBtns = SPEED_PRESETS.map((rate) => {
      const isActive = Math.abs(vs.playbackRate - rate) < 0.01;
      return el("button", {
        className: isActive ? "btn preset-btn active" : "btn preset-btn",
        text: `${rate}×`,
        onClick: () => {
          if (currentTabId >= 0) {
            void sendUiMessage({
              type: "ui:videoSetRate",
              tabId: currentTabId,
              rate,
            }).then(() => void refreshState());
          }
        },
      });
    });

    const boostSlider = document.createElement("input");
    boostSlider.type = "range";
    boostSlider.className = "range-slider";
    boostSlider.min = String(MIN_VOLUME_BOOST);
    boostSlider.max = String(MAX_VOLUME_BOOST);
    boostSlider.step = "10";
    boostSlider.value = String(vs.volumeBoost);
    const boostReadout = el("span", {
      className: "rate-pill",
      text: `${vs.volumeBoost}%`,
    });
    boostSlider.addEventListener("input", () => {
      boostReadout.textContent = `${boostSlider.value}%`;
    });
    boostSlider.addEventListener("change", () => {
      if (currentTabId >= 0) {
        void sendUiMessage({
          type: "ui:videoSetBoost",
          tabId: currentTabId,
          percent: Number.parseInt(boostSlider.value, 10) || 100,
        }).then(() => void refreshState());
      }
    });

    const boostPresetBtns = VOLUME_BOOST_PRESETS.map((pct) =>
      el("button", {
        className: vs.volumeBoost === pct ? "btn preset-btn active" : "btn preset-btn",
        text: `${pct}%`,
        onClick: () => {
          if (currentTabId >= 0) {
            void sendUiMessage({
              type: "ui:videoSetBoost",
              tabId: currentTabId,
              percent: pct,
            }).then(() => void refreshState());
          }
        },
      }),
    );

    return el("div", { className: "video-strip" }, [
      el("div", { className: "video-strip-top" }, [
        el("div", { className: "pager-strip-left" }, [
          el("span", { className: "badge file", text: "VIDEO" }),
          el("span", { className: "rate-pill", text: formatPlaybackRate(vs.playbackRate) }),
        ]),
        el("div", { className: "pager-strip-controls" }, [slowerBtn, fasterBtn, pipBtn]),
      ]),
      el("div", { className: "video-strip-presets" }, presetBtns),
      el("div", { className: "boost-row" }, [
        el("span", { className: "badge warn", text: "VOL" }),
        boostSlider,
        boostReadout,
        ...boostPresetBtns,
      ]),
    ]);
  })();

  const scrollStrip = (() => {
    if (!state.settings.autoScroll.enabled) return null;
    const sc = state.scrollState;

    const toggleBtn = el("button", {
      className: sc.active && !sc.paused ? "btn btn-danger" : "btn btn-primary",
      text: sc.active && !sc.paused ? "Stop" : sc.active && sc.paused ? "Resume" : "Scroll",
      onClick: () => {
        if (currentTabId >= 0) {
          void sendUiMessage({
            type: "ui:scrollToggle",
            tabId: currentTabId,
            speed: sc.speed,
          }).then(() => void refreshState());
        }
      },
    });

    const slider = document.createElement("input");
    slider.type = "range";
    slider.className = "range-slider";
    slider.min = String(MIN_SCROLL_SPEED);
    slider.max = String(MAX_SCROLL_SPEED);
    slider.step = "10";
    slider.value = String(sc.speed);
    const speedLabel = el("span", {
      className: "scroll-speed-pill",
      text: `${sc.speed} px/s`,
    });
    slider.addEventListener("input", () => {
      speedLabel.textContent = `${slider.value} px/s`;
    });
    slider.addEventListener("change", () => {
      if (currentTabId >= 0) {
        void sendUiMessage({
          type: "ui:scrollSetSpeed",
          tabId: currentTabId,
          speed: Number.parseInt(slider.value, 10) || 80,
        }).then(() => void refreshState());
      }
    });

    const presetBtns = SCROLL_PRESETS.map((p) =>
      el("button", {
        className: Math.abs(sc.speed - p.pxPerSec) < 5 ? "btn preset-btn active" : "btn preset-btn",
        text: p.label,
        onClick: () => {
          if (currentTabId >= 0) {
            void sendUiMessage({
              type: "ui:scrollSetSpeed",
              tabId: currentTabId,
              speed: p.pxPerSec,
            }).then(() => void refreshState());
          }
        },
      }),
    );

    return el("div", { className: "scroll-strip" }, [
      el("div", { className: "video-strip-top" }, [
        el("div", { className: "pager-strip-left" }, [
          el("span", { className: "badge dash", text: "SCROLL" }),
          speedLabel,
        ]),
        el("div", { className: "pager-strip-controls" }, [toggleBtn]),
      ]),
      el("div", { className: "boost-row" }, [slider]),
      el("div", { className: "video-strip-presets" }, presetBtns),
    ]);
  })();

  const shell = el("div", { className: "shell" }, [
    header,
    activeTabInfo,
    videoStrip,
    pagerStrip,
    scrollStrip,
    tabBar,
    body,
    toastMessage ? el("div", { className: "toast", text: toastMessage }) : null,
  ]);

  root.replaceChildren(shell);
}

// Listen for real-time updates from the service worker
chrome.runtime.onMessage.addListener((raw: unknown) => {
  if (
    typeof raw === "object" &&
    raw !== null &&
    (raw as { type?: unknown }).type === "service:stateUpdated"
  ) {
    const tabId = (raw as { tabId?: number }).tabId;
    if (tabId === undefined || tabId === currentTabId) {
      void refreshState();
    }
  }
});

// Keep side panel synced when user switches tabs
chrome.tabs.onActivated.addListener(() => {
  void refreshState();
});

void refreshState();
