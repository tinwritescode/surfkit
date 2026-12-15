import {
  DEFAULT_SETTINGS,
  type AutoScrollState,
  type ContentToServiceMessage,
  type DetectedDomMedia,
  type DownloadHistoryEntry,
  type DownloadTask,
  type HeaderPair,
  type MediaItem,
  type OffscreenToServiceMessage,
  type PaginationState,
  type ServiceBroadcastMessage,
  type ServiceToContentPagerMessage,
  type ServiceToContentScrollMessage,
  type ServiceToContentVideoMessage,
  type ServiceToOffscreenMessage,
  type TabPanelState,
  type UiToServiceMessage,
  type UserSettings,
  type UserSettingsPatch,
  type VideoControlState,
} from "../shared/types.ts";
import { filterReplayHeaders } from "../shared/headers.ts";
import { buildDownloadFilename } from "../shared/filename.ts";
import { buildPageUrl, detectPaginationFromUrl, stepPageUrl } from "../shared/pagination.ts";
import { loadUserSettings, saveUserSettingsPatch } from "../shared/settings-storage.ts";
import { classifyNetworkMedia } from "../parsers/media-classifier.ts";
import { parseHlsPlaylist } from "../parsers/hls.ts";
import { parseDashManifest } from "../parsers/dash.ts";
import { RequestHeaderCache } from "./header-cache.ts";
import { attachDownloadHeaderRules, removeDownloadHeaderRules } from "./dnr-headers.ts";
import { cleanTabTitle, TabMediaStore, type SerializedTabStore } from "./tab-store.ts";

const HISTORY_KEY = "surfkit_history_v1";
const LEGACY_HISTORY_KEY = "vidgrab_history_v1";
const SESSION_TAB_STORE_KEY = "surfkit_session_tabs_v1";
const MAX_HISTORY = 100;
const OFFSCREEN_IDLE_CLOSE_MS = 30_000;

const headerCache = new RequestHeaderCache();
const tabStore = new TabMediaStore();
const pagerByTab = new Map<number, PaginationState | null>();
const videoFrameByTab = new Map<number, { readonly frameId: number; readonly state: VideoControlState }>();
const scrollByTab = new Map<number, AutoScrollState>();

const downloads = new Map<string, DownloadTask>();
const downloadDnrRules = new Map<string, number[]>();
const downloadHeaders = new Map<string, readonly HeaderPair[]>();
const chromeDownloadToBlob = new Map<number, { readonly downloadId: string; readonly blobUrl: string }>();

let settings: UserSettings = { ...DEFAULT_SETTINGS };
let history: DownloadHistoryEntry[] = [];
let offscreenCreatePromise: Promise<void> | null = null;
let offscreenIdleTimer: ReturnType<typeof setTimeout> | undefined;
let sessionSaveTimer: ReturnType<typeof setTimeout> | undefined;

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

const initPromise: Promise<void> = (async () => {
  try {
    const [loadedSettings, localData, sessionData] = await Promise.all([
      loadUserSettings(),
      chrome.storage.local.get([HISTORY_KEY, LEGACY_HISTORY_KEY]),
      chrome.storage.session?.get([SESSION_TAB_STORE_KEY]).catch(() => ({})),
    ]);
    settings = loadedSettings;
    const savedHistory = (localData[HISTORY_KEY] ?? localData[LEGACY_HISTORY_KEY]) as
      | DownloadHistoryEntry[]
      | undefined;
    if (Array.isArray(savedHistory)) {
      history = savedHistory.slice(0, MAX_HISTORY);
    }
    const savedTabs = (sessionData as Record<string, unknown>)?.[SESSION_TAB_STORE_KEY] as
      | SerializedTabStore
      | undefined;
    tabStore.hydrate(savedTabs);
    await applySidePanelBehavior(settings.openInSidePanel);
  } catch {
    // storage may be temporarily unavailable
  }
})();

function scheduleSessionPersist(): void {
  if (!chrome.storage.session) return;
  if (sessionSaveTimer !== undefined) return;
  sessionSaveTimer = setTimeout(() => {
    sessionSaveTimer = undefined;
    void chrome.storage.session
      .set({ [SESSION_TAB_STORE_KEY]: tabStore.serialize() })
      .catch(() => {
        // ignore session quota errors
      });
  }, 250);
}

async function saveSettings(patch: UserSettingsPatch): Promise<UserSettings> {
  await initPromise;
  settings = await saveUserSettingsPatch(patch);
  if (patch.openInSidePanel !== undefined) {
    await applySidePanelBehavior(settings.openInSidePanel);
  }
  broadcastUpdate();
  return settings;
}

async function applySidePanelBehavior(openInSidePanel: boolean): Promise<void> {
  try {
    if (chrome.sidePanel?.setPanelBehavior) {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: openInSidePanel });
    }
  } catch {
    // older Chromium builds may ignore
  }
}

async function appendHistory(entry: DownloadHistoryEntry): Promise<void> {
  history = [entry, ...history.filter((h) => h.id !== entry.id)].slice(0, MAX_HISTORY);
  try {
    await chrome.storage.local.set({ [HISTORY_KEY]: history });
  } catch {
    // ignore quota errors
  }
}

function broadcastUpdate(tabId?: number): void {
  const msg: ServiceBroadcastMessage = { type: "service:stateUpdated", tabId };
  void chrome.runtime.sendMessage(msg).catch(() => {
    // no UI popup/sidepanel open
  });
}

