import { MAX_SCROLL_SPEED, MIN_SCROLL_SPEED } from "../../shared/auto-scroll.ts";
import {
  DEFAULT_SETTINGS,
  type UserSettings,
  type UserSettingsPatch,
} from "../../shared/types.ts";
import { ToggleSwitch } from "./ToggleSwitch.tsx";

interface SettingsViewProps {
  readonly settings: UserSettings;
  readonly currentHost: string;
  readonly onUpdate: (patch: UserSettingsPatch) => Promise<void>;
}

export function SettingsView({ settings, currentHost, onUpdate }: SettingsViewProps) {
  const pagerMuted = currentHost ? settings.pager.mutedHosts.includes(currentHost) : false;
  const videoMuted = currentHost ? settings.videoController.mutedHosts.includes(currentHost) : false;

  return (
    <div className="flex flex-col gap-3 pb-2">
      {/* Video Speed & PiP */}
      <section className="rounded-xl border border-white/[0.07] bg-[#121620] px-3.5 py-2">
        <div className="border-b border-white/[0.06] pb-1.5 pt-1 text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">
          Video Speed, PiP &amp; Boost
        </div>
        <div className="divide-y divide-white/[0.05]">
          <ToggleSwitch
            label="Enable Video Studio"
            description="Speed controls, 300% booster & PiP on HTML5 videos"
            checked={settings.videoController.enabled}
            onChange={(enabled) => void onUpdate({ videoController: { enabled } })}
          />
          <ToggleSwitch
            label="Hover pill on videos"
            description="Shows compact − 1.0× + Vol PiP bar on hover"
            checked={settings.videoController.showOverlay}
            onChange={(showOverlay) => void onUpdate({ videoController: { showOverlay } })}
          />
          <ToggleSwitch
            label="Keyboard shortcuts"
            description="S/D speed · R reset · Z/X seek · V boost · P PiP"
            checked={settings.videoController.keyboardShortcuts}
            onChange={(keyboardShortcuts) =>
              void onUpdate({ videoController: { keyboardShortcuts } })
            }
          />
          <ToggleSwitch
            label="Remember speed per site"
            description="Restores your last chosen rate automatically"
            checked={settings.videoController.rememberPerHost}
            onChange={(rememberPerHost) => void onUpdate({ videoController: { rememberPerHost } })}
          />
          <div className="flex items-center justify-between gap-3 py-2">
            <div>
              <div className="text-[12.5px] font-semibold text-slate-100">Speed step</div>
              <div className="text-[11px] text-slate-400">Increment per S / D press</div>
            </div>
            <input
              type="number"
              min={0.05}
              max={2}
              step={0.05}
              defaultValue={settings.videoController.speedStep}
              onBlur={(e) => {
                const val = Math.max(0.05, Math.min(2, Number.parseFloat(e.target.value) || 0.25));
                void onUpdate({ videoController: { speedStep: Math.round(val * 100) / 100 } });
              }}
              className="w-16 rounded-lg border border-white/10 bg-[#080a0e] px-2 py-1 text-center font-mono text-[12px] font-bold text-slate-100 outline-none focus:border-emerald-400"
            />
          </div>
          {currentHost ? (
            <ToggleSwitch
              label={`Mute on ${currentHost}`}
              description="Hides video overlay & disables S/D/R/P on this site"
              checked={videoMuted}
              onChange={(muted) => {
                const nextHosts = muted
                  ? Array.from(new Set([...settings.videoController.mutedHosts, currentHost]))
                  : settings.videoController.mutedHosts.filter((h) => h !== currentHost);
                void onUpdate({ videoController: { mutedHosts: nextHosts } });
              }}
            />
          ) : null}
        </div>
      </section>

      {/* Page Stepper */}
      <section className="rounded-xl border border-white/[0.07] bg-[#121620] px-3.5 py-2">
        <div className="border-b border-white/[0.06] pb-1.5 pt-1 text-[10.5px] font-bold uppercase tracking-wider text-indigo-300">
          Page Stepper
        </div>
        <div className="divide-y divide-white/[0.05]">
          <ToggleSwitch
            label="Enable Page Stepper"
            description="Detects ?page=N, /page/N, and page-1 links"
            checked={settings.pager.enabled}
            onChange={(enabled) => void onUpdate({ pager: { enabled } })}
          />
          <ToggleSwitch
            label="Floating ‹ › pill on page"
            description="Draggable bottom-right pager control"
            checked={settings.pager.showFloatingBar}
            onChange={(showFloatingBar) => void onUpdate({ pager: { showFloatingBar } })}
          />
          <ToggleSwitch
            label="Alt + ← / → shortcuts"
            checked={settings.pager.altArrowShortcuts}
            onChange={(altArrowShortcuts) => void onUpdate({ pager: { altArrowShortcuts } })}
          />
          <ToggleSwitch
            label="Plain ← / → shortcuts"
            description="Step pages with bare arrow keys outside inputs"
            checked={settings.pager.plainArrowShortcuts}
            onChange={(plainArrowShortcuts) => void onUpdate({ pager: { plainArrowShortcuts } })}
          />
          {currentHost ? (
            <ToggleSwitch
              label={`Hide pill on ${currentHost}`}
              checked={pagerMuted}
              onChange={(muted) => {
                const nextHosts = muted
                  ? Array.from(new Set([...settings.pager.mutedHosts, currentHost]))
                  : settings.pager.mutedHosts.filter((h) => h !== currentHost);
                void onUpdate({ pager: { mutedHosts: nextHosts } });
              }}
            />
          ) : null}
        </div>
      </section>

      {/* Auto-Scroll */}
      <section className="rounded-xl border border-white/[0.07] bg-[#121620] px-3.5 py-2">
        <div className="border-b border-white/[0.06] pb-1.5 pt-1 text-[10.5px] font-bold uppercase tracking-wider text-sky-300">
          Smooth Auto-Scroll
        </div>
        <div className="divide-y divide-white/[0.05]">
          <ToggleSwitch
            label="Enable Smooth Auto-Scroll"
            description="Toggle anytime with Alt+Shift+S"
            checked={settings.autoScroll.enabled}
            onChange={(enabled) => void onUpdate({ autoScroll: { enabled } })}
          />
          <ToggleSwitch
            label="Pause on manual wheel / touch"
            checked={settings.autoScroll.pauseOnManualScroll}
            onChange={(pauseOnManualScroll) =>
              void onUpdate({ autoScroll: { pauseOnManualScroll } })
            }
          />
          <ToggleSwitch
            label="Auto-stop at page bottom"
            checked={settings.autoScroll.stopAtBottom}
            onChange={(stopAtBottom) => void onUpdate({ autoScroll: { stopAtBottom } })}
          />
          <div className="flex items-center justify-between gap-3 py-2">
            <div>
              <div className="text-[12.5px] font-semibold text-slate-100">Default speed (px/s)</div>
              <div className="text-[11px] text-slate-400">40 Slow · 80 Read · 280 Fast</div>
            </div>
            <input
              type="number"
              min={MIN_SCROLL_SPEED}
              max={MAX_SCROLL_SPEED}
              defaultValue={settings.autoScroll.defaultSpeed}
              onBlur={(e) => {
                const val = Math.max(
                  MIN_SCROLL_SPEED,
                  Math.min(MAX_SCROLL_SPEED, Number.parseInt(e.target.value, 10) || 80),
                );
                void onUpdate({ autoScroll: { defaultSpeed: val } });
              }}
              className="w-16 rounded-lg border border-white/10 bg-[#080a0e] px-2 py-1 text-center font-mono text-[12px] font-bold text-slate-100 outline-none focus:border-sky-400"
            />
          </div>
        </div>
      </section>

      {/* Media Grabber */}
      <section className="rounded-xl border border-white/[0.07] bg-[#121620] px-3.5 py-2">
        <div className="border-b border-white/[0.06] pb-1.5 pt-1 text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
          Media Grabber
        </div>
        <div className="divide-y divide-white/[0.05]">
          <div className="flex flex-col gap-1.5 py-2">
            <label className="text-[12.5px] font-semibold text-slate-100">Filename template</label>
            <div className="font-mono text-[10px] text-slate-400">
              {"{title} · {quality} · {host} · {date}"}
            </div>
            <input
              type="text"
              defaultValue={settings.filenameTemplate}
              onBlur={(e) =>
                void onUpdate({
                  filenameTemplate: e.target.value.trim() || DEFAULT_SETTINGS.filenameTemplate,
                })
              }
              className="w-full rounded-lg border border-white/10 bg-[#080a0e] px-2.5 py-1.5 font-mono text-[11.5px] text-slate-100 outline-none focus:border-emerald-400"
            />
          </div>

          <div className="flex items-center justify-between gap-3 py-2">
            <div>
              <div className="text-[12.5px] font-semibold text-slate-100">Parallel segments</div>
              <div className="text-[11px] text-slate-400">Concurrent HLS / DASH fetches (1–16)</div>
            </div>
            <input
              type="number"
              min={1}
              max={16}
              defaultValue={settings.concurrency}
              onBlur={(e) => {
                const val = Math.max(1, Math.min(16, Number.parseInt(e.target.value, 10) || 6));
                void onUpdate({ concurrency: val });
              }}
              className="w-16 rounded-lg border border-white/10 bg-[#080a0e] px-2 py-1 text-center font-mono text-[12px] font-bold text-slate-100 outline-none focus:border-emerald-400"
            />
          </div>

          <div className="flex items-center justify-between gap-3 py-2">
            <div>
              <div className="text-[12.5px] font-semibold text-slate-100">Min file size (KB)</div>
              <div className="text-[11px] text-slate-400">Skips tiny ads and probe clips</div>
            </div>
            <input
              type="number"
              min={0}
              max={50000}
              defaultValue={Math.round(settings.minProgressiveBytes / 1024)}
              onBlur={(e) => {
                const kb = Math.max(0, Number.parseInt(e.target.value, 10) || 0);
                void onUpdate({ minProgressiveBytes: kb * 1024 });
              }}
              className="w-20 rounded-lg border border-white/10 bg-[#080a0e] px-2 py-1 text-center font-mono text-[12px] font-bold text-slate-100 outline-none focus:border-emerald-400"
            />
          </div>

          <ToggleSwitch
            label="Remux HLS (.ts) to MP4"
            description="QuickTime & macOS AVFoundation compatible"
            checked={settings.preferMp4Remux}
            onChange={(preferMp4Remux) => void onUpdate({ preferMp4Remux })}
          />
          <ToggleSwitch
            label="Open toolbar click in Side Panel"
            description="Keeps SurfKit docked beside the page"
            checked={settings.openInSidePanel}
            onChange={(openInSidePanel) => void onUpdate({ openInSidePanel })}
          />
        </div>
      </section>
    </div>
  );
}
