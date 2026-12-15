import { ArrowDown, Pause, Play, Square } from "lucide-react";
import { useEffect, useState } from "react";
import {
  MAX_SCROLL_SPEED,
  MIN_SCROLL_SPEED,
  SCROLL_PRESETS,
} from "../../shared/auto-scroll.ts";
import type { AutoScrollSettings, AutoScrollState } from "../../shared/types.ts";

interface AutoScrollViewProps {
  readonly scrollState: AutoScrollState;
  readonly settings: AutoScrollSettings;
  readonly onToggle: (speed?: number) => Promise<void>;
  readonly onSetSpeed: (speed: number) => Promise<void>;
  readonly onStop: () => Promise<void>;
}

export function AutoScrollView({
  scrollState,
  settings,
  onToggle,
  onSetSpeed,
  onStop,
}: AutoScrollViewProps) {
  const [draftSpeed, setDraftSpeed] = useState(scrollState.speed);

  useEffect(() => {
    setDraftSpeed(scrollState.speed);
  }, [scrollState.speed]);

  const pct = Math.max(
    0,
    Math.min(100, ((draftSpeed - MIN_SCROLL_SPEED) / (MAX_SCROLL_SPEED - MIN_SCROLL_SPEED)) * 100),
  );

  const isRunning = scrollState.active && !scrollState.paused;

  return (
    <div className="flex flex-col gap-3">
      <section className="flex flex-col gap-3.5 rounded-xl border border-white/[0.07] bg-[#121620] p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ArrowDown className="size-4 text-sky-400" />
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                Smooth Auto-Scroll
              </div>
              <div className="font-mono text-[10px] text-slate-500">Alt+Shift+S · Esc stops</div>
            </div>
          </div>
          <span className="font-mono text-[17px] font-bold text-sky-300">{draftSpeed} px/s</span>
        </div>

        <input
          type="range"
          min={MIN_SCROLL_SPEED}
          max={MAX_SCROLL_SPEED}
          step={10}
          value={draftSpeed}
          onChange={(e) => setDraftSpeed(Number.parseInt(e.target.value, 10) || 80)}
          onMouseUp={() => void onSetSpeed(draftSpeed)}
          onTouchEnd={() => void onSetSpeed(draftSpeed)}
          onKeyUp={() => void onSetSpeed(draftSpeed)}
          style={{
            background: `linear-gradient(90deg, #0ea5e9 0%, #38bdf8 ${pct}%, #080a0e ${pct}%)`,
          }}
          className="sk-range w-full"
        />

        <div className="grid grid-cols-5 gap-1.5">
          {SCROLL_PRESETS.map((preset) => {
            const active = Math.abs(draftSpeed - preset.pxPerSec) < 5;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setDraftSpeed(preset.pxPerSec);
                  void onSetSpeed(preset.pxPerSec);
                }}
                className={
                  active
                    ? "cursor-pointer rounded-lg bg-sky-500 py-1.5 text-[11px] font-bold text-[#031521]"
                    : "cursor-pointer rounded-lg border border-white/[0.07] bg-[#080a0e] py-1.5 text-[11px] font-semibold text-slate-400 transition-colors hover:border-white/20 hover:text-slate-100"
                }
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            disabled={!settings.enabled}
            onClick={() => void onToggle(draftSpeed)}
            className={
              isRunning
                ? "inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-[12.5px] font-bold text-[#1a1000] transition-colors hover:bg-amber-400"
                : "inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg bg-sky-500 py-2.5 text-[12.5px] font-bold text-[#031521] transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
            }
          >
            {isRunning ? <Pause className="size-4" /> : <Play className="size-4" />}
            {isRunning ? "Pause" : scrollState.paused ? "Resume Scroll" : "Start Auto-Scroll"}
          </button>

          {scrollState.active ? (
            <button
              type="button"
              onClick={() => void onStop()}
              title="Stop Auto-Scroll"
              className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-rose-500/35 bg-rose-500/15 px-3.5 py-2.5 text-[12px] font-bold text-rose-300 transition-colors hover:bg-rose-500/25"
            >
              <Square className="size-3.5" />
              Stop
            </button>
          ) : null}
        </div>
      </section>

      <div className="rounded-xl border border-white/[0.07] bg-[#121620] px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-400">
        {settings.pauseOnManualScroll
          ? "Manual wheel or touch scrolling pauses automatically. Press Alt+↑ / Alt+↓ while active to adjust speed."
          : "Manual wheel pause is off. Press Esc or Alt+Shift+S anytime to stop."}
      </div>
    </div>
  );
}
