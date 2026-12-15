import {
  Listbox,
  ListboxButton,
  ListboxOption,
  ListboxOptions,
  Menu,
  MenuButton,
  MenuItem,
  MenuItems,
} from "@headlessui/react";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Film,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import { buildFfmpegCommand, buildYtDlpCommand } from "../../shared/commands.ts";
import { buildDownloadFilename, formatBytes, formatDuration } from "../../shared/filename.ts";
import type { MediaItem } from "../../shared/types.ts";

interface MediaViewProps {
  readonly media: readonly MediaItem[];
  readonly filenameTemplate: string;
  readonly onDownload: (params: {
    readonly mediaId: string;
    readonly variantId?: string;
    readonly customTitle?: string;
  }) => Promise<boolean>;
  readonly onRescan: () => Promise<void>;
  readonly onCopy: (text: string, label: string) => Promise<void>;
  readonly onDownloadStarted: () => void;
}

function estimateBytes(item: MediaItem, variantId: string | undefined): number | undefined {
  if (item.kind === "progressive") return item.sizeBytes;
  if (!item.durationSec || item.durationSec <= 0) return item.sizeBytes;
  const variant = item.variants.find((v) => v.id === variantId) ?? item.variants[0];
  if (!variant?.bandwidth || variant.bandwidth <= 0) return item.sizeBytes;
  return Math.round((variant.bandwidth / 8) * item.durationSec);
}

interface MediaCardProps {
  readonly item: MediaItem;
  readonly filenameTemplate: string;
  readonly onDownload: MediaViewProps["onDownload"];
  readonly onCopy: MediaViewProps["onCopy"];
  readonly onDownloadStarted: () => void;
}

