import { Clock, FolderOpen, Trash2, X } from "lucide-react";
import { formatBytes } from "../../shared/filename.ts";
import type { DownloadHistoryEntry, DownloadTask } from "../../shared/types.ts";

interface DownloadsViewProps {
  readonly downloads: readonly DownloadTask[];
  readonly history: readonly DownloadHistoryEntry[];
  readonly onCancel: (downloadId: string) => Promise<void>;
  readonly onShow: (chromeDownloadId: number) => Promise<void>;
  readonly onClearHistory: () => Promise<void>;
}

export function DownloadsView({
  downloads,
  history,
  onCancel,
  onShow,
  onClearHistory,
}: DownloadsViewProps) {
  const active = downloads.filter(
    (d) =>
      d.status === "queued" ||
      d.status === "fetching" ||
      d.status === "muxing" ||
      d.status === "saving",
  );

  if (active.length === 0 && history.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
        <div className="flex size-11 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#121620] text-slate-400">
          <Clock className="size-5" />
        </div>
        <p className="text-[13.5px] font-semibold text-slate-100">No downloads yet</p>
        <p className="text-[11.5px] text-slate-400">
          Active progress and completed files will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {active.length > 0 ? (
        <section className="flex flex-col gap-2">
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            Active ({active.length})
          </div>
          {active.map((task) => {
            const pct = Math.round(task.progress * 100);
            const label =
              task.status === "fetching" && task.totalSegments
                ? `${task.completedSegments ?? 0}/${task.totalSegments} segments`
                : task.status === "muxing"
                  ? "Remuxing MP4..."
                  : task.status === "saving"
                    ? "Saving file..."
                    : task.status;
            return (
              <div
                key={task.id}
                className="flex flex-col gap-2 rounded-xl border border-white/[0.08] bg-[#121620] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div
                      title={task.filename}
                      className="truncate text-[12px] font-semibold text-slate-100"
                    >
                      {task.filename}
                    </div>
                    <div className="mt-0.5 flex items-center justify-between font-mono text-[10.5px] text-slate-400">
                      <span>{label}</span>
                      <span>
                        {formatBytes(task.downloadedBytes) || "0 B"} · {pct}%
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    title="Cancel download"
                    onClick={() => void onCancel(task.id)}
                    className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/15 text-rose-300 transition-colors hover:bg-rose-500/25"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#080a0e]">
                  <div
                    style={{ width: `${pct}%` }}
                    className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all duration-150"
                  />
                </div>
              </div>
            );
          })}
        </section>
      ) : null}

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            History ({history.length})
          </span>
          {history.length > 0 ? (
            <button
              type="button"
              onClick={() => void onClearHistory()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-slate-400 transition-colors hover:bg-white/[0.06] hover:text-slate-100"
            >
              <Trash2 className="size-3" />
              Clear
            </button>
          ) : null}
        </div>

        {history.map((entry) => {
          const timeStr = new Date(entry.completedAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          });
          const statusStyle =
            entry.status === "completed"
              ? "bg-emerald-500/15 text-emerald-300"
              : entry.status === "cancelled"
                ? "bg-amber-500/15 text-amber-300"
                : "bg-rose-500/15 text-rose-300";

          return (
            <div
              key={entry.id}
              className="flex flex-col gap-1.5 rounded-xl border border-white/[0.07] bg-[#121620] p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div
                    title={entry.filename}
                    className="truncate text-[12px] font-semibold text-slate-100"
                  >
                    {entry.filename}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                    <span className={`rounded px-1.5 py-0.5 font-bold uppercase ${statusStyle}`}>
                      {entry.status}
                    </span>
                    {entry.variantLabel ? (
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-slate-300">
                        {entry.variantLabel}
                      </span>
                    ) : null}
                    {entry.sizeBytes > 0 ? (
                      <span className="text-slate-400">{formatBytes(entry.sizeBytes)}</span>
                    ) : null}
                    <span className="text-slate-500">{timeStr}</span>
                  </div>
                </div>

                {entry.status === "completed" && entry.chromeDownloadId !== undefined ? (
                  <button
                    type="button"
                    title="Show in Finder"
                    onClick={() => void onShow(entry.chromeDownloadId!)}
                    className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-[#080a0e] text-slate-300 transition-colors hover:border-white/25 hover:text-white"
                  >
                    <FolderOpen className="size-3.5" />
                  </button>
                ) : null}
              </div>

              {entry.error ? (
                <div className="text-[11px] text-rose-300">{entry.error}</div>
              ) : null}
            </div>
          );
        })}
      </section>
    </div>
  );
}
