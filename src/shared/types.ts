export interface HeaderPair {
  readonly name: string;
  readonly value: string;
}

export interface MediaVariant {
  readonly id: string;
  readonly label: string;
  readonly url: string;
  readonly audioUrl?: string;
  readonly bandwidth?: number;
  readonly width?: number;
  readonly height?: number;
  readonly codecs?: string;
  readonly frameRate?: number;
  readonly audioOnly?: boolean;
  readonly mimeType?: string;
}

export interface MediaBase {
  readonly id: string;
  readonly tabId: number;
  readonly url: string;
  readonly title: string;
  /** True when `title` was derived from the browser tab rather than a video-specific extractor. */
  readonly titleFromTab?: boolean;
  readonly pageUrl: string;
  readonly thumbnailUrl?: string;
  readonly mimeType?: string;
  readonly sizeBytes?: number;
  readonly durationSec?: number;
  readonly headers: readonly HeaderPair[];
  readonly detectedAt: number;
  readonly source: "webRequest" | "dom" | "site-extractor";
}

export interface ProgressiveMedia extends MediaBase {
  readonly kind: "progressive";
  readonly extension: string;
  readonly width?: number;
  readonly height?: number;
  readonly audioOnly?: boolean;
}

export interface HlsMedia extends MediaBase {
  readonly kind: "hls";
  readonly isMaster: boolean;
  readonly isLive: boolean;
  readonly encrypted: boolean;
  readonly variants: readonly MediaVariant[];
}

export interface DashMedia extends MediaBase {
  readonly kind: "dash";
  readonly isLive: boolean;
  readonly drmProtected: boolean;
  readonly variants: readonly MediaVariant[];
}

export type MediaItem = ProgressiveMedia | HlsMedia | DashMedia;

export type DownloadStatus =
  | "queued"
  | "fetching"
  | "muxing"
  | "saving"
  | "completed"
  | "failed"
  | "cancelled";

export interface DownloadTask {
  readonly id: string;
  readonly mediaId: string;
  readonly tabId: number;
  readonly title: string;
  readonly filename: string;
  readonly url: string;
  readonly variantLabel?: string;
  readonly status: DownloadStatus;
  readonly progress: number; // 0..1
  readonly completedSegments?: number;
  readonly totalSegments?: number;
  readonly downloadedBytes: number;
  readonly totalBytes?: number;
  readonly startedAt: number;
  readonly finishedAt?: number;
  readonly error?: string;
  readonly chromeDownloadId?: number;
}

export interface DownloadHistoryEntry {
  readonly id: string;
  readonly title: string;
  readonly filename: string;
  readonly url: string;
  readonly pageUrl: string;
  readonly variantLabel?: string;
  readonly sizeBytes: number;
  readonly completedAt: number;
  readonly status: "completed" | "failed" | "cancelled";
  readonly error?: string;
  readonly chromeDownloadId?: number;
}

// ---------- Page Stepper types ----------

export type PaginationState =
  | {
      readonly kind: "query";
      readonly paramName: string;
      readonly page: number;
      readonly minPage: number;
      readonly inferredFromDom: boolean;
      readonly label: string;
    }
  | {
      readonly kind: "path";
      readonly page: number;
      readonly minPage: number;
      readonly prefix: string;
      readonly suffix: string;
      readonly label: string;
    }
  | {
      readonly kind: "rel";
      readonly prevUrl?: string;
      readonly nextUrl?: string;
      readonly label: string;
    };

export interface LinkHint {
  readonly href: string;
  readonly rel?: string;
}

export interface OverlayPosition {
  readonly right: number;
  readonly bottom: number;
}

export interface PagerSettings {
  readonly enabled: boolean;
  readonly showFloatingBar: boolean;
  readonly altArrowShortcuts: boolean;
  readonly plainArrowShortcuts: boolean;
  readonly stepSize: number;
  readonly mutedHosts: readonly string[];
  readonly position: OverlayPosition;
}

export const DEFAULT_PAGER_SETTINGS: PagerSettings = {
  enabled: true,
  showFloatingBar: true,
  altArrowShortcuts: true,
  plainArrowShortcuts: false,
  stepSize: 1,
  mutedHosts: [],
  position: { right: 20, bottom: 20 },
};

// ---------- Video Controller (Speed + PiP) types ----------

