import { z } from "zod";
import {
  DEFAULT_AUTO_SCROLL_SETTINGS,
  DEFAULT_PAGER_SETTINGS,
  DEFAULT_SETTINGS,
  DEFAULT_VIDEO_CONTROLLER_SETTINGS,
  type TabPanelState,
} from "../shared/types.ts";

const headerPairSchema = z.object({
  name: z.string(),
  value: z.string(),
});

const mediaVariantSchema = z.object({
  id: z.string(),
  label: z.string(),
  url: z.string(),
  audioUrl: z.string().optional(),
  bandwidth: z.number().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
  codecs: z.string().optional(),
  frameRate: z.number().optional(),
  audioOnly: z.boolean().optional(),
  mimeType: z.string().optional(),
});

const mediaBaseSchema = z.object({
  id: z.string(),
  tabId: z.number(),
  url: z.string(),
  title: z.string(),
  titleFromTab: z.boolean().optional(),
  pageUrl: z.string(),
  thumbnailUrl: z.string().optional(),
  mimeType: z.string().optional(),
  sizeBytes: z.number().optional(),
  durationSec: z.number().optional(),
  headers: z.array(headerPairSchema),
  detectedAt: z.number(),
  source: z.enum(["webRequest", "dom", "site-extractor"]),
});

const mediaItemSchema = z.discriminatedUnion("kind", [
  mediaBaseSchema.extend({
    kind: z.literal("progressive"),
    extension: z.string(),
    width: z.number().optional(),
    height: z.number().optional(),
    audioOnly: z.boolean().optional(),
  }),
  mediaBaseSchema.extend({
    kind: z.literal("hls"),
    isMaster: z.boolean(),
    isLive: z.boolean(),
    encrypted: z.boolean(),
    variants: z.array(mediaVariantSchema),
  }),
  mediaBaseSchema.extend({
    kind: z.literal("dash"),
    isLive: z.boolean(),
    drmProtected: z.boolean(),
    variants: z.array(mediaVariantSchema),
  }),
]);

const paginationStateSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("query"),
    paramName: z.string(),
    page: z.number(),
    minPage: z.number(),
    inferredFromDom: z.boolean(),
    label: z.string(),
  }),
  z.object({
    kind: z.literal("path"),
    page: z.number(),
    minPage: z.number(),
    prefix: z.string(),
    suffix: z.string(),
    label: z.string(),
  }),
  z.object({
    kind: z.literal("rel"),
    prevUrl: z.string().optional(),
    nextUrl: z.string().optional(),
    label: z.string(),
  }),
]);

const videoControlStateSchema = z.object({
  hasVideo: z.boolean(),
  playbackRate: z.number(),
  volumeBoost: z.number(),
  paused: z.boolean(),
  pipActive: z.boolean(),
  pipSupported: z.boolean(),
  videoCount: z.number(),
});

const autoScrollStateSchema = z.object({
  active: z.boolean(),
  paused: z.boolean(),
  speed: z.number(),
});

const downloadStatusSchema = z.enum([
  "queued",
  "fetching",
  "muxing",
  "saving",
  "completed",
  "failed",
  "cancelled",
]);

const downloadTaskSchema = z.object({
  id: z.string(),
  mediaId: z.string(),
  tabId: z.number(),
  title: z.string(),
  filename: z.string(),
  url: z.string(),
  variantLabel: z.string().optional(),
  status: downloadStatusSchema,
  progress: z.number(),
  completedSegments: z.number().optional(),
  totalSegments: z.number().optional(),
  downloadedBytes: z.number(),
  totalBytes: z.number().optional(),
  startedAt: z.number(),
  finishedAt: z.number().optional(),
  error: z.string().optional(),
  chromeDownloadId: z.number().optional(),
});

const historyEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  filename: z.string(),
  url: z.string(),
  pageUrl: z.string(),
  variantLabel: z.string().optional(),
  sizeBytes: z.number(),
  completedAt: z.number(),
  status: z.enum(["completed", "failed", "cancelled"]),
  error: z.string().optional(),
  chromeDownloadId: z.number().optional(),
});