async function updateBadge(tabId: number): Promise<void> {
  if (tabId < 0) return;
  const count = tabStore.count(tabId);
  try {
    if (count > 0) {
      await chrome.action.setBadgeText({ tabId, text: String(count) });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#10b981" });
      return;
    }
    const pagerState = settings.pager.enabled ? (pagerByTab.get(tabId) ?? null) : null;
    if (pagerState) {
      const label = pagerState.kind === "rel" ? "↔" : `P${pagerState.page}`;
      await chrome.action.setBadgeText({ tabId, text: label });
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#6366f1" });
      return;
    }
    await chrome.action.setBadgeText({ tabId, text: "" });
  } catch {
    // tab may already be closed
  }
}

async function resolveTabPagerState(tabId: number, fallbackUrl: string): Promise<PaginationState | null> {
  if (!settings.pager.enabled) return null;
  const cached = pagerByTab.get(tabId);
  if (cached) return cached;
  const fromUrl = detectPaginationFromUrl(fallbackUrl);
  if (fromUrl) {
    pagerByTab.set(tabId, fromUrl);
    return fromUrl;
  }
  return null;
}

async function stepTabPage(tabId: number, delta: number): Promise<boolean> {
  if (!settings.pager.enabled || tabId < 0) return false;
  try {
    const res = (await chrome.tabs.sendMessage(tabId, {
      type: "pager:step",
      delta,
    } satisfies ServiceToContentPagerMessage)) as { ok?: boolean } | undefined;
    if (res?.ok) return true;
  } catch {
    // fallback to tabs.update below
  }
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url) return false;
    const state = (await resolveTabPagerState(tabId, tab.url)) ?? detectPaginationFromUrl(tab.url);
    if (!state) return false;
    const targetUrl = stepPageUrl(tab.url, state, delta);
    if (!targetUrl) return false;
    await chrome.tabs.update(tabId, { url: targetUrl });
    return true;
  } catch {
    return false;
  }
}

async function sendToVideoFrame(
  tabId: number,
  msg: ServiceToContentVideoMessage,
): Promise<{ ok: boolean; state?: VideoControlState }> {
  if (tabId < 0) return { ok: false };
  const known = videoFrameByTab.get(tabId);
  const frameIds = known ? [known.frameId, 0] : [0];
  const tried = new Set<number>();

  for (const frameId of frameIds) {
    if (tried.has(frameId)) continue;
    tried.add(frameId);
    try {
      const res = (await chrome.tabs.sendMessage(tabId, msg, { frameId })) as
        | { ok?: boolean; state?: VideoControlState }
        | undefined;
      if (res?.ok) {
        if (res.state) {
          videoFrameByTab.set(tabId, { frameId, state: res.state });
          broadcastUpdate(tabId);
        }
        return { ok: true, state: res.state };
      }
    } catch {
      // frame may have navigated or closed
    }
  }
  return { ok: false };
}

async function resolveTabVideoState(tabId: number): Promise<VideoControlState | null> {
  if (!settings.videoController.enabled || tabId < 0) return null;
  const cached = videoFrameByTab.get(tabId);
  if (cached?.state.hasVideo) return cached.state;
  try {
    const state = (await chrome.tabs.sendMessage(
      tabId,
      { type: "video:getState" } satisfies ServiceToContentVideoMessage,
      { frameId: cached?.frameId ?? 0 },
    )) as VideoControlState | undefined;
    if (state?.hasVideo) {
      videoFrameByTab.set(tabId, { frameId: cached?.frameId ?? 0, state });
      return state;
    }
  } catch {
    // content script unavailable on internal browser pages
  }
  return cached?.state.hasVideo ? cached.state : null;
}

async function resolveTabScrollState(tabId: number): Promise<AutoScrollState> {
  const fallback: AutoScrollState = {
    active: false,
    paused: false,
    speed: settings.autoScroll.defaultSpeed,
  };
  if (tabId < 0) return fallback;
  const cached = scrollByTab.get(tabId);
  if (cached) return cached;
  try {
    const state = (await chrome.tabs.sendMessage(
      tabId,
      { type: "scroll:getState" } satisfies ServiceToContentScrollMessage,
      { frameId: 0 },
    )) as AutoScrollState | undefined;
    if (state) {
      scrollByTab.set(tabId, state);
      return state;
    }
  } catch {
    // content script unavailable on internal browser pages
  }
  return fallback;
}

async function sendToScrollFrame(
  tabId: number,
  msg: ServiceToContentScrollMessage,
): Promise<{ ok: boolean; state?: AutoScrollState }> {
  if (tabId < 0) return { ok: false };
  try {
    const res = (await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 })) as
      | { ok?: boolean; state?: AutoScrollState }
      | undefined;
    if (res?.state) {
      scrollByTab.set(tabId, res.state);
      broadcastUpdate(tabId);
    }
    return { ok: Boolean(res?.ok), state: res?.state };
  } catch {
    return { ok: false };
  }
}

async function jumpTabPage(tabId: number, page: number): Promise<boolean> {
  if (!settings.pager.enabled || tabId < 0) return false;
  try {
    const res = (await chrome.tabs.sendMessage(tabId, {
      type: "pager:jump",
      page,
    } satisfies ServiceToContentPagerMessage)) as { ok?: boolean } | undefined;
    if (res?.ok) return true;
  } catch {
    // fallback to tabs.update below
  }
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url) return false;
    const state = (await resolveTabPagerState(tabId, tab.url)) ?? detectPaginationFromUrl(tab.url);
    if (!state) return false;
    const targetUrl = buildPageUrl(tab.url, state, page);
    if (!targetUrl) return false;
    await chrome.tabs.update(tabId, { url: targetUrl });
    return true;
  } catch {
    return false;
  }
}

