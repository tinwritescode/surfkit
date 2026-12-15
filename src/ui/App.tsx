import { Tab, TabGroup, TabList, TabPanel, TabPanels } from "@headlessui/react";
import {
  ArrowDown,
  ArrowLeftRight,
  Clock,
  Copy,
  Download,
  PanelRight,
  Play,
  RefreshCw,
  Settings,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { AutoScrollView } from "./components/AutoScrollView.tsx";
import { DownloadsView } from "./components/DownloadsView.tsx";
import { MediaView } from "./components/MediaView.tsx";
import { PageStepperView } from "./components/PageStepperView.tsx";
import { SettingsView } from "./components/SettingsView.tsx";
import { VideoStudioView } from "./components/VideoStudioView.tsx";
import { useSurfKit } from "./hooks/useSurfKit.ts";

const SECTION_META = [
  { key: "media", title: "Media Grabber" },
  { key: "video", title: "Video Studio" },
  { key: "pager", title: "Page Stepper" },
  { key: "scroll", title: "Auto-Scroll" },
  { key: "downloads", title: "Downloads" },
  { key: "settings", title: "Settings" },
] as const;

export function App() {
  const { state, toast, actions } = useSurfKit();
  const [selectedIndex, setSelectedIndex] = useState(0);

  const activeDownloadCount = state.downloads.filter(
    (d) =>
      d.status === "queued" ||
      d.status === "fetching" ||
      d.status === "muxing" ||
      d.status === "saving",
  ).length;

  let currentHost = "";
  try {
    currentHost = state.tabUrl ? new URL(state.tabUrl).hostname : "";
  } catch {
    currentHost = "";
  }

  const currentSection = SECTION_META[selectedIndex] ?? SECTION_META[0];
  const isSidePanel = document.body.classList.contains("mode-sidepanel");

  return (
    <TabGroup
      vertical
      selectedIndex={selectedIndex}
      onChange={setSelectedIndex}
      className="relative flex h-full w-full overflow-hidden bg-[#0c0e13] text-slate-100"
    >
      {/* Left 52px Arc Dock Icon Rail */}
      <TabList className="flex w-[52px] shrink-0 flex-col items-center gap-1.5 border-r border-white/[0.07] bg-[#080a0e] py-3">
        <div
          title="SurfKit"
          className="mb-2 flex size-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 via-teal-400 to-sky-500 font-mono text-[13px] font-bold text-[#04130d] shadow-md shadow-emerald-500/20"
        >
          S
        </div>

        {/* 0: Media */}
        <Tab
          title={`Media Grabber (${state.media.length})`}
          className="group relative flex size-9 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-all hover:bg-white/[0.06] hover:text-slate-100 focus:outline-none data-selected:bg-[#171c26] data-selected:text-white data-selected:ring-1 data-selected:ring-white/10"
        >
          <Download className="size-[17px]" />
          {state.media.length > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 font-mono text-[9px] font-bold text-[#04130d] ring-2 ring-[#080a0e]">
              {state.media.length > 9 ? "9+" : state.media.length}
            </span>
          ) : null}
        </Tab>

        {/* 1: Video Studio */}
        <Tab
          title="Video Speed, PiP & 300% Audio Boost"
          className="group relative flex size-9 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-all hover:bg-white/[0.06] hover:text-slate-100 focus:outline-none data-selected:bg-[#171c26] data-selected:text-white data-selected:ring-1 data-selected:ring-white/10"
        >
          <Play className="size-[17px]" />
          {state.videoState?.hasVideo ? (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-emerald-400 ring-2 ring-[#080a0e]" />
          ) : null}
        </Tab>

        {/* 2: Page Stepper */}
        <Tab
          title="Page Stepper"
          className="group relative flex size-9 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-all hover:bg-white/[0.06] hover:text-slate-100 focus:outline-none data-selected:bg-[#171c26] data-selected:text-white data-selected:ring-1 data-selected:ring-white/10"
        >
          <ArrowLeftRight className="size-[17px]" />
          {state.pagerState ? (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-indigo-400 ring-2 ring-[#080a0e]" />
          ) : null}
        </Tab>

        {/* 3: Auto-Scroll */}
        <Tab
          title="Smooth Auto-Scroll"
          className="group relative flex size-9 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-all hover:bg-white/[0.06] hover:text-slate-100 focus:outline-none data-selected:bg-[#171c26] data-selected:text-white data-selected:ring-1 data-selected:ring-white/10"
        >
          <ArrowDown className="size-[17px]" />
          {state.scrollState.active ? (
            <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-sky-400 ring-2 ring-[#080a0e]" />
          ) : null}
        </Tab>

        <div className="flex-1" />

        {/* 4: Downloads */}
        <Tab
          title={`Downloads (${activeDownloadCount} active)`}
          className="group relative flex size-9 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-all hover:bg-white/[0.06] hover:text-slate-100 focus:outline-none data-selected:bg-[#171c26] data-selected:text-white data-selected:ring-1 data-selected:ring-white/10"
        >
          <Clock className="size-[17px]" />
          {activeDownloadCount > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 font-mono text-[9px] font-bold text-[#1a1000] ring-2 ring-[#080a0e]">
              {activeDownloadCount}
            </span>
          ) : null}
        </Tab>

        {/* 5: Settings */}
        <Tab
          title="Settings"
          className="group relative flex size-9 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition-all hover:bg-white/[0.06] hover:text-slate-100 focus:outline-none data-selected:bg-[#171c26] data-selected:text-white data-selected:ring-1 data-selected:ring-white/10"
        >
          <Settings className="size-[17px]" />
        </Tab>
      </TabList>

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Crisp Workspace Header */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <h1 className="text-[13.5px] font-bold tracking-tight text-slate-100">
              {currentSection.title}
            </h1>
            <button
              type="button"
              onClick={() => {
                if (state.tabTitle) void actions.copyText(state.tabTitle, "tab title");
              }}
              title={state.tabTitle || state.tabUrl}
              className="group mt-0.5 flex max-w-full cursor-pointer items-center gap-1.5 text-left text-[11px] text-slate-400 transition-colors hover:text-slate-200"
            >
              {state.tabFavIconUrl ? (
                <img
                  src={state.tabFavIconUrl}
                  alt=""
                  className="size-3.5 shrink-0 rounded-sm"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              ) : null}
              <span className="truncate">{state.tabTitle || currentHost || "Active Tab"}</span>
              {state.tabTitle ? (
                <Copy className="size-2.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-80" />
              ) : null}
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {selectedIndex === 0 ? (
              <>
                <button
                  type="button"
                  title="Rescan page"
                  onClick={() => void actions.rescanTab()}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-transparent text-slate-400 transition-colors hover:border-white/10 hover:bg-white/[0.06] hover:text-slate-100"
                >
                  <RefreshCw className="size-3.5" />
                </button>
                {state.media.length > 0 ? (
                  <button
                    type="button"
                    title="Clear detected media"
                    onClick={() => void actions.clearTabMedia()}
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-transparent text-slate-400 transition-colors hover:border-white/10 hover:bg-white/[0.06] hover:text-rose-300"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                ) : null}
              </>
            ) : null}

            {!isSidePanel ? (
              <button
                type="button"
                title="Open in Side Panel"
                onClick={() => void actions.openSidePanel()}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border border-transparent text-slate-400 transition-colors hover:border-white/10 hover:bg-white/[0.06] hover:text-slate-100"
              >
                <PanelRight className="size-3.5" />
              </button>
            ) : null}
          </div>
        </header>

        {/* Scrollable Workspace Panels */}
        <TabPanels className="surfkit-scroll flex-1 overflow-y-auto p-3.5">
          <TabPanel className="focus:outline-none">
            <MediaView
              media={state.media}
              filenameTemplate={state.settings.filenameTemplate}
              onDownload={actions.startDownload}
              onRescan={actions.rescanTab}
              onCopy={actions.copyText}
              onDownloadStarted={() => setSelectedIndex(4)}
            />
          </TabPanel>

          <TabPanel className="focus:outline-none">
            <VideoStudioView
              videoState={state.videoState}
              settings={state.settings.videoController}
              onSetRate={actions.setVideoRate}
              onStepRate={actions.stepVideoRate}
              onSetBoost={actions.setVideoBoost}
              onTogglePip={actions.toggleVideoPip}
              onRescan={actions.rescanTab}
            />
          </TabPanel>

          <TabPanel className="focus:outline-none">
            <PageStepperView
              pagerState={state.pagerState}
              settings={state.settings.pager}
              onStep={actions.stepPage}
              onJump={actions.jumpPage}
              onUpdateStepSize={(stepSize) => actions.updateSettings({ pager: { stepSize } })}
              onToggleFloating={(showFloatingBar) =>
                actions.updateSettings({ pager: { showFloatingBar } })
              }
            />
          </TabPanel>

          <TabPanel className="focus:outline-none">
            <AutoScrollView
              scrollState={state.scrollState}
              settings={state.settings.autoScroll}
              onToggle={actions.toggleScroll}
              onSetSpeed={actions.setScrollSpeed}
              onStop={actions.stopScroll}
            />
          </TabPanel>

          <TabPanel className="focus:outline-none">
            <DownloadsView
              downloads={state.downloads}
              history={state.history}
              onCancel={actions.cancelDownload}
              onShow={actions.showDownload}
              onClearHistory={actions.clearHistory}
            />
          </TabPanel>

          <TabPanel className="focus:outline-none">
            <SettingsView
              settings={state.settings}
              currentHost={currentHost}
              onUpdate={actions.updateSettings}
            />
          </TabPanel>
        </TabPanels>
      </div>

      {/* Floating Toast */}
      {toast ? (
        <div className="pointer-events-none fixed bottom-3 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-[#151a26]/95 px-3.5 py-1 text-[11.5px] font-semibold text-slate-100 shadow-2xl backdrop-blur-md">
          {toast}
        </div>
      ) : null}
    </TabGroup>
  );
}