export interface VideoControllerSettings {
  readonly enabled: boolean;
  readonly showOverlay: boolean;
  readonly keyboardShortcuts: boolean;
  readonly speedStep: number;
  readonly seekSeconds: number;
  readonly rememberPerHost: boolean;
  readonly hostRates: Readonly<Record<string, number>>;
  readonly mutedHosts: readonly string[];
}

export const DEFAULT_VIDEO_CONTROLLER_SETTINGS: VideoControllerSettings = {
  enabled: true,
  showOverlay: true,
  keyboardShortcuts: true,
  speedStep: 0.25,
  seekSeconds: 5,
  rememberPerHost: true,
  hostRates: {},
  mutedHosts: [],
};

export interface VideoControlState {
  readonly hasVideo: boolean;
  readonly playbackRate: number;
  readonly volumeBoost: number; // 100..300 (%)
  readonly paused: boolean;
  readonly pipActive: boolean;
  readonly pipSupported: boolean;
  readonly videoCount: number;
}

// ---------- Smooth Auto-Scroll types ----------

export interface AutoScrollSettings {
  readonly enabled: boolean;
  readonly defaultSpeed: number; // px/sec
  readonly pauseOnManualScroll: boolean;
  readonly stopAtBottom: boolean;
}

export const DEFAULT_AUTO_SCROLL_SETTINGS: AutoScrollSettings = {
  enabled: true,
  defaultSpeed: 80,
  pauseOnManualScroll: true,
  stopAtBottom: true,
};

export interface AutoScrollState {
  readonly active: boolean;
  readonly paused: boolean;
  readonly speed: number; // px/sec
}

export interface UserSettings {
  readonly minProgressiveBytes: number;
  readonly concurrency: number;
  readonly filenameTemplate: string;
  readonly openInSidePanel: boolean;
  readonly preferMp4Remux: boolean;
  readonly pager: PagerSettings;
  readonly videoController: VideoControllerSettings;
  readonly autoScroll: AutoScrollSettings;
}

export type UserSettingsPatch = Partial<
  Omit<UserSettings, "pager" | "videoController" | "autoScroll">
> & {
  readonly pager?: Partial<Omit<PagerSettings, "position">> & {
    readonly position?: Partial<OverlayPosition>;
  };
  readonly videoController?: Partial<VideoControllerSettings>;
  readonly autoScroll?: Partial<AutoScrollSettings>;
};

export const DEFAULT_SETTINGS: UserSettings = {
  minProgressiveBytes: 150 * 1024, // 150 KB to skip tiny tracking/probe clips
  concurrency: 6,
  filenameTemplate: "{title}_{quality}",
  openInSidePanel: false,
  preferMp4Remux: true,
  pager: DEFAULT_PAGER_SETTINGS,
  videoController: DEFAULT_VIDEO_CONTROLLER_SETTINGS,
  autoScroll: DEFAULT_AUTO_SCROLL_SETTINGS,
};

export interface PageMetadata {
  readonly title: string;
  readonly pageUrl: string;
  readonly thumbnailUrl?: string;
}

export interface DetectedDomMedia {
  readonly url: string;
  readonly kindHint?: "hls" | "dash" | "progressive";
  readonly title?: string;
  readonly thumbnailUrl?: string;
  readonly width?: number;
  readonly height?: number;
  readonly durationSec?: number;
  readonly mimeType?: string;
  readonly audioOnly?: boolean;
  readonly source: "dom" | "site-extractor";
}

// ---------- Runtime messages between UI, Content, Service Worker, Offscreen ----------

export type UiToServiceMessage =
  | { readonly type: "ui:getState"; readonly tabId: number }
  | {
      readonly type: "ui:startDownload";
      readonly tabId: number;
      readonly mediaId: string;
      readonly variantId?: string;
      readonly customTitle?: string;
    }
  | { readonly type: "ui:cancelDownload"; readonly downloadId: string }
  | { readonly type: "ui:showDownload"; readonly chromeDownloadId: number }
  | { readonly type: "ui:clearTabMedia"; readonly tabId: number }
  | { readonly type: "ui:clearHistory" }
  | { readonly type: "ui:updateSettings"; readonly patch: UserSettingsPatch }
  | { readonly type: "ui:rescanTab"; readonly tabId: number }
  | { readonly type: "ui:stepPage"; readonly tabId: number; readonly delta: number }
  | { readonly type: "ui:jumpPage"; readonly tabId: number; readonly page: number }
  | { readonly type: "ui:videoSetRate"; readonly tabId: number; readonly rate: number }
  | { readonly type: "ui:videoStepRate"; readonly tabId: number; readonly delta: number }
  | { readonly type: "ui:videoSetBoost"; readonly tabId: number; readonly percent: number }
  | { readonly type: "ui:videoTogglePip"; readonly tabId: number }
  | { readonly type: "ui:scrollToggle"; readonly tabId: number; readonly speed?: number }
  | { readonly type: "ui:scrollSetSpeed"; readonly tabId: number; readonly speed: number }
  | { readonly type: "ui:scrollStop"; readonly tabId: number };