function cancelOffscreenIdleClose(): void {
  if (offscreenIdleTimer !== undefined) {
    clearTimeout(offscreenIdleTimer);
    offscreenIdleTimer = undefined;
  }
}

function scheduleOffscreenIdleClose(): void {
  cancelOffscreenIdleClose();
  const hasActiveDownloads = Array.from(downloads.values()).some(
    (d) =>
      d.status === "queued" ||
      d.status === "fetching" ||
      d.status === "muxing" ||
      d.status === "saving",
  );
  if (hasActiveDownloads || chromeDownloadToBlob.size > 0) return;

  offscreenIdleTimer = setTimeout(() => {
    offscreenIdleTimer = undefined;
    const stillBusy =
      chromeDownloadToBlob.size > 0 ||
      Array.from(downloads.values()).some(
        (d) =>
          d.status === "queued" ||
          d.status === "fetching" ||
          d.status === "muxing" ||
          d.status === "saving",
      );
    if (!stillBusy) {
      void chrome.offscreen.closeDocument().catch(() => {});
    }
  }, OFFSCREEN_IDLE_CLOSE_MS);
}

async function ensureOffscreenDocument(): Promise<void> {
  cancelOffscreenIdleClose();
  const offscreenUrl = chrome.runtime.getURL("offscreen/offscreen.html");
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [offscreenUrl],
  });
  if (contexts.length > 0) return;

  if (!offscreenCreatePromise) {
    offscreenCreatePromise = chrome.offscreen
      .createDocument({
        url: offscreenUrl,
        reasons: [chrome.offscreen.Reason.BLOBS, chrome.offscreen.Reason.WORKERS],
        justification: "Download, decrypt, and transmux HLS/DASH media streams into local files.",
      })
      .finally(() => {
        offscreenCreatePromise = null;
      });
  }
  await offscreenCreatePromise;
}

/**
 * Always resolves the live browser tab's title/URL first (never trusting stale or iframe metadata),
 * enriched with any top-frame og:image thumbnail captured by our content script.
 */
async function getLiveTabInfo(tabId: number): Promise<{
  readonly title: string;
  readonly pageUrl: string;
  readonly thumbnailUrl?: string;
  readonly favIconUrl?: string;
}> {
  const cachedMeta = tabStore.getPageMeta(tabId);
  try {
    const tab = await chrome.tabs.get(tabId);
    const liveTitle = cleanTabTitle(tab.title);
    const title = liveTitle || cachedMeta?.title || "Untitled video";
    const pageUrl = tab.url || cachedMeta?.pageUrl || "";
    return {
      title,
      pageUrl,
      thumbnailUrl: cachedMeta?.thumbnailUrl,
      favIconUrl: tab.favIconUrl,
    };
  } catch {
    return {
      title: cachedMeta?.title || "Untitled video",
      pageUrl: cachedMeta?.pageUrl || "",
      thumbnailUrl: cachedMeta?.thumbnailUrl,
    };
  }
}

async function fetchManifestWithHeaders(url: string, headers: readonly HeaderPair[]): Promise<string | null> {
  const ruleIds = await attachDownloadHeaderRules({ urls: [url], headers });
  try {
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    await removeDownloadHeaderRules(ruleIds);
  }
}

async function registerHls(params: {
  readonly tabId: number;
  readonly url: string;
  readonly headers: readonly HeaderPair[];
  readonly mimeType: string;
  readonly source: MediaItem["source"];
  readonly titleHint?: string;
  readonly thumbnailHint?: string;
  readonly durationHint?: number;
}): Promise<void> {
  await initPromise;
  const meta = await getLiveTabInfo(params.tabId);
  const text = await fetchManifestWithHeaders(params.url, params.headers);
  const parsed = text ? parseHlsPlaylist(text, params.url) : null;

  if (parsed?.kind === "media" && parsed.isSubtitleOnly) {
    return;
  }

  const explicitTitle = cleanTabTitle(params.titleHint);
  const titleFromTab = !explicitTitle;
  const title = explicitTitle || meta.title;

  let item: MediaItem;
  if (parsed?.kind === "master") {
    item = {
      id: uid("hls"),
      kind: "hls",
      tabId: params.tabId,
      url: params.url,
      title,
      titleFromTab,
      pageUrl: meta.pageUrl,
      thumbnailUrl: params.thumbnailHint ?? meta.thumbnailUrl,
      mimeType: params.mimeType,
      durationSec: params.durationHint,
      headers: params.headers,
      detectedAt: Date.now(),
      source: params.source,
      isMaster: true,
      isLive: false,
      encrypted: false,
      variants: parsed.variants,
    };
  } else {
    item = {
      id: uid("hls"),
      kind: "hls",
      tabId: params.tabId,
      url: params.url,
      title,
      titleFromTab,
      pageUrl: meta.pageUrl,
      thumbnailUrl: params.thumbnailHint ?? meta.thumbnailUrl,
      mimeType: params.mimeType,
      durationSec: parsed?.totalDuration || params.durationHint,
      headers: params.headers,
      detectedAt: Date.now(),
      source: params.source,
      isMaster: false,
      isLive: parsed?.isLive ?? false,
      encrypted: parsed?.encrypted ?? false,
      variants: [
        {
          id: "hls-direct",
          label: parsed?.isLive ? "HLS Live" : "HLS Stream",
          url: params.url,
        },
      ],
    };
  }

  if (tabStore.addMedia(params.tabId, item)) {
    scheduleSessionPersist();
    await updateBadge(params.tabId);
    broadcastUpdate(params.tabId);
  }
}