function MediaCard({
  item,
  filenameTemplate,
  onDownload,
  onCopy,
  onDownloadStarted,
}: MediaCardProps) {
  const defaultVariantId = item.kind === "progressive" ? undefined : item.variants[0]?.id;
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(defaultVariantId);
  const [customTitle, setCustomTitle] = useState<string | undefined>(undefined);
  const [editing, setEditing] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);

  const displayTitle = customTitle ?? item.title;
  const activeVariant =
    item.kind === "progressive"
      ? undefined
      : (item.variants.find((v) => v.id === selectedVariantId) ?? item.variants[0]);

  const effectiveUrl = activeVariant?.url ?? item.url;
  const effectiveAudioUrl = item.kind === "hls" ? activeVariant?.audioUrl : undefined;
  const effectiveExt =
    item.kind === "progressive"
      ? item.extension
      : activeVariant?.audioOnly
        ? "m4a"
        : "mp4";
  const effectiveQuality =
    item.kind === "progressive"
      ? item.height
        ? `${item.height}p`
        : item.audioOnly
          ? "audio"
          : undefined
      : activeVariant?.height
        ? `${activeVariant.height}p`
        : activeVariant?.audioOnly
          ? "audio"
          : undefined;

  const sampleFilename = buildDownloadFilename({
    template: filenameTemplate,
    title: displayTitle,
    quality: effectiveQuality,
    extension: effectiveExt,
  });

  const durText = formatDuration(item.durationSec);
  const sizeBytes = estimateBytes(item, selectedVariantId);
  const sizeText = formatBytes(sizeBytes);
  const isDrm = item.kind === "dash" && item.drmProtected;

  let hostText = "";
  try {
    hostText = new URL(item.url).hostname;
  } catch {
    hostText = item.url;
  }

  return (
    <article className="flex flex-col gap-2.5 rounded-xl border border-white/[0.07] bg-[#121620] p-3 transition-colors hover:border-white/[0.14]">
      <div className="flex items-start gap-2.5">
        <div className="relative h-12 w-[76px] shrink-0 overflow-hidden rounded-lg border border-white/[0.08] bg-[#080a0e]">
          {item.thumbnailUrl && !thumbFailed ? (
            <img
              src={item.thumbnailUrl}
              alt=""
              className="h-full w-full object-cover"
              onError={() => setThumbFailed(true)}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-slate-500">
              <Film className="size-4" />
            </div>
          )}
          {durText ? (
            <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 py-px font-mono text-[9.5px] font-bold text-white">
              {durText}
            </span>
          ) : null}
        </div>

        <div className="min-w-0 flex-1">
          {editing ? (
            <input
              type="text"
              autoFocus
              value={displayTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              onBlur={() => setEditing(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === "Escape") setEditing(false);
              }}
              className="w-full rounded-md border border-emerald-500/80 bg-[#080a0e] px-2 py-1 text-[12px] font-semibold text-slate-100 outline-none"
            />
          ) : (
            <div
              title={displayTitle}
              className="line-clamp-2 text-[12.5px] font-semibold leading-snug text-slate-100"
            >
              {displayTitle}
            </div>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {item.kind === "hls" ? (
              <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-indigo-300">
                HLS
              </span>
            ) : item.kind === "dash" ? (
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-sky-300">
                DASH
              </span>
            ) : (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase text-emerald-300">
                {item.extension}
              </span>
            )}
            {item.kind === "hls" && item.encrypted ? (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-amber-300">
                AES-128
              </span>
            ) : null}
            {item.kind !== "progressive" && item.isLive ? (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-rose-300">
                LIVE
              </span>
            ) : null}
            {isDrm ? (
              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-rose-300">
                DRM
              </span>
            ) : null}
            {sizeText ? (
              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300">
                {item.kind === "progressive" ? sizeText : `~${sizeText}`}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {item.kind !== "progressive" && item.variants.length > 0 ? (
          <Listbox value={activeVariant?.id ?? ""} onChange={setSelectedVariantId}>
            <div className="relative min-w-0 flex-1">
              <ListboxButton className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/[0.09] bg-[#080a0e] px-2.5 py-1.5 text-left text-[11.5px] font-medium text-slate-200 transition-colors hover:border-white/20 focus:outline-none focus-visible:ring-1 focus-visible:ring-emerald-400">
                <span className="truncate font-mono text-[11px]">
                  {activeVariant?.label ?? "Default"}
                </span>
                <ChevronDown className="size-3.5 shrink-0 text-slate-400" />
              </ListboxButton>
              <ListboxOptions
                anchor="bottom start"
                className="z-50 mt-1 max-h-48 w-[var(--button-width)] overflow-auto rounded-lg border border-white/15 bg-[#0f131c] p-1 shadow-2xl focus:outline-none"
              >
                {item.variants.map((variant) => (
                  <ListboxOption
                    key={variant.id}
                    value={variant.id}
                    className="group flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 font-mono text-[11px] text-slate-300 data-focus:bg-white/[0.08] data-focus:text-white data-selected:text-emerald-300"
                  >
                    <span className="truncate">{variant.label}</span>
                    <Check className="invisible size-3.5 shrink-0 text-emerald-400 group-data-selected:visible" />
                  </ListboxOption>
                ))}
              </ListboxOptions>
            </div>
          </Listbox>
        ) : (
          <div
            title={item.url}
            className="min-w-0 flex-1 truncate rounded-lg border border-white/[0.06] bg-[#080a0e]/70 px-2.5 py-1.5 font-mono text-[11px] text-slate-400"
          >
            {hostText}
          </div>
        )}

        <button
          type="button"
          disabled={isDrm}
          onClick={() => {
            void onDownload({
              mediaId: item.id,
              variantId: activeVariant?.id,
              customTitle,
            }).then((ok) => {
              if (ok) onDownloadStarted();
            });
          }}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11.5px] font-bold text-[#04130d] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Download className="size-3.5" />
          {isDrm ? "DRM" : "Save"}
        </button>

        <Menu as="div" className="relative">
          <MenuButton
            title="More actions"
            className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-[#080a0e] text-slate-400 transition-colors hover:border-white/20 hover:text-slate-100"
          >
            <MoreHorizontal className="size-4" />
          </MenuButton>
          <MenuItems
            anchor="bottom end"
            className="z-50 mt-1 w-40 rounded-lg border border-white/15 bg-[#0f131c] p-1 shadow-2xl focus:outline-none"
          >
            <MenuItem>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] font-medium text-slate-200 data-focus:bg-white/[0.08]"
              >
                <Pencil className="size-3.5 text-slate-400" />
                Rename file
              </button>
            </MenuItem>
            <MenuItem>
              <button
                type="button"
                onClick={() => void onCopy(effectiveUrl, "stream URL")}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] font-medium text-slate-200 data-focus:bg-white/[0.08]"
              >
                <Copy className="size-3.5 text-slate-400" />
                Copy URL
              </button>
            </MenuItem>
            <MenuItem>
              <button
                type="button"
                onClick={() =>
                  void onCopy(
                    buildFfmpegCommand({
                      url: effectiveUrl,
                      audioUrl: effectiveAudioUrl,
                      headers: item.headers,
                      outputFilename: sampleFilename,
                    }),
                    "ffmpeg command",
                  )
                }
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] font-medium text-slate-200 data-focus:bg-white/[0.08]"
              >
                <Terminal className="size-3.5 text-slate-400" />
                Copy ffmpeg
              </button>
            </MenuItem>
            <MenuItem>
              <button
                type="button"
                onClick={() =>
                  void onCopy(
                    buildYtDlpCommand({
                      url: item.pageUrl || effectiveUrl,
                      headers: item.headers,
                      outputFilename: sampleFilename,
                    }),
                    "yt-dlp command",
                  )
                }
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[11.5px] font-medium text-slate-200 data-focus:bg-white/[0.08]"
              >
                <Terminal className="size-3.5 text-slate-400" />
                Copy yt-dlp
              </button>
            </MenuItem>
          </MenuItems>
        </Menu>
      </div>
    </article>
  );
}

export function MediaView({
  media,
  filenameTemplate,
  onDownload,
  onRescan,
  onCopy,
  onDownloadStarted,
}: MediaViewProps) {
  if (media.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
        <div className="flex size-11 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#121620] text-slate-400">
          <Film className="size-5" />
        </div>
        <div>
          <p className="text-[13.5px] font-semibold text-slate-100">No streams captured yet</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-400">
            Press Play on any video so SurfKit captures the HLS, DASH, or MP4 stream.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRescan()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#121620] px-3 py-1.5 text-[12px] font-semibold text-slate-200 transition-colors hover:border-white/20 hover:bg-[#1a2030]"
        >
          <RefreshCw className="size-3.5" />
          Rescan Page
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      {media.map((item) => (
        <MediaCard
          key={item.id}
          item={item}
          filenameTemplate={filenameTemplate}
          onDownload={onDownload}
          onCopy={onCopy}
          onDownloadStarted={onDownloadStarted}
        />
      ))}
    </div>
  );
}
