import { ArrowLeftRight, ChevronLeft, ChevronRight, CornerDownLeft } from "lucide-react";
import { useEffect, useState } from "react";
import { canStepNext, canStepPrev } from "../../shared/pagination.ts";
import type { PagerSettings, PaginationState } from "../../shared/types.ts";

interface PageStepperViewProps {
  readonly pagerState: PaginationState | null;
  readonly settings: PagerSettings;
  readonly onStep: (delta: number) => Promise<void>;
  readonly onJump: (page: number) => Promise<void>;
  readonly onUpdateStepSize: (stepSize: number) => Promise<void>;
  readonly onToggleFloating: (show: boolean) => Promise<void>;
}

export function PageStepperView({
  pagerState,
  settings,
  onStep,
  onJump,
  onUpdateStepSize,
  onToggleFloating,
}: PageStepperViewProps) {
  const numericPage = pagerState && pagerState.kind !== "rel" ? pagerState.page : 1;
  const [draftPage, setDraftPage] = useState(String(numericPage));

  useEffect(() => {
    setDraftPage(String(numericPage));
  }, [numericPage]);

  const commitJump = (): void => {
    const parsed = Number.parseInt(draftPage, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      void onJump(parsed);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {pagerState ? (
        <section className="flex flex-col gap-3.5 rounded-xl border border-white/[0.07] bg-[#121620] p-4">
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              Active Pagination
            </span>
            <span className="rounded-full bg-indigo-500/20 px-2 py-0.5 font-mono text-[10.5px] font-bold text-indigo-300">
              {pagerState.label}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canStepPrev(pagerState)}
              onClick={() => void onStep(-settings.stepSize)}
              className="inline-flex h-10 w-12 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-[#080a0e] text-slate-100 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
              title={`Previous (-${settings.stepSize}) · Alt+←`}
            >
              <ChevronLeft className="size-5" />
            </button>

            {pagerState.kind !== "rel" ? (
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <input
                  type="number"
                  min={pagerState.minPage}
                  value={draftPage}
                  onChange={(e) => setDraftPage(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitJump();
                  }}
                  className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#080a0e] text-center font-mono text-[16px] font-bold text-slate-100 outline-none focus:border-indigo-400"
                />
                <button
                  type="button"
                  onClick={commitJump}
                  title="Jump to page"
                  className="inline-flex h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border border-white/10 bg-[#1a2232] px-3 text-[12px] font-semibold text-slate-100 transition-colors hover:bg-[#232d42]"
                >
                  <CornerDownLeft className="size-3.5" />
                  Go
                </button>
              </div>
            ) : (
              <div className="flex-1 text-center font-mono text-[12px] text-slate-400">
                rel=prev / next
              </div>
            )}

            <button
              type="button"
              disabled={!canStepNext(pagerState)}
              onClick={() => void onStep(settings.stepSize)}
              className="inline-flex h-10 w-12 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-white/10 bg-[#080a0e] text-slate-100 transition-colors hover:border-indigo-400/50 hover:bg-indigo-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
              title={`Next (+${settings.stepSize}) · Alt+→`}
            >
              <ChevronRight className="size-5" />
            </button>
          </div>

          <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] text-slate-400">
            <span>Keyboard</span>
            <span className="font-mono text-[10.5px] text-slate-300">Alt + ← / Alt + →</span>
          </div>
        </section>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-white/[0.07] bg-[#121620] px-5 py-9 text-center">
          <div className="flex size-10 items-center justify-center rounded-xl border border-white/[0.08] bg-[#080a0e] text-slate-400">
            <ArrowLeftRight className="size-5" />
          </div>
          <p className="text-[13px] font-semibold text-slate-100">No pagination on this page</p>
          <p className="text-[11.5px] leading-relaxed text-slate-400">
            Works automatically on <span className="font-mono text-slate-300">?page=2</span>,{" "}
            <span className="font-mono text-slate-300">/page/2</span>, page-1 listing links, and{" "}
            <span className="font-mono text-slate-300">rel=next</span>.
          </p>
        </div>
      )}

      {/* Quick Pager Options */}
      <section className="flex flex-col gap-2.5 rounded-xl border border-white/[0.07] bg-[#121620] p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] font-semibold text-slate-200">Step Increment</span>
          <div className="flex gap-1">
            {[1, 2, 5, 10].map((step) => (
              <button
                key={step}
                type="button"
                onClick={() => void onUpdateStepSize(step)}
                className={
                  settings.stepSize === step
                    ? "cursor-pointer rounded-md bg-indigo-500 px-2.5 py-1 font-mono text-[11px] font-bold text-white"
                    : "cursor-pointer rounded-md border border-white/[0.07] bg-[#080a0e] px-2.5 py-1 font-mono text-[11px] font-bold text-slate-400 hover:text-slate-100"
                }
              >
                ±{step}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5">
          <span className="text-[11.5px] font-semibold text-slate-200">On-page Floating Pill</span>
          <button
            type="button"
            onClick={() => void onToggleFloating(!settings.showFloatingBar)}
            className={
              settings.showFloatingBar
                ? "cursor-pointer rounded-md bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-300"
                : "cursor-pointer rounded-md bg-white/[0.06] px-2.5 py-1 text-[11px] font-semibold text-slate-400"
            }
          >
            {settings.showFloatingBar ? "Visible" : "Hidden"}
          </button>
        </div>
      </section>
    </div>
  );
}