async function registerDash(params: {
  readonly tabId: number;
  readonly url: string;
  readonly headers: readonly HeaderPair[];
  readonly mimeType: string;
  readonly source: MediaItem["source"];
  readonly titleHint?: string;
  readonly thumbnailHint?: string;
  readonly durationHint?: number;
}): Promise<void> {
  await initPromise;
  const meta = await getLiveTabInfo(params.tabId);
  const xml = await fetchManifestWithHeaders(params.url, params.headers);
  const parsed = xml ? parseDashManifest(xml, params.url) : null;

  const explicitTitle = cleanTabTitle(params.titleHint);
  const titleFromTab = !explicitTitle;

  const item: MediaItem = {
    id: uid("dash"),
    kind: "dash",
    tabId: params.tabId,
    url: params.url,
    title: explicitTitle || meta.title,
    titleFromTab,
    pageUrl: meta.pageUrl,
    thumbnailUrl: params.thumbnailHint ?? meta.thumbnailUrl,
    mimeType: params.mimeType,
    durationSec: parsed?.durationSec ?? params.durationHint,
    headers: params.headers,
    detectedAt: Date.now(),
    source: params.source,
    isLive: parsed?.isLive ?? false,
    drmProtected: parsed?.drmProtected ?? false,
    variants: parsed?.variants ?? [],
  };

  if (tabStore.addMedia(params.tabId, item)) {
    scheduleSessionPersist();
    await updateBadge(params.tabId);
    broadcastUpdate(params.tabId);
  }
}

async function registerProgressive(params: {
  readonly tabId: number;
  readonly url: string;
  readonly headers: readonly HeaderPair[];
  readonly mimeType: string;
  readonly extension: string;
  readonly sizeBytes?: number;
  readonly audioOnly: boolean;
  readonly source: MediaItem["source"];
  readonly titleHint?: string;
  readonly thumbnailHint?: string;
  readonly width?: number;
  readonly height?: number;
  readonly durationSec?: number;
}): Promise<void> {
  await initPromise;
  const meta = await getLiveTabInfo(params.tabId);
  const explicitTitle = cleanTabTitle(params.titleHint);
  const titleFromTab = !explicitTitle;

  const item: MediaItem = {
    id: uid("file"),
    kind: "progressive",
    tabId: params.tabId,
    url: params.url,
    title: explicitTitle || meta.title,
    titleFromTab,
    pageUrl: meta.pageUrl,
    thumbnailUrl: params.thumbnailHint ?? meta.thumbnailUrl,
    mimeType: params.mimeType,
    sizeBytes: params.sizeBytes,
    durationSec: params.durationSec,
    headers: params.headers,
    detectedAt: Date.now(),
    source: params.source,
    extension: params.extension,
    width: params.width,
    height: params.height,
    audioOnly: params.audioOnly,
  };

  if (tabStore.addMedia(params.tabId, item)) {
    scheduleSessionPersist();
    await updateBadge(params.tabId);
    broadcastUpdate(params.tabId);
  }
}

async function handleContentMedia(
  tabId: number,
  frameId: number,
  items: readonly DetectedDomMedia[],
): Promise<void> {
  await initPromise;
  const meta = await getLiveTabInfo(tabId);
  const pageOriginHeaders: HeaderPair[] = meta.pageUrl
    ? [{ name: "Referer", value: meta.pageUrl }]
    : [];

  for (const raw of items) {
    // Only trust a DOM-reported title from sub-iframes if it came from a dedicated site extractor
    const trustedTitleHint =
      frameId === 0 || raw.source === "site-extractor" ? raw.title : undefined;

    if (raw.kindHint === "hls" || /\.m3u8(\?|$)/i.test(raw.url)) {
      await registerHls({
        tabId,
        url: raw.url,
        headers: pageOriginHeaders,
        mimeType: raw.mimeType ?? "application/vnd.apple.mpegurl",
        source: raw.source,
        titleHint: trustedTitleHint,
        thumbnailHint: raw.thumbnailUrl,
        durationHint: raw.durationSec,
      });
    } else if (raw.kindHint === "dash" || /\.mpd(\?|$)/i.test(raw.url)) {
      await registerDash({
        tabId,
        url: raw.url,
        headers: pageOriginHeaders,
        mimeType: raw.mimeType ?? "application/dash+xml",
        source: raw.source,
        titleHint: trustedTitleHint,
        thumbnailHint: raw.thumbnailUrl,
        durationHint: raw.durationSec,
      });
    } else {
      const extMatch = /\.([a-z0-9]{2,5})(\?|$)/i.exec(raw.url);
      const ext = extMatch?.[1]?.toLowerCase() ?? (raw.audioOnly ? "mp3" : "mp4");
      await registerProgressive({
        tabId,
        url: raw.url,
        headers: pageOriginHeaders,
        mimeType: raw.mimeType ?? (raw.audioOnly ? "audio/mpeg" : "video/mp4"),
        extension: ext,
        audioOnly: Boolean(raw.audioOnly),
        source: raw.source,
        titleHint: trustedTitleHint,
        thumbnailHint: raw.thumbnailUrl,
        width: raw.width,
        height: raw.height,
        durationSec: raw.durationSec,
      });
    }
  }
}

