import { Minus, PictureInPicture2, Play, Plus, RefreshCw, RotateCcw, Volume2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { VideoControllerSettings, VideoControlState } from "../../shared/types.ts";
import {
  formatPlaybackRate,
  MAX_VOLUME_BOOST,
  MIN_VOLUME_BOOST,
  SPEED_PRESETS,
  VOLUME_BOOST_PRESETS,
} from "../../shared/video-speed.ts";

interface VideoStudioViewProps {
  readonly videoState: VideoControlState | null;
  readonly settings: VideoControllerSettings;
  readonly onSetRate: (rate: number) => Promise<void>;
  readonly onStepRate: (delta: number) => Promise<void>;
  readonly onSetBoost: (percent: number) => Promise<void>;
  readonly onTogglePip: () => Promise<void>;
  readonly onRescan: () => Promise<void>;
}

export function VideoStudioView({
  videoState,
  settings,
  onSetRate,
  onStepRate,
  onSetBoost,
  onTogglePip,
  onRescan,
}: VideoStudioViewProps) {
  const [draftBoost, setDraftBoost] = useState(videoState?.volumeBoost ?? 100);

  useEffect(() => {
    setDraftBoost(videoState?.volumeBoost ?? 100);
  }, [videoState?.volumeBoost]);

  if (!settings.enabled) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
        <p className="text-[13px] font-semibold text-slate-200">Video Studio is disabled</p>
        <p className="text-[11.5px] text-slate-400">
          Turn on Video Speed &amp; PiP in Settings to control HTML5 videos.
        </p>
      </div>
    );
  }

  if (!videoState?.hasVideo) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
        <div className="flex size-11 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#121620] text-slate-400">
          <Play className="size-5" />
        </div>
        <div>
          <p className="text-[13.5px] font-semibold text-slate-100">No active video detected</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-400">
            Open a tab with an HTML5 video (including embedded players) to control speed, 300% audio
            boost, and Picture-in-Picture.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void onRescan()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#121620] px-3 py-1.5 text-[12px] font-semibold text-slate-200 transition-colors hover:border-white/20 hover:bg-[#1a2030]"
        >
          <RefreshCw className="size-3.5" />
          Check Tab
        </button>
      </div>
    );
  }

  const boostRatio = Math.max(
    0,
    Math.min(100, ((draftBoost - MIN_VOLUME_BOOST) / (MAX_VOLUME_BOOST - MIN_VOLUME_BOOST)) * 100),
  );

  return (
    <div className="flex flex-col gap-3">
      {/* Playback Speed */}
      <section className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-[#121620] p-3.5">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
              Playback Speed
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-slate-500">
              Keys: S / D / R · Z/X seek
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              title={`Slower (-${settings.speedStep}×)`}
              onClick={() => void onStepRate(-settings.speedStep)}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-[#080a0e] text-slate-200 transition-colors hover:border-white/20 hover:bg-white/[0.08]"
            >
              <Minus className="size-3.5" />
            </button>
            <span className="min-w-[56px] text-center font-mono text-[18px] font-bold text-emerald-400">
              {formatPlaybackRate(videoState.playbackRate)}
            </span>
            <button
              type="button"
              title={`Faster (+${settings.speedStep}×)`}
              onClick={() => void onStepRate(settings.speedStep)}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-[#080a0e] text-slate-200 transition-colors hover:border-white/20 hover:bg-white/[0.08]"
            >
              <Plus className="size-3.5" />
            </button>
            <button
              type="button"
              title="Reset to 1.0×"
              onClick={() => void onSetRate(1)}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-white/[0.08] bg-[#080a0e] text-slate-400 transition-colors hover:border-white/20 hover:text-slate-100"
            >
              <RotateCcw className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-6 gap-1.5">
          {SPEED_PRESETS.map((rate) => {
            const active = Math.abs(videoState.playbackRate - rate) < 0.01;
            return (
              <button
                key={rate}
                type="button"
                onClick={() => void onSetRate(rate)}
                className={
                  active
                    ? "cursor-pointer rounded-lg bg-emerald-500 py-1.5 font-mono text-[11px] font-bold text-[#04130d] shadow-sm transition-colors"
                    : "cursor-pointer rounded-lg border border-white/[0.07] bg-[#080a0e] py-1.5 font-mono text-[11px] font-bold text-slate-400 transition-colors hover:border-white/20 hover:text-slate-100"
                }
              >
                {rate}×
              </button>
            );
          })}
        </div>
      </section>

      {/* Audio Volume Booster */}
      <section className="flex flex-col gap-3 rounded-xl border border-white/[0.07] bg-[#121620] p-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Volume2 className="size-4 text-amber-400" />
            <div>
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                Audio Boost
              </div>
              <div className="font-mono text-[10px] text-slate-500">
                Soft-clipping limiter · Key: V
              </div>
            </div>
          </div>
          <span className="font-mono text-[18px] font-bold text-amber-400">{draftBoost}%</span>
        </div>

        <div className="relative flex items-center">
          <input
            type="range"
            min={MIN_VOLUME_BOOST}
            max={MAX_VOLUME_BOOST}
            step={10}
            value={draftBoost}
            onChange={(e) => setDraftBoost(Number.parseInt(e.target.value, 10) || 100)}
            onMouseUp={() => void onSetBoost(draftBoost)}
            onTouchEnd={() => void onSetBoost(draftBoost)}
            onKeyUp={() => void onSetBoost(draftBoost)}
            style={{
              background: `linear-gradient(90deg, #10b981 0%, #f59e0b ${boostRatio}%, #080a0e ${boostRatio}%)`,
            }}
            className="sk-range w-full"
          />
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {VOLUME_BOOST_PRESETS.map((pct) => {
            const active = draftBoost === pct;
            return (
              <button
                key={pct}
                type="button"
                onClick={() => {
                  setDraftBoost(pct);
                  void onSetBoost(pct);
                }}
                className={
                  active
                    ? "cursor-pointer rounded-lg bg-amber-500 py-1.5 font-mono text-[11px] font-bold text-[#1a1000] transition-colors"
                    : "cursor-pointer rounded-lg border border-white/[0.07] bg-[#080a0e] py-1.5 font-mono text-[11px] font-bold text-slate-400 transition-colors hover:border-white/20 hover:text-slate-100"
                }
              >
                {pct}%
              </button>
            );
          })}
        </div>
      </section>

      {/* Picture-in-Picture */}
      <section className="flex flex-col gap-2.5 rounded-xl border border-white/[0.07] bg-[#121620] p-3.5">
        <div className="flex items-center justify-between">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            Picture-in-Picture
          </span>
          <span className="font-mono text-[10px] text-slate-500">Key: P / Alt+P</span>
        </div>

        <button
          type="button"
          disabled={!videoState.pipSupported}
          onClick={() => void onTogglePip()}
          className={
            videoState.pipActive
              ? "inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-emerald-500 py-2.5 text-[12.5px] font-bold text-[#04130d] transition-colors hover:bg-emerald-400"
              : "inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/10 bg-[#1a2232] py-2.5 text-[12.5px] font-semibold text-slate-100 transition-colors hover:border-white/20 hover:bg-[#232d42] disabled:cursor-not-allowed disabled:opacity-40"
          }
        >
          <PictureInPicture2 className="size-4" />
          {videoState.pipActive ? "Exit Picture-in-Picture" : "Pop Out Video (PiP)"}
        </button>
      </section>
    </div>
  );
}
