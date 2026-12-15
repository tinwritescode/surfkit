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

export interface UserSettings {
  readonly minProgressiveBytes: number;
  readonly concurrency: number;
  readonly filenameTemplate: string;
  readonly openInSidePanel: boolean;
  readonly preferMp4Remux: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  minProgressiveBytes: 150 * 1024, // 150 KB to skip tiny tracking/probe clips
  concurrency: 6,
  filenameTemplate: "{title}_{quality}",
  openInSidePanel: false,
  preferMp4Remux: true,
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
  | { readonly type: "ui:updateSettings"; readonly patch: Partial<UserSettings> }
  | { readonly type: "ui:rescanTab"; readonly tabId: number };

export type ContentToServiceMessage =
  | { readonly type: "content:pageMeta"; readonly meta: PageMetadata }
  | { readonly type: "content:mediaFound"; readonly items: readonly DetectedDomMedia[]; readonly meta?: PageMetadata };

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
  | ServiceToOffscreenMessage
  | OffscreenToServiceMessage
  | ServiceBroadcastMessage;