function getHost(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

async function addDownloadRules(
  downloadId: string,
  urls: readonly string[],
  headers: readonly HeaderPair[],
): Promise<void> {
  const newRuleIds = await attachDownloadHeaderRules({ urls, headers });
  if (newRuleIds.length === 0) return;
  const existing = downloadDnrRules.get(downloadId) ?? [];
  downloadDnrRules.set(downloadId, [...existing, ...newRuleIds]);
}

async function cleanupDownloadRules(downloadId: string): Promise<void> {
  downloadHeaders.delete(downloadId);
  const rules = downloadDnrRules.get(downloadId);
  if (rules) {
    downloadDnrRules.delete(downloadId);
    await removeDownloadHeaderRules(rules);
  }
}

async function startDownload(params: {
  readonly tabId: number;
  readonly mediaId: string;
  readonly variantId?: string;
  readonly customTitle?: string;
}): Promise<{ ok: boolean; downloadId?: string; error?: string }> {
  await initPromise;
  const item = tabStore.findById(params.tabId, params.mediaId);
  if (!item) return { ok: false, error: "Media item no longer exists for this tab" };

  const liveTab = await getLiveTabInfo(params.tabId);
  const effectiveTitle =
    params.customTitle?.trim() || (item.titleFromTab ? liveTab.title : item.title) || liveTab.title;

  const downloadId = uid("dl");
  const host = getHost(item.pageUrl || liveTab.pageUrl || item.url);
  downloadHeaders.set(downloadId, item.headers);

  if (item.kind === "progressive") {
    const quality = item.height ? `${item.height}p` : item.audioOnly ? "audio" : undefined;
    const filename = buildDownloadFilename({
      template: settings.filenameTemplate,
      title: effectiveTitle,
      quality,
      extension: item.extension,
      host,
    });

    const task: DownloadTask = {
      id: downloadId,
      mediaId: item.id,
      tabId: item.tabId,
      title: effectiveTitle,
      filename,
      url: item.url,
      variantLabel: quality,
      status: "fetching",
      progress: 0,
      downloadedBytes: 0,
      totalBytes: item.sizeBytes,
      startedAt: Date.now(),
    };
    downloads.set(downloadId, task);
    broadcastUpdate(item.tabId);

    const needsCustomHeaders = item.headers.some((h) =>
      ["referer", "origin", "authorization"].includes(h.name.toLowerCase()),
    );

    if (!needsCustomHeaders) {
      try {
        const chromeDownloadId = await chrome.downloads.download({
          url: item.url,
          filename,
          saveAs: false,
        });
        downloadHeaders.delete(downloadId);
        downloads.set(downloadId, { ...task, status: "saving", progress: 0.5, chromeDownloadId });
        chromeDownloadToBlob.set(chromeDownloadId, { downloadId, blobUrl: "" });
        broadcastUpdate(item.tabId);
        return { ok: true, downloadId };
      } catch {
        // Fall through to offscreen fetch if native download fails
      }
    }

    await ensureOffscreenDocument();
    await addDownloadRules(downloadId, [item.url], item.headers);

    const msg: ServiceToOffscreenMessage = {
      type: "offscreen:downloadDirect",
      downloadId,
      url: item.url,
      filename,
      mimeType: item.mimeType,
    };
    await chrome.runtime.sendMessage(msg);
    return { ok: true, downloadId };
  }

  if (item.kind === "hls") {
    const variant =
      (params.variantId ? item.variants.find((v) => v.id === params.variantId) : undefined) ??
      item.variants[0];
    const targetUrl = variant?.url ?? item.url;
    const audioUrl = variant?.audioUrl;
    const quality = variant?.height ? `${variant.height}p` : variant?.audioOnly ? "audio" : undefined;
    const filename = buildDownloadFilename({
      template: settings.filenameTemplate,
      title: effectiveTitle,
      quality,
      extension: settings.preferMp4Remux ? "mp4" : "ts",
      host,
    });

    const task: DownloadTask = {
      id: downloadId,
      mediaId: item.id,
      tabId: item.tabId,
      title: effectiveTitle,
      filename,
      url: targetUrl,
      variantLabel: variant?.label,
      status: "fetching",
      progress: 0,
      downloadedBytes: 0,
      startedAt: Date.now(),
    };
    downloads.set(downloadId, task);
    broadcastUpdate(item.tabId);

    await ensureOffscreenDocument();
    const ruleUrls = audioUrl ? [item.url, targetUrl, audioUrl] : [item.url, targetUrl];
    await addDownloadRules(downloadId, ruleUrls, item.headers);

    const msg: ServiceToOffscreenMessage = {
      type: "offscreen:downloadHls",
      downloadId,
      url: targetUrl,
      audioUrl,
      filename,
      concurrency: settings.concurrency,
      preferMp4Remux: settings.preferMp4Remux,
    };
    await chrome.runtime.sendMessage(msg);
    return { ok: true, downloadId };
  }

  // DASH
  const variant =
    (params.variantId ? item.variants.find((v) => v.id === params.variantId) : undefined) ??
    item.variants[0];
  if (!variant) {
    downloadHeaders.delete(downloadId);
    return { ok: false, error: "No downloadable DASH representations found in this manifest" };
  }

  let videoRepId: string;
  let audioRepId: string | undefined;
  if (variant.id.startsWith("audio::")) {
    videoRepId = variant.id.slice("audio::".length);
  } else if (variant.id.includes("::")) {
    const [vId, aId] = variant.id.split("::");
    videoRepId = vId!;
    audioRepId = aId;
  } else {
    videoRepId = variant.id;
  }

  const quality = variant.height ? `${variant.height}p` : variant.audioOnly ? "audio" : undefined;
  const filename = buildDownloadFilename({
    template: settings.filenameTemplate,
    title: effectiveTitle,
    quality,
    extension: variant.audioOnly ? "m4a" : "mp4",
    host,
  });

  const task: DownloadTask = {
    id: downloadId,
    mediaId: item.id,
    tabId: item.tabId,
    title: effectiveTitle,
    filename,
    url: item.url,
    variantLabel: variant.label,
    status: "fetching",
    progress: 0,
    downloadedBytes: 0,
    startedAt: Date.now(),
  };
  downloads.set(downloadId, task);
  broadcastUpdate(item.tabId);

  await ensureOffscreenDocument();
  await addDownloadRules(downloadId, [item.url], item.headers);

  const msg: ServiceToOffscreenMessage = {
    type: "offscreen:downloadDash",
    downloadId,
    mpdUrl: item.url,
    videoRepId,
    audioRepId,
    filename,
    concurrency: settings.concurrency,
  };
  await chrome.runtime.sendMessage(msg);
  return { ok: true, downloadId };
}

async function handleOffscreenMessage(msg: OffscreenToServiceMessage): Promise<void> {
  if (msg.type === "offscreen:ensureHeaders") {
    const headers = downloadHeaders.get(msg.downloadId);
    if (headers && headers.length > 0 && msg.urls.length > 0) {
      await addDownloadRules(msg.downloadId, msg.urls, headers);
    }
    return;
  }

  const existing = downloads.get(msg.downloadId);
  if (!existing) return;

  switch (msg.type) {
    case "offscreen:progress": {
      downloads.set(msg.downloadId, {
        ...existing,
        status: msg.status,
        progress: msg.progress,
        completedSegments: msg.completedSegments,
        totalSegments: msg.totalSegments,
        downloadedBytes: msg.downloadedBytes,
        totalBytes: msg.totalBytes ?? existing.totalBytes,
      });
      broadcastUpdate(existing.tabId);
      break;
    }

    case "offscreen:readyToSave": {
      await cleanupDownloadRules(msg.downloadId);
      try {
        const chromeDownloadId = await chrome.downloads.download({
          url: msg.blobUrl,
          filename: msg.filename,
          saveAs: false,
        });
        downloads.set(msg.downloadId, {
          ...existing,
          filename: msg.filename,
          status: "saving",
          progress: 0.99,
          downloadedBytes: msg.sizeBytes,
          totalBytes: msg.sizeBytes,
          chromeDownloadId,
        });
        chromeDownloadToBlob.set(chromeDownloadId, {
          downloadId: msg.downloadId,
          blobUrl: msg.blobUrl,
        });
        broadcastUpdate(existing.tabId);
      } catch (err) {
        const errorText = err instanceof Error ? err.message : String(err);
        downloads.set(msg.downloadId, {
          ...existing,
          status: "failed",
          error: errorText,
          finishedAt: Date.now(),
        });
        void chrome.runtime
          .sendMessage({
            type: "offscreen:revokeBlob",
            blobUrl: msg.blobUrl,
          } satisfies ServiceToOffscreenMessage)
          .catch(() => {});
        broadcastUpdate(existing.tabId);
        scheduleOffscreenIdleClose();
      }
      break;
    }

    case "offscreen:failed": {
      await cleanupDownloadRules(msg.downloadId);
      const status = msg.cancelled ? "cancelled" : "failed";
      const finishedAt = Date.now();
      downloads.set(msg.downloadId, {
        ...existing,
        status,
        error: msg.error,
        finishedAt,
      });
      await appendHistory({
        id: existing.id,
        title: existing.title,
        filename: existing.filename,
        url: existing.url,
        pageUrl: tabStore.getPageMeta(existing.tabId)?.pageUrl ?? "",
        variantLabel: existing.variantLabel,
        sizeBytes: existing.downloadedBytes,
        completedAt: finishedAt,
        status,
        error: msg.error,
      });
      broadcastUpdate(existing.tabId);
      scheduleOffscreenIdleClose();
      break;
    }
  }
}

// ---------- Chrome event listeners ----------

chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0) return;
    if (details.initiator?.startsWith("chrome-extension://")) return;
    headerCache.set(details.requestId, filterReplayHeaders(details.requestHeaders));
  },
  {
    urls: ["http://*/*", "https://*/*"],
    types: ["xmlhttprequest", "media", "other", "main_frame", "sub_frame"],
  },
  ["requestHeaders", "extraHeaders"],
);