export type ContentToServiceMessage =
  | { readonly type: "content:pageMeta"; readonly meta: PageMetadata }
  | { readonly type: "content:mediaFound"; readonly items: readonly DetectedDomMedia[]; readonly meta?: PageMetadata }
  | { readonly type: "pager:updateState"; readonly state: PaginationState | null }
  | { readonly type: "video:updateState"; readonly state: VideoControlState }
  | { readonly type: "scroll:updateState"; readonly state: AutoScrollState };

export type ServiceToContentPagerMessage =
  | { readonly type: "pager:getState" }
  | { readonly type: "pager:step"; readonly delta: number }
  | { readonly type: "pager:jump"; readonly page: number };

export type ServiceToContentVideoMessage =
  | { readonly type: "video:getState" }
  | { readonly type: "video:setRate"; readonly rate: number }
  | { readonly type: "video:stepRate"; readonly delta: number }
  | { readonly type: "video:setBoost"; readonly percent: number }
  | { readonly type: "video:togglePip" };

export type ServiceToContentScrollMessage =
  | { readonly type: "scroll:getState" }
  | { readonly type: "scroll:toggle"; readonly speed?: number }
  | { readonly type: "scroll:setSpeed"; readonly speed: number }
  | { readonly type: "scroll:stop" };

export interface ContentPagerStatus {
  readonly url: string;
  readonly host: string;
  readonly state: PaginationState | null;
}

export type ServiceToOffscreenMessage =
  | {
      readonly type: "offscreen:downloadHls";
      readonly downloadId: string;
      readonly url: string;
      readonly audioUrl?: string;
      readonly filename: string;
      readonly concurrency: number;
      readonly preferMp4Remux: boolean;
    }
  | {
      readonly type: "offscreen:downloadDash";
      readonly downloadId: string;
      readonly mpdUrl: string;
      readonly videoRepId: string;
      readonly audioRepId?: string;
      readonly filename: string;
      readonly concurrency: number;
    }
  | {
      readonly type: "offscreen:downloadDirect";
      readonly downloadId: string;
      readonly url: string;
      readonly filename: string;
      readonly mimeType?: string;
    }
  | { readonly type: "offscreen:cancel"; readonly downloadId: string }
  | { readonly type: "offscreen:revokeBlob"; readonly blobUrl: string };

export type OffscreenToServiceMessage =
  | {
      readonly type: "offscreen:ensureHeaders";
      readonly downloadId: string;
      readonly urls: readonly string[];
    }
  | {
      readonly type: "offscreen:progress";
      readonly downloadId: string;
      readonly status: DownloadStatus;
      readonly progress: number;
      readonly completedSegments?: number;
      readonly totalSegments?: number;
      readonly downloadedBytes: number;
      readonly totalBytes?: number;
    }
  | {
      readonly type: "offscreen:readyToSave";
      readonly downloadId: string;
      readonly blobUrl: string;
      readonly filename: string;
      readonly sizeBytes: number;
    }
  | {
      readonly type: "offscreen:failed";
      readonly downloadId: string;
      readonly error: string;
      readonly cancelled?: boolean;
    };

export interface TabPanelState {
  readonly tabId: number;
  readonly tabTitle: string;
  readonly tabUrl: string;
  readonly tabFavIconUrl?: string;
  readonly pagerState: PaginationState | null;
  readonly videoState: VideoControlState | null;
  readonly scrollState: AutoScrollState;
  readonly media: readonly MediaItem[];
  readonly downloads: readonly DownloadTask[];
  readonly history: readonly DownloadHistoryEntry[];
  readonly settings: UserSettings;
}

export type ServiceBroadcastMessage = {
  readonly type: "service:stateUpdated";
  readonly tabId?: number;
};

export type RuntimeMessage =
  | UiToServiceMessage
  | ContentToServiceMessage
  | ServiceToContentPagerMessage
  | ServiceToContentVideoMessage
  | ServiceToContentScrollMessage
  | ServiceToOffscreenMessage
  | OffscreenToServiceMessage
  | ServiceBroadcastMessage;