const userSettingsSchema = z.object({
  minProgressiveBytes: z.number().catch(DEFAULT_SETTINGS.minProgressiveBytes),
  concurrency: z.number().catch(DEFAULT_SETTINGS.concurrency),
  filenameTemplate: z.string().catch(DEFAULT_SETTINGS.filenameTemplate),
  openInSidePanel: z.boolean().catch(DEFAULT_SETTINGS.openInSidePanel),
  preferMp4Remux: z.boolean().catch(DEFAULT_SETTINGS.preferMp4Remux),
  pager: z
    .object({
      enabled: z.boolean().catch(DEFAULT_PAGER_SETTINGS.enabled),
      showFloatingBar: z.boolean().catch(DEFAULT_PAGER_SETTINGS.showFloatingBar),
      altArrowShortcuts: z.boolean().catch(DEFAULT_PAGER_SETTINGS.altArrowShortcuts),
      plainArrowShortcuts: z.boolean().catch(DEFAULT_PAGER_SETTINGS.plainArrowShortcuts),
      stepSize: z.number().catch(DEFAULT_PAGER_SETTINGS.stepSize),
      mutedHosts: z.array(z.string()).readonly().catch([]),
      position: z
        .object({
          right: z.number().catch(DEFAULT_PAGER_SETTINGS.position.right),
          bottom: z.number().catch(DEFAULT_PAGER_SETTINGS.position.bottom),
        })
        .catch(DEFAULT_PAGER_SETTINGS.position),
    })
    .catch(DEFAULT_PAGER_SETTINGS),
  videoController: z
    .object({
      enabled: z.boolean().catch(DEFAULT_VIDEO_CONTROLLER_SETTINGS.enabled),
      showOverlay: z.boolean().catch(DEFAULT_VIDEO_CONTROLLER_SETTINGS.showOverlay),
      keyboardShortcuts: z.boolean().catch(DEFAULT_VIDEO_CONTROLLER_SETTINGS.keyboardShortcuts),
      speedStep: z.number().catch(DEFAULT_VIDEO_CONTROLLER_SETTINGS.speedStep),
      seekSeconds: z.number().catch(DEFAULT_VIDEO_CONTROLLER_SETTINGS.seekSeconds),
      rememberPerHost: z.boolean().catch(DEFAULT_VIDEO_CONTROLLER_SETTINGS.rememberPerHost),
      hostRates: z.record(z.string(), z.number()).catch({}),
      mutedHosts: z.array(z.string()).readonly().catch([]),
    })
    .catch(DEFAULT_VIDEO_CONTROLLER_SETTINGS),
  autoScroll: z
    .object({
      enabled: z.boolean().catch(DEFAULT_AUTO_SCROLL_SETTINGS.enabled),
      defaultSpeed: z.number().catch(DEFAULT_AUTO_SCROLL_SETTINGS.defaultSpeed),
      pauseOnManualScroll: z.boolean().catch(DEFAULT_AUTO_SCROLL_SETTINGS.pauseOnManualScroll),
      stopAtBottom: z.boolean().catch(DEFAULT_AUTO_SCROLL_SETTINGS.stopAtBottom),
    })
    .catch(DEFAULT_AUTO_SCROLL_SETTINGS),
});

export const tabPanelStateSchema = z.object({
  tabId: z.number(),
  tabTitle: z.string(),
  tabUrl: z.string(),
  tabFavIconUrl: z.string().optional(),
  pagerState: paginationStateSchema.nullable(),
  videoState: videoControlStateSchema.nullable(),
  scrollState: autoScrollStateSchema,
  media: z.array(mediaItemSchema),
  downloads: z.array(downloadTaskSchema),
  history: z.array(historyEntrySchema),
  settings: userSettingsSchema,
});

export function parseTabPanelState(raw: unknown): TabPanelState | null {
  const parsed = tabPanelStateSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}