chrome.webRequest.onResponseStarted.addListener(
  (details) => {
    if (details.tabId < 0) return;
    if (details.initiator?.startsWith("chrome-extension://")) return;
    if (details.statusCode < 200 || details.statusCode >= 300) {
      headerCache.delete(details.requestId);
      return;
    }

    const reqHeaders = headerCache.get(details.requestId);
    headerCache.delete(details.requestId);

    const respHeaders: HeaderPair[] = (details.responseHeaders ?? [])
      .filter((h): h is { name: string; value: string } => typeof h.value === "string")
      .map((h) => ({ name: h.name, value: h.value }));

    const result = classifyNetworkMedia({
      url: details.url,
      responseHeaders: respHeaders,
      minProgressiveBytes: settings.minProgressiveBytes,
    });

    switch (result.kind) {
      case "ignore":
        return;
      case "hls":
        void registerHls({
          tabId: details.tabId,
          url: details.url,
          headers: reqHeaders,
          mimeType: result.mimeType,
          source: "webRequest",
        });
        return;
      case "dash":
        void registerDash({
          tabId: details.tabId,
          url: details.url,
          headers: reqHeaders,
          mimeType: result.mimeType,
          source: "webRequest",
        });
        return;
      case "progressive":
        void registerProgressive({
          tabId: details.tabId,
          url: details.url,
          headers: reqHeaders,
          mimeType: result.mimeType,
          extension: result.extension,
          sizeBytes: result.sizeBytes,
          audioOnly: result.audioOnly,
          source: "webRequest",
        });
        return;
      default: {
        const _exhaustive: never = result;
        return _exhaustive;
      }
    }
  },
  {
    urls: ["http://*/*", "https://*/*"],
    types: ["xmlhttprequest", "media", "other", "main_frame", "sub_frame"],
  },
  ["responseHeaders", "extraHeaders"],
);

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) return;
  void initPromise.then(() => {
    tabStore.clearTab(details.tabId);
    pagerByTab.set(details.tabId, detectPaginationFromUrl(details.url));
    videoFrameByTab.delete(details.tabId);
    scrollByTab.delete(details.tabId);
    scheduleSessionPersist();
    void updateBadge(details.tabId);
    broadcastUpdate(details.tabId);
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.title && !changeInfo.url) return;
  void initPromise.then(() => {
    const title = cleanTabTitle(changeInfo.title ?? tab.title);
    const pageUrl = changeInfo.url ?? tab.url ?? "";
    if (changeInfo.url) {
      const detected = detectPaginationFromUrl(changeInfo.url);
      if (detected) {
        pagerByTab.set(tabId, detected);
      } else {
        pagerByTab.delete(tabId);
      }
      void updateBadge(tabId);
    }
    if (title || pageUrl) {
      const changed = tabStore.setPageMeta(tabId, { title, pageUrl });
      if (changed) scheduleSessionPersist();
      broadcastUpdate(tabId);
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void initPromise.then(() => {
    tabStore.clearTab(tabId);
    pagerByTab.delete(tabId);
    videoFrameByTab.delete(tabId);
    scrollByTab.delete(tabId);
    scheduleSessionPersist();
  });
});

chrome.downloads.onChanged.addListener((delta) => {
  const mapped = chromeDownloadToBlob.get(delta.id);
  if (!mapped) return;

  const state = delta.state?.current;
  if (state !== "complete" && state !== "interrupted") return;

  chromeDownloadToBlob.delete(delta.id);
  if (mapped.blobUrl) {
    void chrome.runtime
      .sendMessage({
        type: "offscreen:revokeBlob",
        blobUrl: mapped.blobUrl,
      } satisfies ServiceToOffscreenMessage)
      .catch(() => {});
  }

  const task = downloads.get(mapped.downloadId);
  if (!task) {
    scheduleOffscreenIdleClose();
    return;
  }

  const finishedAt = Date.now();
  const status = state === "complete" ? "completed" : "failed";
  const error = state === "interrupted" ? (delta.error?.current ?? "Download interrupted") : undefined;

  downloads.set(mapped.downloadId, {
    ...task,
    status,
    progress: state === "complete" ? 1 : task.progress,
    finishedAt,
    error,
  });

  void appendHistory({
    id: task.id,
    title: task.title,
    filename: task.filename,
    url: task.url,
    pageUrl: tabStore.getPageMeta(task.tabId)?.pageUrl ?? "",
    variantLabel: task.variantLabel,
    sizeBytes: task.downloadedBytes || task.totalBytes || 0,
    completedAt: finishedAt,
    status,
    error,
    chromeDownloadId: state === "complete" ? delta.id : undefined,
  }).then(() => {
    broadcastUpdate(task.tabId);
    scheduleOffscreenIdleClose();
  });
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "open-side-panel") {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab?.windowId !== undefined) {
        void chrome.sidePanel?.open?.({ windowId: tab.windowId });
      }
    });
    return;
  }
  if (command === "prev-page" || command === "next-page") {
    void initPromise.then(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) return;
      const delta = command === "next-page" ? settings.pager.stepSize : -settings.pager.stepSize;
      await stepTabPage(tab.id, delta);
    });
    return;
  }
  if (command === "toggle-pip") {
    void initPromise.then(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id === undefined) return;
      await sendToVideoFrame(tab.id, { type: "video:togglePip" });
    });
  }
});

chrome.runtime.onInstalled.addListener(() => {
  void initPromise;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "surfkit-open-sidepanel",
      title: "Open SurfKit Side Panel",
      contexts: ["page", "video", "audio"],
    });
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "surfkit-open-sidepanel" && tab?.windowId !== undefined) {
    void chrome.sidePanel?.open?.({ windowId: tab.windowId });
  }
});

chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
  if (typeof raw !== "object" || raw === null || !("type" in raw)) return false;
  const type = (raw as { type: string }).type;

  // Messages from offscreen worker
  if (type.startsWith("offscreen:")) {
    const msg = raw as OffscreenToServiceMessage;
    if (msg.type === "offscreen:ensureHeaders") {
      void handleOffscreenMessage(msg).then(() => sendResponse({ ok: true }));
      return true;
    }
    void handleOffscreenMessage(msg);
    return false;
  }

  // Messages from content scripts (media detector, page stepper, video controller, auto-scroll)
  if (
    type.startsWith("content:") ||
    type === "pager:updateState" ||
    type === "video:updateState" ||
    type === "scroll:updateState"
  ) {
    const tabId = sender.tab?.id;
    const frameId = sender.frameId ?? 0;
    if (tabId === undefined || tabId < 0) return false;
    const msg = raw as ContentToServiceMessage;
    if (msg.type === "scroll:updateState") {
      if (frameId === 0) {
        scrollByTab.set(tabId, msg.state);
        broadcastUpdate(tabId);
      }
      return false;
    }
    if (msg.type === "video:updateState") {
      const prev = videoFrameByTab.get(tabId);
      // Prefer frames that actually have a video (or the currently active playing frame)
      if (
        msg.state.hasVideo ||
        !prev ||
        prev.frameId === frameId
      ) {
        if (msg.state.hasVideo) {
          videoFrameByTab.set(tabId, { frameId, state: msg.state });
        } else if (prev?.frameId === frameId) {
          videoFrameByTab.delete(tabId);
        }
        broadcastUpdate(tabId);
      }
      return false;
    }
    if (msg.type === "pager:updateState") {
      if (frameId === 0) {
        void initPromise.then(() => {
          pagerByTab.set(tabId, msg.state);
          void updateBadge(tabId);
          broadcastUpdate(tabId);
        });
      }
    } else if (msg.type === "content:pageMeta") {
      // Only trust top-level frame for page title/URL so embedded iframes never overwrite the tab name
      if (frameId === 0) {
        void initPromise.then(() => {
          if (tabStore.setPageMeta(tabId, msg.meta)) {
            scheduleSessionPersist();
          }
          broadcastUpdate(tabId);
        });
      }
    } else if (msg.type === "content:mediaFound") {
      void initPromise.then(() => {
        if (frameId === 0 && msg.meta) {
          tabStore.setPageMeta(tabId, msg.meta);
        }
        return handleContentMedia(tabId, frameId, msg.items);
      });
    }
    return false;
  }

  // Messages from UI (Popup / Side Panel)
  if (type.startsWith("ui:")) {
    const msg = raw as UiToServiceMessage;
    void (async () => {
      await initPromise;
      switch (msg.type) {
        case "ui:getState": {
          const liveTab = await getLiveTabInfo(msg.tabId);
          const [pagerState, videoState, scrollState] = await Promise.all([
            resolveTabPagerState(msg.tabId, liveTab.pageUrl),
            resolveTabVideoState(msg.tabId),
            resolveTabScrollState(msg.tabId),
          ]);
          const state: TabPanelState = {
            tabId: msg.tabId,
            tabTitle: liveTab.title,
            tabUrl: liveTab.pageUrl,
            tabFavIconUrl: liveTab.favIconUrl,
            pagerState,
            videoState,
            scrollState,
            media: tabStore.getTabMedia(msg.tabId),
            downloads: Array.from(downloads.values()).sort((a, b) => b.startedAt - a.startedAt),
            history,
            settings,
          };
          sendResponse(state);
          return;
        }
        case "ui:videoSetRate": {
          const res = await sendToVideoFrame(msg.tabId, { type: "video:setRate", rate: msg.rate });
          sendResponse(res);
          return;
        }
        case "ui:videoStepRate": {
          const res = await sendToVideoFrame(msg.tabId, {
            type: "video:stepRate",
            delta: msg.delta,
          });
          sendResponse(res);
          return;
        }
        case "ui:videoSetBoost": {
          const res = await sendToVideoFrame(msg.tabId, {
            type: "video:setBoost",
            percent: msg.percent,
          });
          sendResponse(res);
          return;
        }
        case "ui:videoTogglePip": {
          const res = await sendToVideoFrame(msg.tabId, { type: "video:togglePip" });
          sendResponse(res);
          return;
        }
        case "ui:scrollToggle": {
          const res = await sendToScrollFrame(msg.tabId, {
            type: "scroll:toggle",
            speed: msg.speed,
          });
          sendResponse(res);
          return;
        }
        case "ui:scrollSetSpeed": {
          const res = await sendToScrollFrame(msg.tabId, {
            type: "scroll:setSpeed",
            speed: msg.speed,
          });
          sendResponse(res);
          return;
        }
        case "ui:scrollStop": {
          const res = await sendToScrollFrame(msg.tabId, { type: "scroll:stop" });
          sendResponse(res);
          return;
        }
        case "ui:stepPage": {
          const ok = await stepTabPage(msg.tabId, msg.delta);
          sendResponse({ ok });
          return;
        }
        case "ui:jumpPage": {
          const ok = await jumpTabPage(msg.tabId, msg.page);
          sendResponse({ ok });
          return;
        }
        case "ui:startDownload": {
          const res = await startDownload({
            tabId: msg.tabId,
            mediaId: msg.mediaId,
            variantId: msg.variantId,
            customTitle: msg.customTitle,
          });
          sendResponse(res);
          return;
        }
        case "ui:cancelDownload": {
          const task = downloads.get(msg.downloadId);
          if (task?.chromeDownloadId !== undefined) {
            void chrome.downloads.cancel(task.chromeDownloadId).catch(() => {});
          }
          void chrome.runtime
            .sendMessage({
              type: "offscreen:cancel",
              downloadId: msg.downloadId,
            } satisfies ServiceToOffscreenMessage)
            .catch(() => {});
          sendResponse({ ok: true });
          return;
        }
        case "ui:showDownload": {
          try {
            chrome.downloads.show(msg.chromeDownloadId);
          } catch {
            // file may have been moved or deleted
          }
          sendResponse({ ok: true });
          return;
        }
        case "ui:clearTabMedia": {
          tabStore.clearTab(msg.tabId);
          scheduleSessionPersist();
          await updateBadge(msg.tabId);
          broadcastUpdate(msg.tabId);
          sendResponse({ ok: true });
          return;
        }
        case "ui:clearHistory": {
          history = [];
          await chrome.storage.local.set({ [HISTORY_KEY]: [] });
          broadcastUpdate();
          sendResponse({ ok: true });
          return;
        }
        case "ui:updateSettings": {
          const updated = await saveSettings(msg.patch);
          sendResponse({ ok: true, settings: updated });
          return;
        }
        case "ui:rescanTab": {
          try {
            await chrome.tabs.sendMessage(msg.tabId, { type: "service:rescanDom" });
          } catch {
            // content script may not be injected on chrome:// or brave:// pages
          }
          sendResponse({ ok: true });
          return;
        }
      }
    })();
    return true;
  }

  return false;
});
